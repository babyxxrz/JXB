import { APP, COLOR_META } from './config.js';

const storageKey = 'jxb.web.captures.v1';
const limit = 100;
let localCaptures = [];
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (Array.isArray(saved)) localCaptures = saved.slice(0, limit);
} catch {
  // The preview can still show captures for the current page session.
}

export function recordMockCapture(event, workspace) {
  if (APP.api.mode !== 'mock' || event.mode !== 'simulation' || event.status !== 'queued'
    || !COLOR_META[event.color] || !Number.isFinite(event.x_mm) || !Number.isFinite(event.y_mm)) return;
  if (localCaptures.some((capture) => capture.capture_id === event.event_id)) return;

  const clamp = (value) => Math.max(0, Math.min(1, value));
  const x = clamp((event.x_mm - workspace.x_min) / (workspace.x_max - workspace.x_min || 1));
  const y = clamp((workspace.y_max - event.y_mm) / (workspace.y_max - workspace.y_min || 1));
  localCaptures = [{
    capture_id: event.event_id,
    task_id: event.task_id,
    captured_at_ms: event.occurred_at_ms,
    position: '工作区俯拍',
    simulated: true,
    width: 640,
    height: 360,
    detections: [{ color: event.color, x: 155 + x * 278, y: 68 + y * 162, width: 52, height: 52 }],
  }, ...localCaptures].slice(0, limit);
  try {
    localStorage.setItem(storageKey, JSON.stringify(localCaptures));
  } catch {
    // Keep the latest preview in memory if storage is unavailable.
  }
}

export async function loadCaptures() {
  if (APP.api.mode === 'mock') return localCaptures;
  if (!APP.api.capturesUrl) return [];
  const response = await fetch(APP.api.capturesUrl, { cache: 'no-store' });
  if (!response.ok) throw new Error('抓拍记录读取失败');
  const captures = await response.json();
  if (!Array.isArray(captures)) throw new Error('抓拍数据格式不正确');
  return captures.filter((item) => item.capture_id && item.image_url
    && Number.isFinite(item.captured_at_ms) && item.width > 0 && item.height > 0)
    // Preserve receiver order from the real archive; do not reorder by unverified device clocks.
    .slice(0, limit);
}

export function captureTime(ms) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
    minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3, hourCycle: 'h23',
  }).format(ms);
}

export function captureInfo(capture) {
  return [capture.simulated ? '模拟抓拍' : '', capture.position, (capture.recognized_points || []).map(p => `${COLOR_META[p.color]?.label || p.color}色 · XY ${Number(p.x_mm).toFixed(2)}, ${Number(p.y_mm).toFixed(2)} mm`).join('；'), capture.task_id, capture.time_basis === 'image_file_mtime' ? '设备文件时间（UTC+8；设备时钟待核验）' : '']
    .filter(Boolean).join(' · ');
}

export function captureFrame(capture, annotated = true) {
  const frame = document.createElement('div');
  frame.className = 'capture-frame';
  frame.style.aspectRatio = `${capture.width} / ${capture.height}`;
  const detections = Array.isArray(capture.detections) ? capture.detections : [];
  if (capture.simulated) {
    const canvas = document.createElement('canvas');
    canvas.width = capture.width;
    canvas.height = capture.height;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', '模拟工作区抓拍');
    const context = canvas.getContext('2d');
    context.fillStyle = '#263749';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#465969';
    context.fillRect(100, 35, 440, 290);
    context.strokeStyle = '#ffffff38';
    context.setLineDash([7, 6]);
    context.strokeRect(130, 55, 380, 250);
    for (const { color, x, y, width, height } of detections) {
      context.fillStyle = COLOR_META[color]?.hex || '#abbdd3';
      context.fillRect(x + 5, y + 5, width - 10, height - 10);
    }
    frame.append(canvas);
  } else {
    const img = document.createElement('img');
    img.alt = '机械臂抓拍';
    img.src = capture.image_url;
    img.addEventListener('error', () => { img.hidden = true; const error = document.createElement('p'); error.textContent = '本次真实照片加载失败'; frame.append(error); }, { once: true });
    frame.append(img);
  }
  if (annotated) {
    for (const detection of detections) {
      const { color, x, y, width, height, confidence } = detection;
      if (![x, y, width, height].every(Number.isFinite)
        || x < 0 || y < 0 || width <= 0 || height <= 0
        || x + width > capture.width || y + height > capture.height) continue;
      const box = document.createElement('div');
      box.className = 'capture-box';
      box.style.left = `${x / capture.width * 100}%`;
      box.style.top = `${y / capture.height * 100}%`;
      box.style.width = `${width / capture.width * 100}%`;
      box.style.height = `${height / capture.height * 100}%`;
      const label = document.createElement('span');
      label.textContent = COLOR_META[color] ? `${COLOR_META[color].label}色积木` : '检测目标';
      if (Number.isFinite(confidence) && confidence >= 0 && confidence <= 1) {
        label.textContent += ` ${Math.round(confidence * 100)}%`;
      }
      box.append(label);
      frame.append(box);
    }
  }
  return frame;
}
