import { COLOR_META } from '../core/config.js';

const scenes = new WeakMap();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** Project event coordinates onto the pad inside a schematic of the physical station. */
export function drawWorkspace(canvas, config, target, live) {
  const key = JSON.stringify([config.workspace, target, live]);
  const previous = scenes.get(canvas);
  if (previous?.key === key) return;
  cancelAnimationFrame(previous?.frame ?? 0);
  const scene = { key, frame: 0 };
  scenes.set(canvas, scene);
  const started = performance.now();
  const emphasis = live && target?.status === 'queued' && !reducedMotion.matches;
  const paint = (now) => {
    const elapsed = now - started;
    paintWorkspace(canvas, config, target, emphasis ? Math.min(1, elapsed / 550) : 1);
    if (emphasis && elapsed < 550) {
      scene.frame = requestAnimationFrame(paint);
    }
  };
  paint(started);
}

function paintWorkspace(canvas, config, target, entrance) {
  const ctx = canvas.getContext('2d');
  const width = canvas.width / 2;
  const height = canvas.height / 2;
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  const { x_min, x_max, y_min, y_max } = config.workspace;
  const bins = {
    yellow: { x: width / 2 - 188, y: 150, fill: '#53616d' },
    green: { x: width / 2 - 188, y: 235, fill: COLOR_META.green.hex },
    red: { x: width / 2 + 188, y: 150, fill: COLOR_META.red.hex },
    blue: { x: width / 2 + 188, y: 235, fill: COLOR_META.blue.hex },
  };
  const hasTarget = Number.isFinite(target?.x_mm) && Number.isFinite(target?.y_mm);
  const scale = 148 / Math.max(1, x_max - x_min, y_max - y_min);
  const xAt = (x) => width / 2 + (x - (x_min + x_max) / 2) * scale;
  const yAt = (y) => 114 - (y - (y_min + y_max) / 2) * scale;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#f4f7fa';
  ctx.fillRect(0, 0, width, height);
  ctx.beginPath();
  ctx.roundRect(72, 12, width - 144, height - 24, 18);
  ctx.fillStyle = '#e8f2f4';
  ctx.fill();
  ctx.strokeStyle = '#cbdde3';
  ctx.stroke();

  ctx.font = '14px system-ui';
  drawBase(ctx, width / 2);

  const workWidth = (x_max - x_min) * scale;
  const workHeight = (y_max - y_min) * scale;
  const padX = xAt(x_min);
  const padY = yAt(y_max);
  ctx.beginPath();
  ctx.roundRect(padX, padY, workWidth, workHeight, 8);
  ctx.fillStyle = '#ffffffd9';
  ctx.fill();
  ctx.strokeStyle = '#7992aa';
  ctx.stroke();
  if (workWidth >= 42 && workHeight >= 42) {
    ctx.strokeStyle = '#a6bbce';
    ctx.beginPath();
    for (const dx of [-1, 1]) {
      for (const dy of [-1, 1]) {
        const cornerX = dx > 0 ? padX + 9 : padX + workWidth - 9;
        const cornerY = dy > 0 ? padY + 9 : padY + workHeight - 9;
        ctx.moveTo(cornerX, cornerY + dy * 9);
        ctx.lineTo(cornerX, cornerY);
        ctx.lineTo(cornerX + dx * 9, cornerY);
      }
    }
    const midX = padX + workWidth / 2;
    const midY = padY + workHeight / 2;
    ctx.moveTo(midX - 8, midY);
    ctx.lineTo(midX + 8, midY);
    ctx.moveTo(midX, midY - 8);
    ctx.lineTo(midX, midY + 8);
    ctx.stroke();
  }
  ctx.fillStyle = '#385673';
  ctx.textAlign = 'center';
  ctx.fillText(`方块放置区 · ${x_max - x_min} × ${y_max - y_min} mm`, width / 2, padY - 10);
  ctx.textAlign = 'start';

  const x = xAt(target?.x_mm);
  const y = yAt(target?.y_mm);
  const visibleTarget = hasTarget && target.x_mm >= x_min && target.x_mm <= x_max
    && target.y_mm >= y_min && target.y_mm <= y_max;
  for (const [color, { x, y, fill }] of Object.entries(bins)) {
    const meta = COLOR_META[color];
    const selected = color === target?.color;
    ctx.beginPath();
    ctx.roundRect(x - 54, y - 29, 108, 58, 10);
    ctx.fillStyle = fill + (selected ? '45' : '22');
    ctx.fill();
    ctx.strokeStyle = meta.hex + (selected ? 'ff' : '65');
    ctx.lineWidth = selected ? 2 : 1;
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#314b66';
    ctx.fillText(`${meta.label}色投放区`, x, y + (selected && target.status === 'succeeded' ? 16 : 5));
    if (selected && target.status === 'succeeded') {
      ctx.fillStyle = '#176447';
      ctx.fillText('✓', x, y - 5);
    }
    ctx.textAlign = 'start';
  }
  if (visibleTarget) {
    const color = COLOR_META[target.color]?.hex || '#627a92';
    ctx.beginPath();
    ctx.arc(x, y, 12 + Math.sin(Math.PI * entrance) * 8, 0, Math.PI * 2);
    ctx.fillStyle = color + '30';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.lineWidth = 1;
  }
}

function drawBase(ctx, x) {
  ctx.beginPath();
  ctx.roundRect(x - 91, 251, 182, 106, 16);
  ctx.fillStyle = '#d5e0e6';
  ctx.fill();
  ctx.strokeStyle = '#9baebd';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, 287, 23, 0, Math.PI * 2);
  ctx.fillStyle = '#516479';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, 287, 12, 0, Math.PI * 2);
  ctx.fillStyle = '#70859a';
  ctx.fill();
  ctx.fillStyle = '#314b66';
  ctx.textAlign = 'center';
  ctx.fillText('机械臂底座', x, 333);
  ctx.textAlign = 'start';
}

