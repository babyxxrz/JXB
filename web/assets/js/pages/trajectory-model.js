// Read-only display model from the archived controller provisional_kinematics.py.
// Never used to command the robot. Reinstallation has not been recalibrated.
export const MODEL_BASIS = '5号腕部中心＋随腕部旋转的夹持偏移 · 反馈重建，非连续实测';
const R = [[.9986967881191355,.038376309417781716,.033644974007909154],[-.038506556411280916,.9992531220130392,.0032316034006216925],[-.03349582830543296,-.0045229440262673955,.9994286229958936]];
const T = [-.34918724983540583,248.56019527943354,24.17175111345093];
const tool = [7.981127614685928,18.9816329859268,78.95777383612345];
const origins = [[[0,0,64],0],[[0,0,43.5],1.5708],[[-82.85,0,0],0],[[-82.85,0,0],0],[[-73.85,-2.15,0],-1.5708]];
const limits = [180,180,180,180,270,180];
export function validAngles(q) { return Array.isArray(q) && q.length===6 && q.every((v,i)=>Number.isFinite(v)&&v>=-2&&v<=limits[i]+2); }
const mul = (a,b)=>a.map(row=>b[0].map((_,j)=>row.reduce((n,v,k)=>n+v*b[k][j],0)));
const vec = (a,b)=>a.map(row=>row.reduce((n,v,k)=>n+v*b[k],0));
export function wristPose(q) {
  if (!validAngles(q)) return null;
  let a=[[1,0,0],[0,1,0],[0,0,1]], t=[0,0,0];
  origins.forEach(([o,p],i)=>{
    const offset=vec(a,o);t=t.map((v,k)=>v+offset[k]);
    const c=Math.cos(p),s=Math.sin(p), angle=(q[i]-[90,90,90,90,135][i])*Math.PI/180;
    const cc=Math.cos(angle),ss=Math.sin(angle);
    a=mul(mul(a,[[c,0,s],[0,1,0],[-s,0,c]]),[[cc,-ss,0],[ss,cc,0],[0,0,1]]);
  });
  const rt=R[0].map((_,j)=>R.map(row=>row[j]));
  return {center:vec(rt,t.map((v,i)=>v-T[i])),rotation:mul(rt,a)};
}
export function gripPosition(q,localOffset=tool) {
  const pose=wristPose(q);
  if(!pose||!Array.isArray(localOffset)||localOffset.length!==3||!localOffset.every(Number.isFinite))return null;
  return vec(pose.rotation,localOffset).map((v,i)=>v+pose.center[i]);
}
export function tip(q) {return gripPosition(q);}
export function estimateGripOffset(q,selected) {
  const pose=wristPose(q),prior=tip(q);
  if(!pose||![selected?.x_mm,selected?.y_mm].every(Number.isFinite))return null;
  // Only XY is observed. Z retains the archived prior, not a new physical measurement.
  const delta=[selected.x_mm,selected.y_mm,prior[2]].map((v,i)=>v-pose.center[i]);
  const transpose=pose.rotation[0].map((_,j)=>pose.rotation.map(row=>row[j]));
  const local=vec(transpose,delta);
  return {local,basis:'vision_xy_with_archived_height_prior',verified:false};
}
const xyz = p=>[p?.x_mm,p?.y_mm].every(Number.isFinite);
const number = row=>Number(String(row.id).split(':').at(-1));
const point = (q,localOffset)=>gripPosition(q,localOffset);

export function buildTrajectory(task) {
  const steps=task?.progress?.steps||[], observations=task?.observations||[];
  let cycle=-1, selected=null, held=null, prev=null, clock=0;
  const segments=[], cycles=[], warnings=[];
  if (task?.kind!=='run') return {segments,cycles,total:0,warnings};
  if ((task.progress?.step_count||0)>steps.length) {
    warnings.push('步骤记录已截断，无法可靠关联夹持周期，暂不重建轨迹');
    return {segments,cycles,total:0,warnings};
  }
  for (const row of steps) {
    if (row.state==='observed') {
      cycle++;selected=observations[cycle]?.selected;
      // New observation invalidates ownership; never bridge a missing release.
      if(held) warnings.push('上周期缺少松爪反馈，停止沿用夹持状态');
      held=null;prev=null;
      continue;
    }
    if(row.state!=='feedback'||!validAngles(row.angles_deg)) {
      if(row.state==='feedback') {prev=null;warnings.push('部分步骤缺少有效关节反馈');}
      continue;
    }
    const q=row.angles_deg, name=row.name||'';
    const close=/合爪|夹紧/.test(name), release=/松爪|开爪/.test(name);
    const duration=row.duration_seconds;
    const knownTime=Number.isFinite(duration)&&duration>0&&duration<300;
    if(close) {
      held=null;
      if(xyz(selected)) {
        const p=tip(q), gap=Math.hypot(p[0]-selected.x_mm,p[1]-selected.y_mm);
        if(gap<=20) {
          const estimate=estimateGripOffset(q,selected);
          held={color:selected.color,cycle,offset:[0,0,0],localOffset:estimate.local,offset_basis:estimate.basis,offset_verified:false,points:[],released:false,origin:selected,gap};
          held.points.push({q:[...q],p:point(q,held.localOffset),wrist:wristPose(q).center,time:clock});cycles.push(held);
        } else warnings.push(`抓取模型与识别点相差${gap.toFixed(1)}mm，未生成该块搬运动画`);
      } else warnings.push('合爪步骤缺少已选中目标，未猜测方块颜色');
    } else if(prev&&held) {
      if(knownTime) {
        const segment={id:row.id,order:number(row),cycle:held.cycle,color:held.color,name,
          from:prev,to:q,localOffset:held.localOffset,start:clock,end:clock+duration,release};
        segments.push(segment);
        clock+=duration;
        held.points.push({q:[...q],p:point(q,held.localOffset),wrist:wristPose(q).center,time:clock});
      } else {
        warnings.push('缺少步骤耗时的区间只显示反馈位置，不补造运动时间');
        held.points.push({q:[...q],p:point(q,held.localOffset),wrist:wristPose(q).center,time:clock});
      }
    }
    if(release&&held) {held.released=true;held.releaseTime=clock;held=null;}
    prev=[...q];
  }
  return {segments,cycles,total:clock,warnings:[...new Set(warnings)],pending:steps.at(-1)?.state==='started'};
}

export function sampleSegment(segment, alpha) {
  const a=Math.max(0,Math.min(1,alpha));
  const q=segment.from.map((v,i)=>v+(segment.to[i]-v)*a);
  return {q,p:point(q,segment.localOffset),wrist:wristPose(q).center,color:segment.color,cycle:segment.cycle,name:segment.name};
}

// A single isotropic scale for pad, trajectory and release positions; no bin warping.
export function boundsFor(model) {
  const points=[[-60,-60],[60,60],[0,-249]];
  for(const s of model.segments) for(let i=0;i<=12;i++) points.push(sampleSegment(s,i/12).p);
  for(const c of model.cycles) for(const p of c.points) points.push(p.p);
  return {minX:Math.min(...points.map(p=>p[0]))-35,maxX:Math.max(...points.map(p=>p[0]))+35,
    minY:Math.min(...points.map(p=>p[1]))-35,maxY:Math.max(...points.map(p=>p[1]))+35};
}
