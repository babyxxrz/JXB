import { update } from './store.js';

let started=false,polling=false;
export function initRealData(){
  if(started)return;started=true;
  // Never reuse local simulated events for real-board mode.
  update({events:[],boardTasks:[],captures:[],device:{state:'idle'},connection:{status:'connecting',lastSuccess:null}});
  const banner=document.createElement('p');banner.className='card';banner.setAttribute('role','status');
  document.querySelector('.page-head')?.after(banner);
  let last=0;
  async function poll(){
    if(polling)return;polling=true;
    try{
      const res=await fetch('/api/real/summary',{cache:'no-store',signal:AbortSignal.timeout(4000)});
      if(!res.ok)throw Error('真实任务档案读取失败');
      const data=await res.json();
      if(data.source!=='real_board_archive'||!Array.isArray(data.tasks)||!Array.isArray(data.events))throw Error('真实数据格式不符');
      last=Date.now();
      const online=data.connection.status==='online';
      const current=data.tasks.find(t=>t.task_id===data.connection.board?.active_job);
      const state=current?.status==='stopping'?'stopping':current?'running':data.connection.board?.recovery_required?'awaiting_review':'idle';
      update({events:data.events,boardTasks:data.tasks,captures:data.captures,
        device:{state},connection:{status:online?'online':data.connection.status,lastSuccess:data.connection.last_success_ms},
        realSource:data.connection});
      banner.textContent=online?'真实任务数据 · 后端统一归档 · 抓拍和坐标按任务关联'+(!data.connection.board?.evidence_api?' · 板端尚未提供照片/坐标证据，相关字段暂缺':''):'开发板连接已断开或过期，显示的是后端已保存记录';
    }catch(e){
      update({connection:{status:'disconnected',lastSuccess:null}});
      banner.textContent=e.message+'；保留上次真实记录，不切换模拟数据';
    }finally{polling=false;}
  }
  poll();setInterval(poll,1000);
  setInterval(()=>{if(last&&Date.now()-last>6000){update({connection:{status:'stale',lastSuccess:last}});banner.textContent='真实数据已过期；保留记录不代表当前设备状态';}},1000);
}
