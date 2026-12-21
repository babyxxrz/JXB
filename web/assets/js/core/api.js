// api.js — 统一数据层
// mock 模式:由本地模拟引擎驱动(mock.js),页面无需感知数据来源;
// real 模式:轮询后端 HTTP 接口(周期 ≤1s),后端就绪后将 APP.api.mode 改为 'real' 即可。

import { APP } from './config.js';
import { initRealData } from './real-data.js?v=preview-sync-4';
import { getState, update, pushEvent } from './store.js';
import { createMockEngine } from './mock.js';
import { showToast } from './ui.js';

let engine = null;
let polling = false;
let banner;
let message;
let retry;

function connection(status, lastSuccess = getState().connection?.lastSuccess || null) {
  update({ connection: { status, lastSuccess } });
  if (!banner) return;
  const labels = { connecting: '正在连接控制服务…', online: '控制服务在线',
    disconnected: '控制服务已断开，设备状态和记录保留上次结果',
    stale: '控制数据已过期，正在尝试重新连接' };
  message.textContent = labels[status] + (lastSuccess ? ' · 最近更新 ' + new Date(lastSuccess).toLocaleTimeString() : '');
  banner.style.background = status === 'online' ? '#edf7ef' : '#fff2df';
  retry.disabled = polling;
}

/** 页面加载时调用一次,建立数据通道 */
export function init() {
  if (APP.api.boardUnified) { initRealData(); return; }
  if (APP.api.mode === 'mock') {
    update({ connection: { status: 'simulation', lastSuccess: null } });
    engine = createMockEngine();
    return;
  }
  banner = document.createElement('div');
  banner.className = 'card';
  banner.style.marginBottom = '16px';
  message = document.createElement('span');
  message.setAttribute('role', 'status');
  retry = document.createElement('button');
  retry.className = 'btn';
  retry.textContent = '重新连接';
  retry.style.marginLeft = '12px';
  retry.addEventListener('click', pollReal);
  banner.append(message, retry);
  document.querySelector('.page-head')?.after(banner);
  connection('connecting');
  pollReal();
  setInterval(pollReal, APP.api.pollMs);
  setInterval(() => {
    const current = getState().connection;
    if (current?.status === 'online' && Date.now() - current.lastSuccess > 4000) connection('stale');
  }, 500);
}

/** 控制指令(task_command 契约:start / stop,返回 accepted) */
export const commands = {
  start() {
    if (APP.api.mode === 'mock') {
      const accepted = engine.commandStart();
      if (accepted) showToast('任务已启动');
      return Promise.resolve({ accepted });
    }
    return sendCommand({ action: 'start' });
  },
  stop() {
    if (APP.api.mode === 'mock') {
      const accepted = engine.commandStop();
      if (accepted) showToast('已下发停止,机械臂 ≤1s 内停止派发');
      return Promise.resolve({ accepted });
    }
    return sendCommand({ action: 'stop' });
  },
  selfCheck() {
    if (APP.api.mode === 'mock') {
      const accepted = engine.commandSelfCheck();
      if (accepted) showToast('开始开机自检');
      return Promise.resolve({ accepted });
    }
    return sendCommand({ action: 'self_check' });
  },
  demo(action) {
    if (APP.api.mode === 'mock') {
      if (engine.commandDemo(action)) showToast(`已触发演示动作:${action === 'wave' ? '挥手' : '舞蹈'}`);
      return;
    }
    sendCommand({ action: 'demo', demo_action: action });
  },
};

/** 参数配置:real 模式读写后端 /api/config;mock 模式由 store 与 localStorage 管理 */
export const configApi = {
  async load() {
    const res = await fetch(`${APP.api.baseUrl}/config`);
    if (!res.ok) throw new Error(`config load failed: ${res.status}`);
    return res.json();
  },
  async save(cfg) {
    const res = await fetch(`${APP.api.baseUrl}/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg),
    });
    if (!res.ok) {
      const detail = await res.json().catch(() => null);
      throw new Error(detail?.detail || `config save failed: ${res.status}`);
    }
  },
};

/* ------------------------------ real 模式 ------------------------------ */

async function sendCommand(body) {
  if (APP.api.boardUnified) { showToast('请在真实任务入口确认后操作', 'error'); return { accepted:false, error_code:'USE_REAL_TASK_ENTRY' }; }
  if (body.action !== 'stop' && getState().connection?.status !== 'online') {
    showToast('控制连接未恢复，请先重新连接', 'error');
    return { accepted: false, error_code: 'CONTROL_UNAVAILABLE' };
  }
  try {
    const res = await fetch(`${APP.api.baseUrl}/command`, {
      method: 'POST',
      signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request_id: crypto.randomUUID(), ...body }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || '控制服务返回错误');
    if (!data.accepted) showToast(`指令未接受:${data.error_code || '未知错误'}`, 'error');
    return data;
  } catch {
    connection('disconnected');
    showToast('无法连接后端服务', 'error');
    return { accepted: false, error_code: 'CONTROL_UNAVAILABLE' };
  }
}

async function pollReal() {
  if (polling) return;
  polling = true;
  if (retry) retry.disabled = true;
  try {
    const [stateRes, eventsRes] = await Promise.all([
      fetch(`${APP.api.baseUrl}/state`, { signal: AbortSignal.timeout(3000), cache: 'no-store' }),
      fetch(`${APP.api.baseUrl}/events?since=${encodeURIComponent(getState().events[0]?.event_id || '')}`, { signal: AbortSignal.timeout(3000), cache: 'no-store' }),
    ]);
    if (!stateRes.ok || !eventsRes.ok) throw new Error('HTTP failure');
    const device = await stateRes.json();
    const events = await eventsRes.json();
    if (!['idle', 'running', 'stopping', 'fault'].includes(device.state) || !Array.isArray(events)) {
      throw new Error('Invalid response');
    }
    update({
      device: { state: device.state },
      selfCheck: {
        running: device.self_check?.running ?? false,
        items: device.self_check?.items ?? [],
        checkedAt: device.self_check?.checked_at_ms ?? null,
      },
    });
    connection('online', Date.now());
    // 后端按 event_id 去重,前端再兜底一次(幂等入库)
    const known = new Set(getState().events.map((e) => e.event_id));
    for (const ev of (events || []).reverse()) {
      if (!known.has(ev.event_id)) pushEvent(ev);
    }
  } catch {
    connection('disconnected');
  } finally {
    polling = false;
    if (retry) retry.disabled = false;
  }
}
