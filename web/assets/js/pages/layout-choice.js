const COLORS={red:'红色',green:'绿色',blue:'蓝色',yellow:'黄色'};
export function createDecisionView(after,refresh){
 const section=document.createElement('section');section.className='card';section.hidden=true;
 section.setAttribute('aria-label','当前任务通道确认');
 section.innerHTML=`<h2>等待通道选择</h2><p data-target></p><p>保持方块不动，观察夹爪两侧、接近及抬升通道。旧夹爪模型提示需现场核对；继续代表人工确认通道，不代表模型已校准。</p><img data-photo hidden alt="本轮通道检查对应照片" style="max-width:100%;width:480px;border-radius:12px"><p data-report></p><label><input data-confirm type="checkbox">已现场观察确认通道有间隙，手已移开</label><div class="control-group" style="margin-top:16px"><button class="btn btn-primary" data-choice="continue" disabled>现场确认通道有间隙，继续夹</button><button class="btn" data-choice="skip">跳过这块</button><button class="btn" data-choice="cancel">结束本批</button></div><p data-status role="status"></p>`;
 after.after(section);
 const find=n=>section.querySelector(`[data-${n}]`),buttons=[...section.querySelectorAll('[data-choice]')];
 let current=null,online=false,busy=false,locked=false,seen=new Set();
 function render(){for(const b of buttons)b.disabled=!online||busy||locked||!current||(b.dataset.choice==='continue'&&!find('confirm').checked);}
 find('confirm').onchange=render;
 async function submit(action){
  if(!current||!online||busy||locked||!['continue','skip','cancel'].includes(action))return;
  if(action==='continue'&&!find('confirm').checked)return;
  const choice={request_id:current.task_id,decision_id:current.decision_id,action};
  busy=true;locked=true;seen.add(choice.decision_id);render();find('status').textContent='正在提交；等待控制器确认，不代表动作完成。';
  try{
   const r=await fetch('/api/board/decision',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(choice),signal:AbortSignal.timeout(8000)});
   const d=await r.json();if(!r.ok||!d.accepted)throw Error(d.detail||d.error||'选择未接受');
   find('status').textContent='已提交，等待控制器选择结果；不会自动重发。';
  }catch(e){find('status').textContent='选择未确认：'+e.message+'。请核对状态；不重复发送，必要时使用停止派发。';}
  finally{busy=false;render();refresh();}
 }
 for(const b of buttons)b.onclick=()=>submit(b.dataset.choice);
 return {
  update(data){
   online=data.service==='online';
   const job=data.jobs.find(j=>j.request_id===data.active_job&&j.mode==='run');
   const p=job?.pending_decision;
   if(!p){current=null;section.hidden=true;find('confirm').checked=false;return;}
   if(p.task_id!==data.active_job||!COLORS[p.color]){this.disconnect();return;}
   if(current?.decision_id!==p.decision_id){find('confirm').checked=false;find('status').textContent='请现场选择；断线和超时不会自动继续。';}
   current=p;locked=p.state!=='waiting'||seen.has(p.decision_id)||job.state!=='running';
   section.hidden=false;find('target').textContent=`本轮目标：${COLORS[p.color]} · 任务 ${p.task_id}`;
   find('report').textContent='模型提示：'+(p.raw_model_report?.blockers||[]).map(b=>`${COLORS[b.color]||b.color}，${b.link}号连杆`).join('；');
   // Photo URL comes from server-bound decision, never a filesystem path or arbitrary URL.
   const url=p.photo_url;
   if(typeof url==='string'&&/^\/api\/board\/decision-photo\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/.test(url)){
    if(find('photo').getAttribute('src')!==url)find('photo').src=url;
    find('photo').hidden=false;
   }else{find('photo').hidden=true;find('photo').removeAttribute('src');}
   if(locked&&!busy)find('status').textContent='已提交或结果未确认，等待控制器事件；不会重复发送。';
   render();
  },
  disconnect(){online=false;render();if(current)find('status').textContent='连接已断开，选择已禁用；重连后核对同一待处理任务。';}
 };
}
