// monitor.js — 运行监控页
// 展示设备状态与自检结果，提供任务启停和自检控制，实时刷新事件流。

import { init, commands, configApi } from '../core/api.js';
import { getState, subscribe, update } from '../core/store.js';
import { renderSidebar, badge, fmt } from '../core/ui.js';
import { drawWorkspace } from './workspace-map.js';
import { captureFrame, captureInfo, captureTime, loadCaptures } from '../core/captures.js';
import {
  APP, DEVICE_STATE_META, STATUS_META, COLOR_META, ERROR_META,
} from '../core/config.js';

const el = {
  hero: document.getElementById('hero'),
  checkList: document.getElementById('check-list'),
  checkHint: document.getElementById('check-hint'),
  btnStart: document.getElementById('btn-start'),
  btnStop: document.getElementById('btn-stop'),
  btnCheck: document.getElementById('btn-check'),
  feed: document.getElementById('feed'),
  map: document.getElementById('workspace-map'),
  target: document.getElementById('map-target'),
  taskHeading: document.getElementById('task-heading'),
  taskSource: document.getElementById('task-source'),
  taskPosition: document.getElementById('task-position'),
  taskColor: document.getElementById('task-color'),
  taskCaptureLink: document.getElementById('task-capture-link'),
  taskBin: document.getElementById('task-bin'),
  taskStatus: document.getElementById('task-status'),
  taskDuration: document.getElementById('task-duration'),
  taskError: document.getElementById('task-error'),
  taskFollow: document.getElementById('task-follow'),
  reviewBanner: document.getElementById('review-banner'),
  reviewLabel: document.getElementById('review-label'),
  taskEmpty: document.getElementById('task-empty'),
  taskOverview: document.getElementById('task-overview'),
  checkPanel: document.getElementById('check-panel'),
  checkSummary: document.getElementById('check-summary'),
  eventHelp: document.getElementById('event-help'),
};

const viewButtons = [...document.querySelectorAll('.view-switch button')];
let selectedTaskId = null;
let displayedTaskId = null;
let captures = [];
let captureError = false;
const capturePanel = document.getElementById('latest-capture');

/* ------------------------------ 初始化 ------------------------------ */

renderSidebar('monitor');
el.btnStart.addEventListener('click', () => commands.start());
el.btnStop.addEventListener('click', () => commands.stop());
el.btnCheck.addEventListener('click', () => {
  el.checkPanel.open = true;
  commands.selfCheck();
});
for (const button of viewButtons) {
  button.addEventListener('click', () => showView(button.id));
}
el.taskFollow.addEventListener('click', () => {
  selectedTaskId = null;
  render(getState());
  el.taskHeading.focus();
});
el.feed.addEventListener('click', (event) => {
  const taskButton = event.target.closest('button[data-task-id]');
  if (!taskButton) return;
  selectedTaskId = taskButton.dataset.taskId;
  showView('view-map');
  render(getState());
  el.taskHeading.focus();
});
if (APP.api.mode === 'real') {
  el.map.hidden = true;
  el.target.textContent = '正在读取工作区配置…';
}
init();
render(getState());
subscribe(render);
if (APP.api.mode === 'real') refreshCaptures();
if (APP.api.mode === 'real') {
  configApi.load()
    .then((config) => {
      el.map.hidden = false;
      update({ config });
    })
    .catch(() => {
      el.map.hidden = true;
      el.target.textContent = '工作区配置读取失败';
    });
}

/* ------------------------------ 渲染 ------------------------------ */

function showView(id) {
  for (const button of viewButtons) {
    const active = button.id === id;
    button.setAttribute('aria-pressed', String(active));
    document.getElementById(button.getAttribute('aria-controls')).hidden = !active;
  }
}

function render(state) {
  const seen = new Set();
  const latestTasks = [];
  for (const event of state.events) {
    if (seen.has(event.task_id)) continue;
    seen.add(event.task_id);
    latestTasks.push(event);
  }
  const activeTask = state.device.state === 'running'
    ? latestTasks.find((event) => event.status === 'queued' || event.status === 'running')
    : null;
  const selected = latestTasks.find((event) => event.task_id === selectedTaskId);
  if (!selected) selectedTaskId = null;
  if (APP.api.mode === 'mock') refreshCaptures();
  else renderCapture();
  const target = selected || activeTask || latestTasks[0];
  renderHero(state);
  renderTask(target, selected ? '所选任务' : (activeTask ? '当前任务' : '最近任务'));
  renderSelfCheck(state);
  renderControls(state);
  renderFeed(state);
  if (!el.map.hidden) {
    drawWorkspace(el.map, state.config, target, Boolean(!selected && activeTask));
    if (!Number.isFinite(target?.x_mm) || !Number.isFinite(target?.y_mm)) {
      el.target.textContent = target ? '当前任务缺少抓取坐标' : '启动任务后显示抓取点';
    } else {
      const { x_min, x_max, y_min, y_max } = state.config.workspace;
      const inside = target.x_mm >= x_min && target.x_mm <= x_max
        && target.y_mm >= y_min && target.y_mm <= y_max;
      el.target.textContent = inside ? '圆点标示抓取位置' : '抓取点超出方块放置区';
    }
  }
}

async function refreshCaptures() {
  try {
    captures = await loadCaptures();
    captureError = false;
  } catch {
    captureError = true;
  }
  renderCapture();
  updateTaskCaptureLink();
  if (APP.api.mode === 'real' && APP.api.capturesUrl) {
    setTimeout(refreshCaptures, APP.api.pollMs);
  }
}

function renderCapture() {
  const capture = captures[0];
  const message = captureError ? '抓拍服务暂时不可用。'
    : APP.api.mode === 'mock' ? '等待首张模拟抓拍'
    : APP.api.capturesUrl ? '等待机械臂上传抓拍。' : '抓拍服务未接入。';
  const key = capture ? JSON.stringify([capture, captureError]) : message;
  if (capturePanel.dataset.rendered === key) return;
  capturePanel.dataset.rendered = key;
  capturePanel.replaceChildren();
  const viewport = document.createElement('div');
  viewport.className = 'latest-capture-viewport';
  if (capture) {
    const frame = captureFrame(capture);
    frame.style.width = `min(100%, ${56.25 * capture.width / capture.height}cqw)`;
    viewport.append(frame);
  } else {
    viewport.textContent = message;
  }
  capturePanel.append(viewport);
  const meta = document.createElement('p');
  meta.className = 'capture-meta latest-capture-meta';
  if (capture) {
    const time = document.createElement('strong');
    time.textContent = captureTime(capture.captured_at_ms);
    meta.append(time, document.createTextNode(` · ${captureInfo(capture)}`));
  } else if (!captureError && APP.api.mode === 'mock') {
    meta.textContent = '启动任务后自动更新';
  }
  capturePanel.append(meta);
  if (capture && captureError) {
    const hint = document.createElement('p');
    hint.className = 'capture-empty';
    hint.textContent = message;
    capturePanel.append(hint);
  }
}

function renderTask(task, label) {
  displayedTaskId = task?.task_id ?? null;
  updateTaskCaptureLink();
  el.taskHeading.textContent = task && selectedTaskId === null ? `${label} · ${task.task_id}` : '分拣任务';
  const modes = { simulation: '模拟事件', real: '实机事件', fallback: '降级模式' };
  el.taskSource.textContent = modes[task?.mode] || '';
  el.reviewBanner.hidden = selectedTaskId === null;
  el.reviewLabel.textContent = selectedTaskId ? `正在回看 ${selectedTaskId}` : '';
  el.taskEmpty.hidden = Boolean(task);
  el.taskOverview.hidden = !task;
  el.taskPosition.textContent = task ? `${fmt.coord(task)} mm` : '—';
  const color = COLOR_META[task?.color];
  el.taskColor.replaceChildren(color ? badge(`${color.label}色积木`, color.hex) : '—');
  el.taskBin.replaceChildren();
  el.taskBin.append(color ? badge(`${color.label}色投放区`, color.hex) : '—');
  const status = STATUS_META[task?.status];
  el.taskStatus.replaceChildren();
  el.taskStatus.append(status ? badge(status.label, status.hex) : (task?.status || '等待任务'));
  el.taskDuration.textContent = fmt.duration(task?.started_at_ms, task?.finished_at_ms);
  el.taskError.hidden = !task?.error_code;
  el.taskError.textContent = task?.error_code
    ? (ERROR_META[task.error_code]?.label || task.error_code)
    : '';
}

function updateTaskCaptureLink() {
  const available = displayedTaskId !== null
    && captures.some((capture) => capture.task_id === displayedTaskId);
  el.taskCaptureLink.hidden = !available;
  if (available) {
    el.taskCaptureLink.textContent = `查看 ${displayedTaskId} 的抓拍`;
    el.taskCaptureLink.href = `pages/captures.html?${new URLSearchParams({ task: displayedTaskId })}`;
  }
}

function renderHero(state) {
  const meta = DEVICE_STATE_META[state.device.state] || DEVICE_STATE_META.idle;
  el.hero.textContent = '';

  const left = document.createElement('div');
  left.className = 'hero-state';
  const dot = document.createElement('span');
  dot.className = 'state-dot';
  dot.style.setProperty('--dot', meta.hex);
  const name = document.createElement('span');
  name.className = 'state-name';
  name.textContent = meta.label;
  left.append(dot, name);

  const right = document.createElement('div');
  right.className = 'hero-meta';

  const mode = document.createElement('span');
  mode.textContent = APP.api.mode === 'mock'
    ? '模拟模式'
    : '后端连接模式';
  right.appendChild(mode);
  el.hero.append(left, right);
}

function renderSelfCheck(state) {
  const { selfCheck } = state;
  const hasFailure = selfCheck.items.some((item) => item.status !== 'ok');
  el.checkSummary.textContent = selfCheck.running ? '检查中'
    : hasFailure ? '有异常'
    : selfCheck.items.length ? '已通过' : '尚未自检';
  if (hasFailure && !selfCheck.running) el.checkPanel.open = true;
  el.checkList.textContent = '';

  if (selfCheck.items.length === 0) {
    const li = document.createElement('li');
    li.textContent = selfCheck.running ? '自检进行中…' : '尚未自检,启动任务或点击「开机自检」';
    el.checkList.appendChild(li);
  } else {
    for (const item of selfCheck.items) {
      const li = document.createElement('li');
      const icon = document.createElement('span');
      icon.className = `check-icon ${item.status}`;
      icon.textContent = item.status === 'ok' ? '✓' : '✕';
      const name = document.createElement('span');
      name.textContent = item.name;
      li.append(icon, name);
      el.checkList.appendChild(li);
    }
  }

  el.checkHint.textContent = selfCheck.checkedAt
    ? `最近一次自检:${fmt.timeFull(selfCheck.checkedAt)}`
    : '启动任务时自动执行自检,任一异常将禁止启动。';
}

function renderControls(state) {
  const { device, selfCheck } = state;
  const busy = device.state === 'running'
    || device.state === 'stopping'
    || selfCheck.running;

  el.btnStart.disabled = busy;
  el.btnStop.disabled = !(device.state === 'running' || selfCheck.running);
  el.btnCheck.disabled = busy;
}

function renderFeed(state) {
  el.feed.textContent = '';
  const recent = state.events.slice(0, 8);
  el.eventHelp.hidden = recent.length === 0;
  if (recent.length === 0) {
    const li = document.createElement('li');
    li.textContent = '暂无事件,启动任务后事件将在此实时刷新。';
    li.style.color = 'var(--ink-3)';
    el.feed.appendChild(li);
    return;
  }
  for (const ev of recent) {
    const li = document.createElement('li');
    const time = document.createElement('span');
    time.className = 'feed-time';
    time.textContent = fmt.time(ev.occurred_at_ms);
    const color = document.createElement('span');
    color.className = 'feed-color';
    color.appendChild(badge(COLOR_META[ev.color]?.label || ev.color, COLOR_META[ev.color]?.hex || '#898781'));
    const task = document.createElement('button');
    task.type = 'button';
    task.className = 'feed-task text-button';
    task.dataset.taskId = ev.task_id;
    if (ev.task_id === selectedTaskId) task.setAttribute('aria-current', 'true');
    task.textContent = ev.task_id;
    const status = document.createElement('span');
    const sm = STATUS_META[ev.status] || { label: ev.status, hex: '#898781' };
    status.appendChild(badge(sm.label, sm.hex));
    li.append(time, task, color, status);
    el.feed.appendChild(li);
  }
}
