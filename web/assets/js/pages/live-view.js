export function captureChoice(task, captures, previous, reviewing=false) {
  const current=captures.find(c=>c.task_id===task?.task_id&&c.capture_id===task?.capture_id);
  if(current)return {capture:current,retained:false};
  if(reviewing)return {capture:null,retained:false};
  const capture=previous||captures[0]||null;
  return {capture,retained:!!capture&&capture.task_id!==task?.task_id};
}

export function elapsedText(task, anchor, now, online=true) {
  if(!task||task.kind!=='run')return '—';
  const active=['running','queued','stopping'].includes(task.status);
  if(!active){
    if(Number.isFinite(task.elapsed_ms))return `${(Math.max(0,task.elapsed_ms)/1000).toFixed(1)} s`;
    if(!Number.isFinite(task.started_at_ms)||!Number.isFinite(task.finished_at_ms))return '—';
    return `${Math.max(0,(task.finished_at_ms-task.started_at_ms)/1000).toFixed(1)} s`;
  }
  if(!anchor||anchor.task_id!==task.task_id)return '等待板端计时';
  const elapsed=anchor.elapsed_ms+(online?Math.min(2000,Math.max(0,now-anchor.received_at)):0);
  return `${Math.floor(elapsed/1000)} s${online?' · 运行中':' · 连接中断，计时已冻结'}`;
}
