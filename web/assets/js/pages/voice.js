import { commands } from '../core/api.js';
import { getState, subscribe } from '../core/store.js';
import { APP } from '../core/config.js';

const element = (id) => document.getElementById(id);
const toggle = element('voice-toggle');
const panel = element('voice-panel');
const record = element('voice-record');
const stop = element('voice-stop');
const file = element('voice-file');
const audio = element('voice-audio');
const status = element('voice-status');
const text = element('voice-text');
const intent = element('voice-intent');
const confirm = element('voice-confirm');
const recognize = element('voice-recognize');
let audioBlob;
let recognitionRequest;
let recorder;
let stream;
let audioUrl;
let pending;
let requesting = false;
let requestVersion = 0;
let submittingCommand = false;

function cancelRecognition() {
  requestVersion++;
  recognitionRequest?.abort();
  recognize.textContent = '提交语音识别';
  text.disabled = false;
  element('voice-parse').disabled = false;
}

toggle.addEventListener('click', () => {
  panel.hidden = !panel.hidden;
  toggle.setAttribute('aria-expanded', String(!panel.hidden));
});

function resetIntent() {
  pending = null;
  confirm.disabled = true;
  intent.textContent = '等待解析';
}

function setAudio(blob) {
  cancelRecognition();
  audioBlob = blob;
  recognize.disabled = false;
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = URL.createObjectURL(blob);
  audio.src = audioUrl;
  audio.hidden = false;
  text.value = '';
  resetIntent();
}

record.addEventListener('click', async () => {
  if (requesting) return;
  resetIntent();
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    status.textContent = '浏览器无法录音，请使用上传音频。';
    return;
  }
  requesting = true;
  cancelRecognition();
  recognize.disabled = true;
  record.disabled = true;
  file.disabled = true;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recorder = new MediaRecorder(stream);
    const chunks = [];
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size) chunks.push(event.data);
    });
    recorder.addEventListener('stop', () => {
      stream.getTracks().forEach((track) => track.stop());
      stop.disabled = true;
      record.disabled = false;
      file.disabled = false;
      if (chunks.length) {
        setAudio(new Blob(chunks, { type: recorder.mimeType }));
        status.textContent = '录音完成，可回放并填写模拟识别文字。';
      } else {
        status.textContent = '未录到音频，请重新录制。';
      }
    });
    recorder.start();
    stop.disabled = false;
    status.textContent = '正在录音，结束后可回放。';
  } catch {
    stream?.getTracks().forEach((track) => track.stop());
    record.disabled = false;
    file.disabled = false;
    recognize.disabled = !audioBlob;
    status.textContent = '无法使用麦克风，请检查权限或上传音频。';
  } finally {
    requesting = false;
  }
});

stop.addEventListener('click', () => {
  if (recorder?.state === 'recording') recorder.stop();
});
file.addEventListener('change', () => {
  const selected = file.files[0];
  if (!selected) return;
  if (!selected.size || selected.size > 20 * 1024 * 1024) {
    status.textContent = '请选择大小在 20 MB 以内的有效音频文件。';
    file.value = '';
    return;
  }
  setAudio(selected);
  status.textContent = `已选择 ${selected.name}，可回放并填写模拟识别文字。`;
});
audio.addEventListener('error', () => {
  status.textContent = '浏览器无法回放此音频，请换用 WAV 或其他支持的格式。';
});
text.addEventListener('input', resetIntent);

recognize.addEventListener('click', async () => {
  if (!audioBlob) return;
  const version = ++requestVersion;
  const controller = new AbortController();
  recognitionRequest = controller;
  const timeout = setTimeout(() => controller.abort(), 50000);
  resetIntent();
  text.value = '';
  recognize.disabled = true;
  recognize.textContent = '正在提交…';
  text.disabled = true;
  element('voice-parse').disabled = true;
  status.dataset.state = '';
  status.textContent = '正在提交音频并等待识别…';
  try {
    const response = await fetch(APP.api.speechUrl, {
      method: 'POST',
      headers: { 'Content-Type': audioBlob.type || 'application/octet-stream' },
      body: audioBlob,
      signal: controller.signal,
    });
    const result = await response.json();
    if (version !== requestVersion) return;
    if (!response.ok) throw new Error(result.detail || '识别服务返回错误');
    if (typeof result.text !== 'string') throw new Error('识别服务返回格式不正确');
    text.value = result.text.trim();
    status.textContent = text.value ? '识别完成，请解析并确认操作。' : '未识别到有效文字，请重新录音。';
    status.dataset.state = text.value ? 'success' : 'error';
  } catch (error) {
    if (version === requestVersion) {
      status.dataset.state = 'error';
      status.textContent = error.name === 'AbortError' ? '识别等待超时或已取消，请重试。'
        : error instanceof TypeError ? '无法连接语音服务，请先启动本地语音服务。' : error.message;
    }
  } finally {
    clearTimeout(timeout);
    if (version === requestVersion) {
      recognize.disabled = !audioBlob;
      recognize.textContent = '提交语音识别';
      text.disabled = false;
      element('voice-parse').disabled = false;
    }
  }
});

function allowed(action, state) {
  const busy = state.selfCheck.running || ['running', 'stopping'].includes(state.device.state);
  return action === 'stop'
    ? state.device.state === 'running' || state.selfCheck.running
    : !busy;
}

element('voice-parse').addEventListener('click', () => {
  resetIntent();
  const normalized = text.value.trim().replace(/[\s，。！？,.!?]/g, '');
  const choices = {
    '开始分拣': ['start', '启动分拣任务'],
    '启动任务': ['start', '启动分拣任务'],
    '停止分拣': ['stop', '停止分拣任务'],
    '停止任务': ['stop', '停止分拣任务'],
    '开机自检': ['selfCheck', '开机自检'],
    '设备自检': ['selfCheck', '开机自检'],
  };
  const match = choices[normalized];
  if (!match) {
    intent.textContent = normalized ? '暂不支持该指令，请填写启动、停止或自检指令。' : '请先填写模拟识别文字。';
    return;
  }
  pending = { action: match[0], label: match[1] };
  refreshAvailability(getState());
});

function refreshAvailability(state) {
  if (!pending || submittingCommand) return;
  const available = allowed(pending.action, state);
  confirm.disabled = !available;
  intent.textContent = available ? `拟执行：${pending.label}` : `${pending.label} · 当前设备状态无法执行`;
}
subscribe(refreshAvailability);
confirm.addEventListener('click', async () => {
  if (submittingCommand || !pending || !allowed(pending.action, getState())) return;
  const { action, label } = pending;
  pending = null;
  confirm.disabled = true;
  submittingCommand = true;
  intent.textContent = '正在等待控制端答复…';
  try {
    const result = await commands[action]();
    intent.textContent = result?.accepted
      ? `${APP.api.mode === 'mock' ? '模拟控制已接受' : '控制端已接受'}：${label}`
      : `控制端未接受：${result?.error_code || '当前状态不允许执行'}`;
  } catch {
    intent.textContent = '控制请求失败，请检查服务连接。';
  } finally {
    submittingCommand = false;
  }
});
window.addEventListener('pagehide', () => {
  stream?.getTracks().forEach((track) => track.stop());
  if (audioUrl) URL.revokeObjectURL(audioUrl);
});
