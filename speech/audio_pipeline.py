import os
import subprocess
import tempfile
from pathlib import Path

import kaldi_native_fbank as knf
import numpy as np


def decode_audio(data, sample_rate=16000, max_seconds=30):
    """Decode browser recordings or WAV into normalized mono float samples."""
    with tempfile.TemporaryDirectory() as directory:
        source = Path(directory) / "upload.audio"
        source.write_bytes(data)
        try:
            result = subprocess.run(
                [os.getenv("FFMPEG_BIN", "ffmpeg"), "-v", "error", "-nostdin",
                 "-i", str(source), "-t", str(max_seconds + 1),
                 "-ac", "1", "-ar", str(sample_rate), "-f", "f32le", "pipe:1"],
                capture_output=True, timeout=20, check=False,
            )
        except FileNotFoundError as error:
            raise RuntimeError("未找到 FFmpeg，请安装或配置 FFMPEG_BIN") from error
        if result.returncode:
            raise ValueError("音频无法解码，请选择有效的录音文件")
    samples = np.frombuffer(result.stdout, dtype="<f4").copy()
    if len(samples) < sample_rate * 0.03:
        raise ValueError("音频过短，请重新录制")
    if len(samples) > sample_rate * max_seconds:
        raise ValueError(f"音频超过 {max_seconds} 秒，请缩短后重试")
    if not np.isfinite(samples).all():
        raise ValueError("音频包含无效采样")
    return samples


def compute_fbank(samples, config):
    options = knf.FbankOptions()
    options.frame_opts.samp_freq = config["sample_rate"]
    options.frame_opts.frame_length_ms = config["frame_length_ms"]
    options.frame_opts.frame_shift_ms = config["frame_shift_ms"]
    options.frame_opts.dither = 0
    options.frame_opts.snip_edges = config["snip_edges"]
    options.mel_opts.num_bins = config["mel_bins"]
    extractor = knf.OnlineFbank(options)
    extractor.accept_waveform(config["sample_rate"], (samples * config["sample_scale"]).tolist())
    extractor.input_finished()
    features = np.array([extractor.get_frame(i) for i in range(extractor.num_frames_ready)], dtype=np.float32)
    if not features.size:
        raise ValueError("音频没有产生有效特征")
    return features
