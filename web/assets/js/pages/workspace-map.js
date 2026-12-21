import {DISPLAY_WORKSPACE,DISPLAY_SCALE,workspacePoint,BLOCK_EDGE_PX} from './workspace-display.js?v=footprint-1';
import { COLOR_META, STATUS_META } from '../core/config.js';

// The reference square is not a reachability boundary. Do not discard expanded detections.
export function recognitionMarker(point,workspace,width,height){
 if(!Number.isFinite(point?.x_mm)||!Number.isFinite(point?.y_mm))return null;
 const {x_min,x_max,y_min,y_max}=DISPLAY_WORKSPACE;
 const [rawX,rawY]=workspacePoint(point.x_mm,point.y_mm,width);
 const x=Math.min(width-14,Math.max(14,rawX));
 const y=Math.min(height-18,Math.max(20,rawY));
 return {x,y,clipped:x!==rawX||y!==rawY,
   outside:point.x_mm<x_min||point.x_mm>x_max||point.y_mm<y_min||point.y_mm>y_max};
}
const scenes = new WeakMap();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** Project event coordinates onto the pad inside a schematic of the physical station. */
export function drawWorkspace(canvas, config, target, live) {
  const key = JSON.stringify([config.workspace, target, live]);
  const previous = scenes.get(canvas);
  if (previous?.key === key) return;
  cancelAnimationFrame(previous?.frame ?? 0);
  const scene = { key, frame: 0, target, live };
  scenes.set(canvas, scene);
  const started = performance.now();
  const newTarget = live && target && previous?.target?.task_id !== target.task_id;
  const terminal = live && previous?.target?.task_id === target?.task_id
    && previous?.target?.status !== target?.status
    && ['succeeded', 'failed', 'stopped', 'skipped'].includes(target?.status);
  const oldTarget = newTarget && previous?.live ? previous.target : null;
  const paint = (now) => {
    const elapsed = now - started;
    const animate = live && !reducedMotion.matches;
    const entrance = animate && newTarget ? Math.min(1, elapsed / 450) : 1;
    const pulse = animate && target?.status === 'running'
      ? (Math.sin(elapsed / 650) + 1) / 2 : 0;
    const flash = animate && terminal ? Math.max(0, 1 - elapsed / 900) : 0;
    paintWorkspace(canvas, config, target, entrance, pulse, flash,
      animate && entrance < 1 ? oldTarget : null);
    if (animate && (target?.status === 'running' || entrance < 1 || flash > 0)) {
      scene.frame = requestAnimationFrame(paint);
    }
  };
  paint(started);
}

export function paintWorkspace(canvas, config, target, entrance, pulse, flash, oldTarget) {
  const ctx = canvas.getContext('2d');
  const width = canvas.width / 2;
  const height = canvas.height / 2;
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  const { x_min, x_max, y_min, y_max } = DISPLAY_WORKSPACE;
  const bins = {
    yellow: { x: width / 2 - 188, y: 150, fill: '#53616d' },
    green: { x: width / 2 - 188, y: 235, fill: COLOR_META.green.hex },
    red: { x: width / 2 + 188, y: 150, fill: COLOR_META.red.hex },
    blue: { x: width / 2 + 188, y: 235, fill: COLOR_META.blue.hex },
  };
  const hasTarget = Number.isFinite(target?.x_mm) && Number.isFinite(target?.y_mm);
  const scale=DISPLAY_SCALE;
  const xAt=x=>workspacePoint(x,0,width)[0];
  const yAt=y=>workspacePoint(0,y,width)[1];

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
    const completed = target?.completed_colors?.includes(color);
    ctx.beginPath();
    ctx.roundRect(x - 54, y - 29, 108, 58, 10);
    ctx.fillStyle = fill + (selected ? '45' : '22');
    ctx.fill();
    ctx.strokeStyle = meta.hex + (selected ? 'ff' : '65');
    ctx.lineWidth = selected ? 2 + pulse * 1.6 + flash * 2 : 1;
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#314b66';
    const status = completed ? {label:'控制器记录完成'} : selected ? STATUS_META[target.status] : null;
    ctx.fillText(`${meta.label}色投放区`, x, y + (status ? -4 : 5));
    if (status) {
      ctx.font = '11px system-ui';
      ctx.fillStyle = '#314b66';
      ctx.fillText(`${target.status === 'succeeded' ? '✓ ' : ''}${status.label}`, x, y + 16);
      ctx.font = '14px system-ui';
    }
    ctx.textAlign = 'start';
  }
  if (oldTarget && Number.isFinite(oldTarget.x_mm) && Number.isFinite(oldTarget.y_mm)
    && oldTarget.x_mm >= x_min && oldTarget.x_mm <= x_max
    && oldTarget.y_mm >= y_min && oldTarget.y_mm <= y_max) {
    ctx.globalAlpha = 1 - entrance;
    ctx.beginPath();
    ctx.arc(xAt(oldTarget.x_mm), yAt(oldTarget.y_mm), 7, 0, Math.PI * 2);
    ctx.fillStyle = COLOR_META[oldTarget.color]?.hex || '#627a92';
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  for (const point of target?.recognized_points || []) {
    const marker=recognitionMarker(point,config.workspace,width,height);
    if(!marker)continue;
    const ink=COLOR_META[point.color]?.hex||'#627a92';
    const half=BLOCK_EDGE_PX/2;
    ctx.save();ctx.beginPath();
    ctx.roundRect(marker.x-half,marker.y-half,BLOCK_EDGE_PX,BLOCK_EDGE_PX,2);
    ctx.fillStyle=ink+'26';ctx.fill();
    ctx.strokeStyle=ink;ctx.lineWidth=1.5;ctx.stroke();ctx.restore();
    ctx.beginPath();
    ctx.arc(marker.x, marker.y, 3, 0, Math.PI * 2);
    ctx.fillStyle = ink;
    ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); ctx.lineWidth = 1;
    ctx.font = '10px system-ui'; ctx.fillStyle = '#314b66'; ctx.textAlign = 'center';
    ctx.fillText(`${COLOR_META[point.color]?.label || ''} (${point.x_mm.toFixed(1)}, ${point.y_mm.toFixed(1)})${marker.clipped?' · 超出视图':marker.outside?' · 框外':''}`, marker.x, marker.y - BLOCK_EDGE_PX/2 - 7);
    ctx.textAlign = 'start'; ctx.font = '14px system-ui';
  }
  if (visibleTarget) {
    const color = COLOR_META[target.color]?.hex || '#627a92';
    ctx.globalAlpha = entrance;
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
    ctx.globalAlpha = 1;
  }
}

function drawBase(ctx, x) {
  ctx.save();
  ctx.translate(0, 18); // Display-only base offset; pad, bins and trajectory are unchanged.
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
  ctx.restore();
}

