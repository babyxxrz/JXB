import json
from pathlib import Path
from threading import Lock

import numpy as np

from audio_pipeline import compute_fbank, decode_audio

ROOT = Path(__file__).resolve().parent


def decode_ctc(output, vocab, config):
    values = np.asarray(output)
    if config["output_kind"] == "ctc_logits":
        if values.ndim != 3 or values.shape[0] != 1:
            raise ValueError("CTC 输出需要为 [1, 时间步, 词表]，请核对模型规格")
        ids = values[0].argmax(axis=-1)
    elif config["output_kind"] == "token_ids":
        if values.ndim != 2 or values.shape[0] != 1 or not np.issubdtype(values.dtype, np.integer):
            raise ValueError("词元输出需要为整数 [1, 时间步]")
        ids = values[0]
    else:
        raise ValueError("尚未配置支持的输出解码方式")
    result = []
    previous = None
    for token_id in ids.tolist():
        if token_id == previous:
            continue
        previous = token_id
        if token_id == config["blank_id"]:
            continue
        if token_id not in vocab:
            raise ValueError("模型输出与词表不匹配")
        token = vocab[token_id]
        if token not in config["ignored_tokens"]:
            result.append(token)
    return "".join(result).replace("▁", " ").strip()


class WeNetEngine:
    def __init__(self):
        self.lock = Lock()
        self.session = None
        self.config = json.loads((ROOT / "wenet_config.json").read_text(encoding="utf-8"))

    def transcribe(self, data):
        config = self.config
        if not config["verified"] or config["max_frames"] <= 0:
            raise RuntimeError("WeNet 模型输入输出和特征参数尚待设备核验，请先确认 wenet_config.json")
        samples = decode_audio(data, config["sample_rate"], config["max_seconds"])
        features = compute_fbank(samples, config)
        if len(features) > config["max_frames"]:
            raise ValueError("音频特征超过模型长度，请缩短录音")
        padded = np.zeros((1, config["max_frames"], config["mel_bins"]), dtype=config["feature_dtype"])
        padded[0, :len(features)] = features
        with self.lock:
            if self.session is None:
                try:
                    from ais_bench.infer.interface import InferSession
                except ImportError as error:
                    raise RuntimeError("请在昇腾设备上安装配套 ais_bench 推理组件") from error
                self.session = InferSession(config["device"], str(ROOT / config["model"]))
            descriptors = self.session.get_inputs()
            feeds = [None] * len(descriptors)
            feeds[config["feature_input"]] = padded
            if config["length_input"] is not None:
                feeds[config["length_input"]] = np.array([len(features)], dtype=config["length_dtype"])
            if any(feed is None for feed in feeds):
                raise ValueError("存在未适配的模型输入，请核对输入列表")
            for feed, descriptor in zip(feeds, descriptors):
                if list(feed.shape) != list(descriptor.shape):
                    raise ValueError(f"模型输入形状不匹配：需要 {descriptor.shape}，收到 {feed.shape}")
            outputs = self.session.infer(feeds, mode="static")
        vocab = {}
        for line in (ROOT / config["vocab"]).read_text(encoding="utf-8").splitlines():
            token, token_id = line.rsplit(maxsplit=1)
            vocab[int(token_id)] = token
        return decode_ctc(outputs[config["output_index"]], vocab, config)
