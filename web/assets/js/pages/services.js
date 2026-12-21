import { APP } from '../core/config.js';
import { SERVICE_KEY, validateServices } from '../core/service-config.js';

const section = document.createElement('section');
section.className = 'card';
const heading = document.createElement('h2');
heading.textContent = '服务连接';
const note = document.createElement('p');
note.className = 'panel-hint';
note.textContent = '保存到当前浏览器，刷新各页面后生效。127.0.0.1 指当前浏览器所在电脑。';
const form = document.createElement('form');
const grid = document.createElement('div');
grid.className = 'form-grid';
const fields = {};
const definitions = [
  ['mode', '控制运行模式', APP.api.mode],
  ['baseUrl', '控制 API 根地址（含 /api）', APP.api.baseUrl],
  ['capturesUrl', '抓拍列表 HTTP 地址（可留空）', APP.api.capturesUrl],
  ['speechUrl', '语音识别 HTTP 地址（可留空）', APP.api.speechUrl],
  ['telemetryUrl', '位置 WebSocket 地址（可留空）', APP.telemetry.url],
];
for (const [key, title, value] of definitions) {
  const item = document.createElement('div');
  item.className = 'form-item';
  const label = document.createElement('label');
  label.htmlFor = 'service-' + key;
  label.textContent = title;
  const input = document.createElement(key === 'mode' ? 'select' : 'input');
  input.id = label.htmlFor;
  if (key === 'mode') {
    for (const [value, title] of [['mock', '模拟控制'], ['real', '连接后端 API']]) {
      input.add(new Option(title, value));
    }
  } else input.type = 'text';
  input.value = value;
  fields[key] = input;
  item.append(label, input);
  grid.append(item);
}
const save = document.createElement('button');
save.type = 'submit';
save.className = 'btn btn-primary';
save.textContent = '保存连接配置';
const test = document.createElement('button');
test.type = 'button';
test.className = 'btn';
test.textContent = '检查控制连接';
const feedback = document.createElement('p');
feedback.setAttribute('role', 'status');
const values = () => Object.fromEntries(Object.entries(fields).map(([key, input]) => [key, input.value]));
form.addEventListener('submit', (event) => {
  event.preventDefault();
  try {
    localStorage.setItem(SERVICE_KEY, JSON.stringify(validateServices(values())));
    feedback.textContent = '已保存。请刷新工作台及其他已打开的页面；当前参数页也请刷新后再编辑设备参数。';
  } catch (error) { feedback.textContent = error.message; }
});
test.addEventListener('click', async () => {
  test.disabled = true;
  feedback.textContent = '正在检查填写的控制地址…';
  try {
    const config = validateServices(values());
    const response = await fetch(config.baseUrl + '/state', { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error('控制服务返回 HTTP ' + response.status);
    const body = await response.json();
    if (!['idle', 'running', 'stopping', 'fault'].includes(body.state)) throw new Error('返回的设备状态格式不匹配');
    feedback.textContent = '控制接口可访问，返回状态 ' + body.state + '。真实控制能力需设备联调确认。';
  } catch (error) {
    feedback.textContent = '检查失败：' + error.message;
  } finally { test.disabled = false; }
});
const actions = document.createElement('div');
actions.className = 'control-group';
actions.append(save, test);
form.append(grid, actions, feedback);
section.append(heading, note, form);
document.querySelector('.page-head').after(section);
