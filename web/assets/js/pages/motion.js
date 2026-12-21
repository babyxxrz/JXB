import { APP, COLOR_META } from '../core/config.js';
import { getState, subscribe } from '../core/store.js';

const canvas = document.getElementById('motion-map');
const ctx = canvas.getContext('2d');
if (APP.api.boardUnified) {
  for (const id of ['motion-demo','motion-clear','motion-position','motion-block']) document.getElementById(id).hidden = true;
  document.getElementById('motion-status').textContent = '尚无连续实测位置反馈，当前仅显示真实识别抓取点';
  document.getElementById('motion-position').textContent = '不生成模拟搬运轨迹';
}
const status = document.getElementById('motion-status');
const position = document.getElementById('motion-position');
const demo = document.getElementById('motion-demo');
let points = [];
let last;
let receivedAt = 0;
let socket;
let retry;
let preview;
let closed = false;
let previewBlock;
let realBlock;
let blockReceivedAt = 0;

let taskPreview;
let taskStarted = 0;
let taskSequence = 0;
let carriedPosition;
const taskStream = crypto.randomUUID();
const phases = { approach: '接近', grasp: '夹取', lift: '抬升', transfer: '搬运', release: '投放', return: '返回' };

function receive(data, source) {
  if (data.frame_id !== 'robot_base' || data.unit !== 'mm'
    || ![data.x_mm, data.y_mm, data.z_mm, data.timestamp_ms].every(Number.isFinite)
    || typeof data.stream_id !== 'string' || !data.stream_id
    || !Number.isSafeInteger(data.seq) || data.seq < 0) return;
  if (last?.stream_id === data.stream_id && data.seq <= last.seq) return;
  if (last?.stream_id !== data.stream_id || last?.task_id !== data.task_id) {
    points = [];
    carriedPosition = null;
  }
  if (last && performance.now() - receivedAt > APP.telemetry.staleMs) points = [];
  last = { ...data, source };
  receivedAt = performance.now();
  if (['grasp', 'lift', 'transfer', 'release'].includes(data.phase)) {
    carriedPosition = last;
    points.push(last);
  }
  points = points.slice(-600);
  status.textContent = source === 'simulation' ? '模拟位置预览' : '正在接收位置数据';
  position.textContent = `XYZ ${data.x_mm.toFixed(1)}, ${data.y_mm.toFixed(1)}, ${data.z_mm.toFixed(1)} mm · ${phases[data.phase] || '阶段未提供'} · ${data.task_id || '任务未提供'} · ${source === 'simulation' ? '模拟' : data.source === 'measured' ? '实测反馈' : '指令位置'}`;
  draw();
}

function draw() {
  if (APP.api.boardUnified) return; // Feedback reconstruction is rendered on the primary map.
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const config = getState().config;
  const workspace = config.workspace;
  const block = last?.source === 'simulation' ? previewBlock : realBlock;
  const padScale = 148 / Math.max(1, workspace.x_max - workspace.x_min, workspace.y_max - workspace.y_min);
  const project = (p) => {
    const px = 360 + (p.x_mm - (workspace.x_min + workspace.x_max) / 2) * padScale;
    const py = 114 - (p.y_mm - (workspace.y_min + workspace.y_max) / 2) * padScale;
    const slots = { yellow: [172, 150], green: [172, 235], red: [548, 150], blue: [548, 235] };
    if (p.x_mm >= workspace.x_min && p.x_mm <= workspace.x_max
      && p.y_mm >= workspace.y_min && p.y_mm <= workspace.y_max) return [px * 2, py * 2];
    let weight = 0, dx = 0, dy = 0;
    for (const [color, bin] of Object.entries(config.bins)) {
      const distance = Math.hypot(p.x_mm - bin.x, p.y_mm - bin.y);
      if (distance < 0.01) return slots[color].map((v) => v * 2);
      const w = 1 / distance ** 4;
      const bx = 360 + (bin.x - (workspace.x_min + workspace.x_max) / 2) * padScale;
      const by = 114 - (bin.y - (workspace.y_min + workspace.y_max) / 2) * padScale;
      dx += (slots[color][0] - bx) * w;
      dy += (slots[color][1] - by) * w;
      weight += w;
    }
    const outside = Math.max(workspace.x_min - p.x_mm, p.x_mm - workspace.x_max,
      workspace.y_min - p.y_mm, p.y_mm - workspace.y_max, 0);
    const blend = Math.min(1, outside / 40);
    return [(px + dx / weight * blend) * 2, (py + dy / weight * blend) * 2];
  };
  document.getElementById('motion-block').textContent = block
    ? `检测点：${COLOR_META[block.color]?.label || '未知'}色 · (${block.x_mm.toFixed(1)}, ${block.y_mm.toFixed(1)}) mm · ${block.task_id || '任务未提供'}${last?.source === 'simulation' ? ' · 模拟' : performance.now() - blockReceivedAt > APP.telemetry.staleMs ? ' · 数据已过期' : ''}`
    : '等待检测位置数据';
  if (block) {
    const [bx, by] = project(carriedPosition || block);
    ctx.fillStyle = COLOR_META[block.color]?.hex || '#718396';
    ctx.fillRect(bx - 11, by - 11, 22, 22);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.strokeRect(bx - 11, by - 11, 22, 22);
  }
  ctx.strokeStyle = COLOR_META[block?.color]?.hex || '#2878be';
  ctx.lineWidth = 3;
  ctx.beginPath();
  points.forEach((p, index) => {
    const [px, py] = project(p);
    if (index === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();
}

function connect() {
  if (APP.api.boardUnified) return;
  if (closed || !APP.telemetry.url) return;
  status.textContent = '正在连接位置服务…';
  try { socket = new WebSocket(APP.telemetry.url); }
  catch { status.textContent = '位置服务地址无效'; return; }
  socket.addEventListener('message', (event) => {
    try {
      const data = JSON.parse(event.data);
      if (data.type === 'detection') {
        if (data.frame_id !== 'robot_base' || data.unit !== 'mm'
          || ![data.x_mm, data.y_mm, data.timestamp_ms].every(Number.isFinite)
          || !COLOR_META[data.color] || typeof data.stream_id !== 'string'
          || !Number.isSafeInteger(data.seq)) return;
        if (realBlock?.stream_id === data.stream_id && data.seq <= realBlock.seq) return;
        realBlock = data;
        blockReceivedAt = performance.now();
        draw();
        return;
      }
      if (!['measured', 'commanded'].includes(data.source)) return;
      receive(data, data.source);
    } catch { /* Invalid packets do not replace the last valid position. */ }
  });
  socket.addEventListener('close', () => {
    if (closed) return;
    status.textContent = '位置连接已断开，正在重连…';
    retry = setTimeout(connect, 2000);
  });
}

demo.hidden = true;
demo.addEventListener('click', () => {
  if (preview) {
    clearInterval(preview); preview = null;
    demo.textContent = '预览模拟位置';
    status.textContent = '模拟预览已停止';
    return;
  }
  points = []; last = null;
  previewBlock = { x_mm: -30, y_mm: 25, color: 'green', task_id: '位置预览' };
  const stream = crypto.randomUUID();
  const started = performance.now();
  let seq = 0;
  preview = setInterval(() => {
    const t = (performance.now() - started) / 1000;
    receive({ stream_id: stream, seq: seq++, timestamp_ms: Date.now(),
      frame_id: 'robot_base', unit: 'mm', task_id: '位置预览',
      x_mm: 100 * Math.cos(t), y_mm: 65 * Math.sin(t), z_mm: 80 + 25 * Math.sin(t / 2),
    }, 'simulation');
  }, 100);
  demo.textContent = '停止模拟预览';
});
document.getElementById('motion-clear').addEventListener('click', () => { points = last ? [last] : []; draw(); });
const staleTimer = setInterval(() => {
  if (last && performance.now() - receivedAt > APP.telemetry.staleMs
    && (preview || socket?.readyState === WebSocket.OPEN)) status.textContent = '位置数据已过期，等待新反馈';
  if (realBlock && !preview) draw();
}, 500);
const taskTimer = setInterval(() => {
  if (APP.api.mode !== 'mock' || APP.telemetry.url) return;
  const state = getState();
  const event = state.events[0];
  if (state.device.state !== 'running' || !event
    || !['queued', 'running'].includes(event.status)) {
    if (taskPreview) {
      status.textContent = '模拟任务已结束，保留最近位置';
      taskPreview = null;
    }
    return;
  }
  if (![event.x_mm, event.y_mm, event.z_mm].every(Number.isFinite)) return;
  if (taskPreview !== event.task_id) {
    clearInterval(preview); preview = null;
    taskPreview = event.task_id;
    taskStarted = performance.now();
    previewBlock = { ...event };
    demo.textContent = '预览模拟位置';
  }
  const bin = state.config.bins[event.color];
  if (!bin) return;
  const seconds = (performance.now() - taskStarted) / 1000;
  const progress = Math.min(1, Math.max(0, (seconds - 1.4) / 2));
  const phase = seconds < 0.7 ? 'approach' : seconds < 1.1 ? 'grasp'
    : seconds < 1.4 ? 'lift' : progress < 1 ? 'transfer' : 'release';
  receive({
    stream_id: taskStream, seq: taskSequence++, timestamp_ms: Date.now(),
    frame_id: 'robot_base', unit: 'mm', task_id: event.task_id, phase,
    x_mm: event.x_mm + (bin.x - event.x_mm) * progress,
    y_mm: event.y_mm + (bin.y - event.y_mm) * progress + Math.sin(progress * Math.PI) * 40,
    z_mm: phase === 'grasp' || phase === 'release' ? event.z_mm : event.z_mm + 40,
  }, 'simulation');
}, 100);
window.addEventListener('pagehide', () => {
  closed = true;
  clearTimeout(retry); clearInterval(preview); clearInterval(staleTimer); clearInterval(taskTimer);
  socket?.close();
});
draw();
subscribe(draw);
status.textContent = APP.api.boardUnified ? '没有连续实测位置反馈；图中仅保留本任务抓取前的识别点，不显示搬运轨迹' : APP.telemetry.url ? '正在连接位置服务…' : '位置服务未配置，可独立预览模拟位置';
connect();
if (APP.api.boardUnified) {
  for (const id of ['motion-map','motion-status','motion-position','motion-block','motion-demo','motion-clear']) {
    document.getElementById(id).hidden = true;
  }
}
