import { APP } from '../core/config.js';
import { renderSidebar } from '../core/ui.js?v=nav-stats-3';
import { captureFrame, captureInfo, captureTime, loadCaptures } from '../core/captures.js';

const gallery = document.getElementById('capture-gallery');
const status = document.getElementById('capture-status');
const detail = document.getElementById('capture-detail');
const title = document.getElementById('capture-title');
const preview = document.getElementById('capture-preview');
const info = document.getElementById('capture-info');
const annotations = document.getElementById('capture-annotations');
const taskId = new URLSearchParams(location.search).get('task');
let openedCapture;
annotations.addEventListener('change', () => {
  if (openedCapture) preview.replaceChildren(captureFrame(openedCapture, annotations.checked));
});
renderSidebar('captures');

try {
  const allCaptures = await loadCaptures();
  const captures = taskId ? allCaptures.filter((capture) => capture.task_id === taskId) : allCaptures;
  if (taskId) {
    document.querySelector('h1').textContent = `抓拍记录 · ${taskId}`;
    document.getElementById('capture-filter').hidden = false;
  }
  status.hidden = captures.length > 0;
  status.textContent = APP.api.mode === 'real' && !APP.api.capturesUrl
    ? '抓拍服务未接入。' : '暂无抓拍记录。';
  for (const capture of captures) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'capture-card';
    const time = document.createElement('strong');
    time.textContent = captureTime(capture.captured_at_ms);
    const meta = document.createElement('span');
    meta.className = 'capture-meta';
    meta.textContent = captureInfo(capture);
    card.append(captureFrame(capture), time, meta);
    card.addEventListener('click', () => {
      openedCapture = capture;
      annotations.checked = true;
      title.textContent = time.textContent;
      info.textContent = meta.textContent;
      preview.replaceChildren(captureFrame(capture));
      detail.showModal();
    });
    gallery.append(card);
  }
} catch (error) {
  status.textContent = error.message;
}
