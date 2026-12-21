import {emptyResult,inspectPhoto} from './vision-result.js?v=edge2';
import {DISPLAY_WORKSPACE} from './workspace-display.js?v=160-1';
// monitor.js — 运行监控页
// 展示设备状态与自检结果，提供任务启停和自检控制，实时刷新事件流。

import { init, commands, configApi } from '../core/api.js?v=preview-sync-4';
import { getState, subscribe, update } from '../core/store.js';
import { renderSidebar, badge, fmt } from '../core/ui.js?v=nav-stats-3';
import { drawTrajectory } from './trajectory-view.js?v=footprint-1';
import { drawWorkspace } from './workspace-map.js?v=footprint-1';
import { captureChoice, elapsedText } from './live-view.js?v=accurate-time-2';
import { renderTaskReports } from './task-report-view.js?v=1';
import { coordinateScene, progressText } from './coordinate-scene.js?v=completed-2';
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
let selectedTaskId = new URLSearchParams(location.search).get('task');
let displayedTaskId = null;
let captures = [];
let captureError = false;
let retainedCapture = null;
let durationTask = null;
let durationAnchor = null;
const capturePanel = document.getElementById('latest-capture');

/* ------------------------------ 初始化 ------------------------------ */

renderSidebar('monitor');
el.btnStart.addEventListener('click', () => {
  if (APP.api.boardUnified) document.dispatchEvent(new CustomEvent('jxb:board-action', { detail: 'start' }));
  else commands.start();
});
el.btnStop.addEventListener('click', () => {
  if (APP.api.boardUnified) document.dispatchEvent(new CustomEvent('jxb:board-action', { detail: 'stop' }));
  else commands.stop();
});
el.btnCheck.addEventListener('click', () => {
  if (APP.api.boardUnified) { document.dispatchEvent(new CustomEvent('jxb:board-action', { detail: 'ready' })); return; }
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
if (APP.api.mode === 'real' && !APP.api.boardUnified) refreshCaptures();
if (APP.api.mode === 'real' && !APP.api.boardUnified) {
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
  if (APP.api.boardUnified) { captures = state.captures || []; el.map.hidden = false; }
  const seen = new Set();
  const latestTasks = [];
  for (const event of (APP.api.boardUnified ? state.boardTasks || [] : state.events)) {
    if (seen.has(event.task_id)) continue;
    seen.add(event.task_id);
    latestTasks.push(event);
  }
  const activeTask = state.device.state === 'running'
    ? latestTasks.find((event) => event.status === 'queued' || event.status === 'running')
    : null;
  const selected = latestTasks.find((event) => event.task_id === selectedTaskId);
  if (!selected && latestTasks.length) selectedTaskId = null;
  if (APP.api.mode === 'mock') refreshCaptures();
  else if (!APP.api.boardUnified) renderCapture();
  const target = selected || activeTask || latestTasks[0];
  renderTaskReports(target,state.connection?.status==='online');
  renderHero(state);
  renderTask(target, selected ? '所选任务' : (activeTask ? '当前任务' : '最近任务'));
  if (APP.api.boardUnified) renderCapture();
  renderSelfCheck(state);
  renderControls(state);
  renderFeed(state);
  if (!el.map.hidden) {
    const choice = APP.api.boardUnified ? captureChoice(target, captures, retainedCapture, !!selectedTaskId) : null;
    const frame = choice?.capture;
    const scene = APP.api.boardUnified ? coordinateScene(target, frame) : target;
    document.getElementById('coordinate-progress').textContent = progressText(target, frame);
    if (APP.api.boardUnified) drawTrajectory(el.map, target, state.config, state.connection?.status === 'online', state.boardTasks || []);
    else drawWorkspace(el.map, state.config, scene, !selected);
    if(APP.api.boardUnified&&frame){
      const points=frame.recognized_points||[];
      const seen=new Set(points.map(p=>p.color));
      const colors=['red','blue','green','yellow'];
      const detected=colors.filter(c=>seen.has(c)).map(c=>COLOR_META[c]?.label||c);
      const missing=colors.filter(c=>!seen.has(c)).map(c=>COLOR_META[c]?.label||c);
      const w=DISPLAY_WORKSPACE;
      const outside=points.filter(p=>p.x_mm<w.x_min||p.x_mm>w.x_max||p.y_mm<w.y_min||p.y_mm>w.y_max).length;
      el.target.textContent=`这张照片识别到${points.length}块（${detected.join('、')||'无'}）；未检出：${missing.join('、')||'无'}。${outside?`参考框外${outside}块，是否可抓取以规划为准。`:''}轮廓按30 mm边长示意，方向未标定；中心点为拍摄时识别位置。`;
    } else if (!Number.isFinite(target?.x_mm) || !Number.isFinite(target?.y_mm)) {
      el.target.textContent = scene?.recognized_points?.length ? `本张照片识别到 ${scene.recognized_points.length} 个方块；圆点为拍摄时位置` : target ? '当前任务缺少抓取坐标' : '启动任务后显示抓取点';
    } else {
      const { x_min, x_max, y_min, y_max } = DISPLAY_WORKSPACE;
      const inside = target.x_mm >= x_min && target.x_mm <= x_max
        && target.y_mm >= y_min && target.y_mm <= y_max;
      el.target.textContent = inside ? (APP.api.boardUnified ? '本任务抓取前识别点，不代表方块当前位置' : '圆点标示抓取位置') : '识别点位于160×160放置区外；是否可抓取以主程序规划为准';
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
  const task = getState().boardTasks?.find(t => t.task_id === (selectedTaskId || displayedTaskId));
  const choice = APP.api.boardUnified ? captureChoice(task, captures, retainedCapture, !!selectedTaskId) : {capture:captures[0],retained:false};
  const capture = choice.capture;
  if (capture && !selectedTaskId) retainedCapture = capture;
  const message = captureError ? '抓拍服务暂时不可用。'
    : APP.api.mode === 'mock' ? '等待首张模拟抓拍'
    : APP.api.boardUnified ? '本任务尚无对应的真实照片，不使用其他任务照片替代。' : APP.api.capturesUrl ? '等待机械臂上传抓拍。' : '抓拍服务未接入。';
  const key = capture ? JSON.stringify([capture, captureError, choice.retained, task?.task_id, task?.status, emptyResult(task)]) : message;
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
  if (choice.retained) {
    const notice=document.createElement('p');notice.className='capture-meta';notice.setAttribute('role','status');
    const pending=['running','queued','stopping'].includes(task?.status);
    notice.textContent=pending?'保留上一任务抓拍，等待本任务有效照片后替换。':'本任务尚未提供新照片，继续保留上一次有效抓拍。';
    capturePanel.append(notice);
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
  if (capture && !captureError && !choice.retained && task && capture.task_id===task.task_id &&
      ['succeeded','skipped'].includes(task.status) && (task.kind==='preview' || emptyResult(task)) &&
      capture.recognized_points?.length===0) {
    const img=viewport.querySelector('img');
    if(img) inspectPhoto(viewport,capturePanel);
  }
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
  el.taskHeading.textContent = task && selectedTaskId === null ? `${task.kind === 'preview' ? '识别预览' : label} · ${task.task_id}` : '分拣任务';
  const modes = { simulation: '模拟事件', real: '实机事件', fallback: '降级模式' };
  el.taskSource.textContent = APP.api.boardUnified ? (task ? `${({voice:"语音指令",voice_corrected:"语音人工修正",manual_text:"手动文字",button:"按钮指令"})[task.command_source] || ""} · 真实${task.kind === 'preview' ? '预览（非分拣）' : '分拣任务'} · 控制器记录，未由传感器验证投放` : '真实数据') : modes[task?.mode] || '';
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
  el.taskStatus.append(status ? badge(task?.kind === 'preview' && task?.status === 'succeeded' ? '预览完成' : APP.api.boardUnified && task?.status === 'succeeded' ? '流程完成' : status.label, status.hex) : (task?.status || '等待任务'));
  if(task){
    const actual=task.execution_profiles||{};
    const speed={standard:'标准',balanced:'均衡','fast-v2':'高速V2'};const handoff={standard:'标准',continuous:'连续','continuous-v2':'连续V2','continuous-v3':'连续V3'};
    el.taskSource.textContent+=` · 请求档位：${speed[task.speed_profile]||'未记录'}速度／${handoff[task.handoff_profile]||'未记录'}衔接`;
    el.taskSource.textContent+=actual.speed_profile&&actual.handoff_profile?` · 日志实际：${speed[actual.speed_profile]||actual.speed_profile}速度／${handoff[actual.handoff_profile]||actual.handoff_profile}衔接`:' · 实际档位待日志确认';
  }
  const empty=['succeeded','skipped'].includes(task?.status) && emptyResult(task);
  const finishLabels={operator_cancelled:'用户结束本批',operator_declined_requested_colour:'指定目标被跳过',operator_skipped_remaining:'剩余目标已跳过'};
  if(task?.kind==='run'&&(empty||finishLabels[task.finish_reason]||task.skipped_colors?.length)){
    el.taskStatus.replaceChildren(empty||finishLabels[task.finish_reason]||'部分完成（有跳过）');
    el.taskSource.textContent+=` · 控制器记录完成：${(task.completed_colors||[]).join('、')||'无'} · 本批跳过：${(task.skipped_colors||[]).join('、')||'无'}`;
  }
  if(task?.layout_policy){
    const policy={ask:'逐块确认（历史）',nearest:'最近优先'};
    const actual=task.execution_profiles?.layout_policy;
    el.taskSource.textContent+=` · 请求策略：${policy[task.layout_policy]||task.layout_policy}／日志实际：${policy[actual]||actual||'待确认'}`;
    const prediction=task.execution_profiles?.collision_prediction_performed;
    if(prediction===false)el.taskSource.textContent+=' · 未进行其他方块碰撞预测';
  }
  durationTask=task;
  const motion=task?.progress?.motion_feedback_ms;
  document.getElementById('task-motion-duration').textContent=Number.isFinite(motion)?`动作反馈累计 ${(motion/1000).toFixed(1)} s（不含识别等待）`:'';
  if (APP.api.boardUnified && task?.kind==='run' && Number.isFinite(task.elapsed_ms)) {
    // Refresh the monotonic anchor from each real service snapshot, never from PC/device wall-clock subtraction.
    const signature=JSON.stringify([task.task_id,task.elapsed_ms,task.status]);
    if(durationAnchor?.signature!==signature) durationAnchor={task_id:task.task_id,elapsed_ms:task.elapsed_ms,received_at:performance.now(),signature};
  }
  renderDuration();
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
  const review = APP.api.boardUnified && state.realSource?.board?.recovery_required && !state.realSource?.board?.active_job;
  const meta = review ? {label:'待核对',hex:'#b87710'} : DEVICE_STATE_META[state.device.state] || DEVICE_STATE_META.idle;
  const offline = APP.api.mode === 'real' && state.connection?.status !== 'online';
  el.hero.textContent = '';

  const left = document.createElement('div');
  left.className = 'hero-state';
  const dot = document.createElement('span');
  dot.className = 'state-dot';
  dot.style.setProperty('--dot', meta.hex);
  const name = document.createElement('span');
  name.className = 'state-name';
  name.textContent = offline ? '连接待恢复' : APP.api.boardUnified && state.device.state === 'idle' ? '无运行任务' : meta.label;
  left.append(dot, name);

  const right = document.createElement('div');
  right.className = 'hero-meta';

  const mode = document.createElement('span');
  mode.textContent = APP.api.mode === 'mock'
    ? '模拟模式'
    : APP.api.boardUnified ? '真实任务数据' : '后端连接模式';
  right.appendChild(mode);
  el.hero.append(left, right);
}

function renderSelfCheck(state) {
  if (APP.api.boardUnified) { el.checkPanel.hidden = true; return; }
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
  if (APP.api.boardUnified) {
    // Real toolbar capabilities are managed by board.js; archive refresh must not overwrite them.
    return;
  }
  const { device, selfCheck } = state;
  const busy = device.state === 'running'
    || device.state === 'stopping'
    || selfCheck.running;

  el.btnStart.disabled = busy;
  el.btnStop.disabled = !(device.state === 'running' || selfCheck.running);
  el.btnCheck.disabled = busy;
  if (APP.api.mode === 'real' && state.connection?.status !== 'online') {
    el.btnStart.disabled = true;
    el.btnCheck.disabled = true;
  }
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

function renderDuration(){
  if(!APP.api.boardUnified){el.taskDuration.textContent=fmt.duration(durationTask?.started_at_ms,durationTask?.finished_at_ms);return;}
  el.taskDuration.textContent=elapsedText(durationTask,durationAnchor,performance.now(),getState().connection?.status==='online');
}
const durationTicker=setInterval(renderDuration,100);
window.addEventListener('pagehide',()=>clearInterval(durationTicker),{once:true});
