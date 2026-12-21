import {paintWorkspace} from './workspace-map.js?v=footprint-1';
import {schematicPoint,makeProjection,simplifyLine} from './trajectory-projection.js?v=160-1';
import {buildTrajectory,sampleSegment,gripPosition,MODEL_BASIS} from './trajectory-model.js?v=2';
import {COLOR_META} from '../core/config.js';

let state;
const activeStatuses=['running','queued','stopping'];
const color=c=>COLOR_META[c]?.hex||'#64748b';
const label=c=>COLOR_META[c]?.label||c;
function controls(canvas) {
  let panel=document.getElementById('trajectory-controls');
  if(panel)return panel;
  panel=document.createElement('div');panel.id='trajectory-controls';panel.className='trajectory-controls';
  panel.innerHTML=`<div class="trajectory-toolbar"><strong>方块搬运轨迹</strong><button type="button" class="btn" id="trajectory-play">回放搬运片段</button><button type="button" class="btn" id="trajectory-reset">回到最新反馈</button><label>回放速度 <select id="trajectory-speed"><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option></select></label></div><p id="trajectory-state" role="status"></p><p id="trajectory-detail"></p><p class="panel-hint">${MODEL_BASIS}。实时显示会滞后于动作：收到结束反馈后最多用350毫秒补绘到最新位置，不预测下一步。方块随动假设已夹稳；空心圆为5号中心，方块为夹持点估算；夹爪偏移由识别XY锚定，Z沿用旧模型，未完成实测标定。原四区采用固定旋转及等比例缩放，不做横向压缩；历史松爪点仅作显示映射参照。</p>`;
  canvas.closest('.combined-map').after(panel);
  panel.querySelector('#trajectory-play').onclick=()=>{
    if(!state?.model.segments.length)return;
    if(state.replay&&state.playing) {state.playing=false;render();return;}
    if(!state.replay||state.cursor>=state.model.total)state.cursor=0;
    state.replay=true;state.playing=true;state.lastTick=performance.now();state.liveSegment=null;render();
  };
  panel.querySelector('#trajectory-reset').onclick=()=>{if(!state)return;state.replay=false;state.playing=false;state.liveSegment=null;render();};
  panel.querySelector('#trajectory-speed').onchange=e=>{if(state)state.speed=Number(e.target.value);};
  return panel;
}
export function drawTrajectory(canvas,task,config,online,referenceTasks=[]) {
  const panel=controls(canvas);
  const key=JSON.stringify([task?.task_id,task?.status,task?.progress?.steps,task?.observations,task?.completed_colors]);
  if(state?.key===key) {state.online=online;if(!online)state.liveSegment=null;render();return;}
  const model=buildTrajectory(task), old=state;
  const same=!!old&&old.task?.task_id===task?.task_id;
  cancelAnimationFrame(old?.raf||0);
  const newest=model.segments.at(-1);
  const isActive=activeStatuses.includes(task?.status);
  // Never replay old history automatically. Only a new feedback segment is animated.
  const fresh=same&&online&&isActive&&newest&&!old.replay&&!old.model.segments.some(s=>s.id===newest.id);
  state={canvas,task,config,model,key,online,raf:0,speed:old?.speed||1,
    replay:same&&old.replay,playing:same&&old.playing,cursor:same?old.cursor:0,lastTick:performance.now(),
    liveSegment:fresh?newest:null,liveAt:performance.now(),
    projections:same?old.projections:new Map()};
  for(const cycle of model.cycles) {
    if(state.projections.has(cycle.cycle))continue;
    let referenceEnd,referencePoints=[];
    if(!cycle.released) {
      for(const t of referenceTasks) {
        const previous=buildTrajectory(t).cycles.find(c=>c.color===cycle.color&&c.released);
        if(previous) {
          referencePoints=previous.points.map(p=>gripPosition(p.q,cycle.localOffset));
          referenceEnd=referencePoints.at(-1);
          break;
        }
      }
    }
    const projection=makeProjection(cycle,config.workspace,canvas.width/2,referenceEnd,referencePoints);
    if(projection)state.projections.set(cycle.cycle,projection);
  }
  if(!isActive&&old?.liveSegment)state.liveSegment=null;
  panel.querySelector('#trajectory-play').disabled=!model.segments.length||isActive;
  panel.querySelector('#trajectory-reset').disabled=!model.segments.length;
  render();
}
function render(now=performance.now()) {
  const s=state;if(!s)return;cancelAnimationFrame(s.raf);
  if(s.playing&&s.replay) {
    s.cursor=Math.min(s.model.total,s.cursor+Math.max(0,now-s.lastTick)/1000*s.speed);
    if(s.cursor>=s.model.total)s.playing=false;
  }
  s.lastTick=now;
  let cursor=s.replay?s.cursor:Infinity;
  if(s.liveSegment) {
    const duration=s.liveSegment.end-s.liveSegment.start;
    const t=Math.min(1,(now-s.liveAt)/Math.min(350,duration*1000));
    cursor=s.liveSegment.start+duration*t;
    if(cursor>=s.liveSegment.end)s.liveSegment=null;
  }
  const interpolating=s.replay||!!s.liveSegment;
  const segment=s.model.segments.find(p=>cursor>=p.start&&cursor<p.end);
  const current=segment?sampleSegment(segment,(cursor-segment.start)/(segment.end-segment.start)):null;
  paint(s,cursor,current);
  const play=document.getElementById('trajectory-play');play.textContent=s.playing?'暂停回放':s.replay&&s.cursor<s.model.total?'继续回放':'回放搬运片段';
  const summary=document.getElementById('trajectory-state'), detail=document.getElementById('trajectory-detail');
  const mode=s.replay?'历史回放（非当前运动）':!s.online?'连接中断，冻结最后反馈':s.liveSegment?'反馈更新 · 平滑跟随':activeStatuses.includes(s.task?.status)?'跟随执行反馈 · 等待下一反馈':'任务已结束 · 保留反馈轨迹';
  summary.textContent=s.task?.kind==='preview'?'识别预览：仅显示拍照识别点，不生成搬运轨迹':`${mode} · ${s.model.cycles.length} 个夹持周期 · ${s.model.segments.length} 个有反馈区间`;
  const end=s.model.cycles.at(-1)?.points.at(-1)?.p;
  const p=current?.p||end;
  const wrist=current?.wrist||s.model.cycles.at(-1)?.points.at(-1)?.wrist;
  const cycle=s.model.cycles.find(c=>c.cycle===current?.cycle)||s.model.cycles.at(-1);
  detail.textContent=[current?`${label(current.color)}块 · ${current.name}`:s.model.segments.at(-1)?.name||s.task?.progress?.step,
    wrist?`5号中心 XYZ ${wrist.map(v=>v.toFixed(1)).join(' / ')} mm`:null,
    p?`夹持点估算 XYZ ${p.map(v=>v.toFixed(1)).join(' / ')} mm`:null,
    cycle?`局部夹爪偏移 ${cycle.localOffset.map(v=>v.toFixed(1)).join(' / ')} mm（识别XY估算，Z沿用旧模型，未实测）`:null,
    s.replay?`搬运片段 ${Math.min(cursor,s.model.total).toFixed(1)} / ${s.model.total.toFixed(1)} s（不含拍照、等待及空爪返回）`:null,
    ...s.model.warnings].filter(Boolean).join(' · ')||'等待带目标选择、关节反馈和耗时的执行记录';
  if((s.playing||s.liveSegment)&&!document.hidden)s.raf=requestAnimationFrame(render);
}
function paint(s,cursor,current) {
  const canvas=s.canvas,ctx=canvas.getContext('2d'),w=canvas.width/2;
  const initial=s.task?.observations?.[0]?.points||[];
  const latest=s.task?.observations?.at(-1)?.points||[];
  const points=s.replay?initial:latest;
  const moved=new Set(s.model.cycles.filter(c=>cursor>=(c.points[0]?.time??Infinity)).map(c=>c.color));
  const completed=s.model.cycles.filter(c=>c.released&&cursor>=c.releaseTime).map(c=>c.color);
  // Restore the original four bins, pad, base, colors and typography unchanged.
  paintWorkspace(canvas,s.config,{...s.task,
    color:current?.color,status:current?'running':s.task?.status,x_mm:null,y_mm:null,
    recognized_points:points.filter(p=>!moved.has(p.color)),
    completed_colors:s.model.cycles.length?completed:s.task?.completed_colors||[]},1,0,0,null);
  const project=(p,c)=>schematicPoint(p,c,s.config.workspace,w,s.projections.get(c.cycle));
  const block=(p,c,text)=>{
    const [x,y]=project(p,c);
    const z=Math.max(0,Math.min(1,(p[2]-c.points[0].p[2])/350));
    ctx.save();ctx.fillStyle='#23374b22';ctx.beginPath();ctx.ellipse(x,y+9,8+z*4,3+z*2,0,0,Math.PI*2);ctx.fill();
    ctx.shadowColor=color(c.color)+'66';ctx.shadowBlur=5+z*6;
    ctx.fillStyle=color(c.color);ctx.beginPath();ctx.roundRect(x-6,y-6,12,12,3);ctx.fill();ctx.shadowBlur=0;
    ctx.strokeStyle='#fff';ctx.lineWidth=1.8;ctx.stroke();ctx.restore();
    ctx.font='10px system-ui';ctx.textAlign='center';ctx.fillStyle='#314b66';ctx.fillText(text,x,y-13);
  };
  for(const seg of s.model.segments) {
    if(seg.start>cursor)break;
    const c=s.model.cycles.find(c=>c.cycle===seg.cycle);
    const a=Math.min(1,(cursor-seg.start)/(seg.end-seg.start));
    const samples=[];
    for(let i=0;i<=24;i++) {
      samples.push(project(sampleSegment(seg,a*i/24).p,c));
    }
    const line=simplifyLine(samples);
    ctx.save();ctx.beginPath();ctx.setLineDash([]);ctx.lineCap='round';ctx.lineJoin='round';
    line.forEach(([x,y],i)=>{
      if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
    });
    ctx.strokeStyle=color(seg.color)+(current?.cycle===c.cycle?'bc':'75');ctx.lineWidth=current?.cycle===c.cycle?2.4:1.8;ctx.stroke();ctx.restore();
  }
  for(const c of s.model.cycles) {
    if(cursor<c.points[0].time)continue;
    if(c.released&&cursor>=c.releaseTime) {
      // Place in the existing named destination; this is a schematic mapping.
      const [x,y]=project(c.points.at(-1).p,c);
      ctx.fillStyle=color(c.color);ctx.beginPath();ctx.roundRect(x-5,y-5,10,10,2);ctx.fill();
      ctx.strokeStyle='#fff';ctx.lineWidth=1.5;ctx.stroke();
    } else {
      const p=current?.cycle===c.cycle?current.p:c.points.filter(p=>p.time<=cursor).at(-1)?.p;
      if(p) {
        const wrist=current?.cycle===c.cycle?current.wrist:c.points.filter(p=>p.time<=cursor).at(-1)?.wrist;
        if(wrist) {
          const [wx,wy]=project(wrist,c),[gx,gy]=project(p,c);
          ctx.save();ctx.setLineDash([3,3]);ctx.beginPath();ctx.moveTo(wx,wy);ctx.lineTo(gx,gy);ctx.strokeStyle='#64748b90';ctx.lineWidth=1;ctx.stroke();ctx.setLineDash([]);
          ctx.beginPath();ctx.arc(wx,wy,4,0,Math.PI*2);ctx.strokeStyle='#627d99';ctx.lineWidth=1.5;ctx.stroke();ctx.font='9px system-ui';ctx.fillStyle='#627d99';ctx.textAlign='center';ctx.fillText('5号中心',wx,wy+14);ctx.restore();
        }
        block(p,c,`${label(c.color)} · 高度${p[2].toFixed(0)}mm`);
      }
    }
  }
}

document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state)render();});
window.addEventListener('pagehide',()=>{cancelAnimationFrame(state?.raf||0);});
