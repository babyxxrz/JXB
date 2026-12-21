const names={high:'抓取区高位',pregrasp:'抓取预备位'};
export function renderTaskReports(task,online){
 const panel=document.getElementById('task-live-reports');if(!panel)return;
 const rows=task?.progress?.steps||[];
 const key=JSON.stringify([task?.task_id,task?.status,task?.phase,task?.error_code,rows,online]);
 if(panel.dataset.key===key)return;
 panel.dataset.key=key;
 const list=document.getElementById('task-report-list');
 const follow=list.scrollHeight-list.scrollTop-list.clientHeight<40;
 const oldScroll=list.scrollTop;
 document.getElementById('task-report-id').textContent=task?.task_id||'尚无任务';
 const active=['running','queued','stopping'].includes(task?.status);
 document.getElementById('task-report-state').textContent=!online?'连接已断开，保留最后记录':active?'执行中 · 自动同步':task?'本任务已结束':'等待任务';
 list.replaceChildren();
 for(const [index,row] of rows.entries()){
  const item=document.createElement('li');item.className='task-report-item';
  const heading=document.createElement('div');
  const name=document.createElement('strong');name.textContent=`${index+1}. ${names[row.name]||row.name}`;name.title=`原始步骤：${row.name}`;
  const state=document.createElement('span');state.className='task-report-badge';
  state.textContent=row.state==='feedback'?'已收到反馈':row.state==='blocked'?'检查拦截':row.state==='observed'?'识别记录':active?'步骤开始':'反馈未确认';
  heading.append(name,state);item.append(heading);
  const detail=document.createElement('small');
  if(Number.isFinite(row.duration_seconds))detail.textContent=`本步耗时 ${row.duration_seconds.toFixed(2)} 秒`;
  if(row.colors)detail.textContent=`本帧识别：${row.colors.length?row.colors.map(c=>({red:'红',green:'绿',blue:'蓝',yellow:'黄'})[c]||c).join('、'):'无候选方块'}`;
  if(row.angles_deg?.every(Number.isFinite))detail.textContent+=(detail.textContent?' · ':'')+`关节反馈 ${row.angles_deg.map(v=>v.toFixed(1)).join(' / ')}°`;
  if(detail.textContent)item.append(detail);list.append(item);
 }
 if(task?.error_code){const error=document.createElement('li');error.className='task-error';error.textContent=task.error_code;list.append(error);}
 if(!rows.length){const empty=document.createElement('li');empty.textContent=active?'等待原程序写入执行记录…':'本任务暂无动作步骤记录';list.append(empty);}
 list.scrollTop=follow?list.scrollHeight:oldScroll;
}
