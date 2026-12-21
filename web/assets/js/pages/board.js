import {emptyResult} from './vision-result.js?v=edge2';
import { controls as baseControls } from './board-policy.js';
import { profilesSupported,taskPayload,reviewedInstruction } from './task-flow.js?v=nearest-1';
function controls(state){const value=baseControls(state);return {...value,start:value.start&&profilesSupported(state)};}


const toolbar=document.querySelector('.workbench-toolbar');
const top={start:document.getElementById('btn-start'),stop:document.getElementById('btn-stop'),check:document.getElementById('btn-check')};
top.start.disabled=top.stop.disabled=top.check.disabled=true;
top.check.textContent='软件检查';
top.stop.textContent='停止派发';
const preview=document.createElement('button');preview.className='btn';preview.textContent='识别预览';preview.disabled=true;preview.id='btn-preview';
top.check.after(preview);
const returnButton=document.createElement('button');returnButton.className='btn';returnButton.textContent='回到拍照位';returnButton.id='btn-return-observation';returnButton.disabled=true;preview.after(returnButton);

const panel=document.createElement('section');panel.className='card board-connection';
panel.innerHTML=`<div class="board-connection-head"><strong data-connection role="status">正在连接开发板…</strong><button class="text-button" data-retry>重新连接</button></div>
<p data-hint class="panel-hint"></p><p data-blocker role="status" class="task-error" hidden></p><p data-feedback role="status" hidden></p>
<details class="board-diagnostics"><summary>连接详情与原始结果</summary><p>软件检查不访问硬件；识别预览读取关节与相机，不发运动指令。停止只请求停止后续派发，已发出的动作可能完成。</p><pre data-result>暂无结果</pre></details>`;
toolbar.after(panel);


const dialog=document.createElement('dialog');dialog.id='real-task-dialog';dialog.className='real-task-dialog';
dialog.setAttribute('aria-labelledby','real-task-title');
dialog.innerHTML=`<form method="dialog"><header class="panel-heading"><h2 id="real-task-title">启动真实分拣</h2><button class="btn" value="cancel" aria-label="关闭启动窗口">关闭</button></header>
<div data-command-selection><label for="real-command">选择指令</label><select id="real-command" data-preset>
<option value="分拣">全部分拣（离底座最近优先）</option><option value="只夹蓝块" selected>只夹蓝块</option><option value="只夹红块">只夹红块</option><option value="只夹绿块">只夹绿块</option><option value="只夹黄块">只夹黄块（投放到灰区）</option>
<option value="先夹蓝块">优先蓝块</option><option value="先夹红块">优先红块</option><option value="先夹绿块">优先绿块</option><option value="先夹黄块">优先黄块</option></select></div>
<div data-locked-command hidden><p class="panel-hint" data-command-source></p><strong data-locked-label></strong><p class="panel-hint">任务由识别结果确定。如需更改，请关闭窗口重新录音，或在语音区明确修改文字。</p></div>
<div class="execution-profile-fields"><p><strong>高速V2 · 连续衔接V3 · 最近优先</strong></p><p class="panel-hint">使用主程序 fast-v2 / continuous-v3 / nearest，不额外加速。保留反馈、关节与高度检查。</p></div>
<p class="panel-hint" data-profile-hint></p><p class="panel-hint">全部分拣每轮重新拍照，按离底座距离选择可规划目标；优先颜色按指令处理。当前不预测其他方块碰撞，请现场保持通道畅通。</p>
<p class="panel-hint">沿用现有程序：30 mm方块，每色最多一块、每批最多四块。提交后先重新识别校验；失败时不自动重发。</p>
<label class="scene-confirm"><input data-confirm type="checkbox">本次已确认投放区为空、通道无遮挡、手已移开，并全程监督</label>
<p data-dialog-error role="status"></p><div class="control-group"><button class="btn" value="cancel">取消</button><button class="btn btn-primary" data-run type="button" disabled>确认并启动机械臂</button></div></form>`;
document.body.append(dialog);
const recoveryButton=document.createElement('button'); recoveryButton.className='btn';recoveryButton.textContent='确认已恢复';recoveryButton.hidden=true;panel.querySelector('.board-connection-head').append(recoveryButton);
const el=n=>panel.querySelector(`[data-${n}]`);
const modal=n=>dialog.querySelector(`[data-${n}]`);
let s={online:false,busy:false,posting:false,motionEnabled:false,recoveryAPI:false,recovery:false,activeTask:null,uncertain:sessionStorage.getItem('jxb.board.pending')};
let polling=false,last=0,lastJob=null,submitMessage='';
let commandContext=null;
s.profilesAPI=false;
function ui(){
 const enabled=controls(s);
 returnButton.disabled=!s.online||s.busy||s.posting||!s.motionEnabled||!s.returnUnifiedAPI||!!s.uncertain;
 returnButton.title=s.returnCalibratedAPI?'空爪回位后恢复标定开爪106°；到位检查通过后自动结束待核对状态':'需要更新板端回位接口';
 modal('profile-hint').textContent=profilesSupported(s)?'本次固定请求：高速V2＋连续衔接V3＋最近优先；实际生效档位以任务日志为准。':'板端尚未确认支持高速V2＋连续衔接V3＋最近优先，暂不能启动；不会自动改用其他档位。';
 recoveryButton.hidden=true;recoveryButton.disabled=!s.online||s.busy||s.posting||!s.recoveryAPI;recoveryButton.title=s.recoveryAPI?'现场确认后只读检查，不发运动指令':'需要更新板端接入服务以支持恢复确认';
 top.start.disabled=false;top.start.setAttribute('aria-disabled',String(!enabled.start));top.stop.disabled=!enabled.stop;top.check.disabled=!enabled.check;preview.disabled=!enabled.preview;
 modal('run').disabled=!enabled.start || !modal('confirm').checked;
 const reason=s.uncertain?'上次提交结果未确认，请核对任务记录，禁止重复启动':!s.online?'开发板连接未恢复':s.busy?(s.activeMode==='return_observation'?'正在回到拍照位并检查反馈，请等待本次结果':'任务进行中'):s.recovery?'先前任务未正常结束，请确认空爪后点击“回到拍照位”；到位检查通过后即可启动新任务':!s.motionEnabled?'当前为只读模式，未启用机械臂运动':!profilesSupported(s)?'板端尚未确认支持高速V2＋连续衔接V3＋最近优先':'每次启动前需确认现场；不会自动重试抓取';
 top.start.textContent=enabled.start?'启动任务':'查看启动条件';
 const blocker=el('blocker');
 blocker.hidden=!s.recovery||(s.busy&&s.activeMode==='return_observation');
 const failure=s.blockingJob;
 const rejection=(failure?.result?.output||'').split('\n').filter(line=>line.startsWith('跳过未通过轨迹检查的候选：')).slice(-4).map(line=>line.slice(0,250)).join('；');
 const detail=(failure?.error||failure?.result?.error||'上次任务结果尚未确认')+(rejection?'；'+rejection:'');
 blocker.textContent=s.recovery?`当前不能启动：${detail}。请确认空爪并回到拍照位，检查通过后即可启动。软件检查和识别预览通过不会代替回位核对。`:'';
 top.start.title=reason;top.stop.title='仅请求停止后续派发，不是机械急停';top.check.title='校验软件和四区配置，不是硬件运动自检';
 el('hint').textContent=reason;
 if(dialog.open && !enabled.start)modal('dialog-error').textContent=reason;
}
function feedback(job){
 if(!job)return;
 lastJob=job;el('result').textContent=JSON.stringify(job,null,2);
 const finish=job.result?.finish_reason;
 const empty=job.mode==='run' && job.state==='succeeded' && emptyResult(job.result);
 const endings={operator_cancelled:'用户结束本批',operator_declined_requested_colour:'用户拒绝指定目标，本批结束',operator_skipped_remaining:'剩余目标已跳过'};
 const states={running:'执行中',stopping:'等待停止后续派发',succeeded:'流程完成（依据控制器）',failed:'失败',unknown:'结果未知，需现场核对',interrupted:'已中断，需现场核对'};
 const message=job.mode==='return_observation'?`回到拍照位：${job.state==='succeeded'?(job.result?.status==='observation_pose_and_calibrated_gripper_reached_image_unverified'?'拍照位及标定开爪反馈到位（未验证相机标定）；已完成回位核对':'反馈到位（历史回位记录，未验证标定开爪）；已完成回位核对'):job.state==='running'?'回位中，保持通道无遮挡':job.error||job.state}`:job.mode==='recovery'?`恢复确认：${job.state==='succeeded'?'检查通过，已解除启动锁':job.state==='running'?'正在只读检查':job.error||'未通过，锁保持'}`:job.mode==='run'?`最近真实任务：${empty||endings[finish]||states[job.state]||job.state}${job.error?' · '+job.error:''}`:job.state==='running'?'正在检查…':job.state==='failed'?`检查未通过：${job.error||'请查看原始结果'}`:job.mode==='ready'?'软件配置检查通过（未访问硬件）':'识别预览完成，照片与坐标请查看工作区';
 el('feedback').hidden=false;el('feedback').textContent=submitMessage||message;
 el('feedback').className=['failed','unknown','interrupted'].includes(job.state)?'task-error':'';
}
async function poll(){
 if(polling)return;polling=true;
 try{
  const res=await fetch('/api/board/status',{cache:'no-store',signal:AbortSignal.timeout(7000)});
  const data=await res.json();if(!res.ok)throw Error(data.detail||'连接失败');
  if(data.service!=='online'||!Array.isArray(data.jobs))throw Error('板端状态格式无效');
  last=Date.now();s.returnAPI=data.return_observation_api===true;s.returnCalibratedAPI=data.return_observation_calibrated_api===true;s.returnUnifiedAPI=data.return_observation_unified_api===true;s.nearestExecutionAPI=data.nearest_execution_api===true;s.profilesAPI=data.profiles_api===true;s.supportedProfiles=data.supported_profiles;s.online=true;s.busy=!!data.active_job;s.motionEnabled=data.motion_enabled===true&&data.task_api===true;s.recovery=data.recovery_required===true;s.recoveryAPI=data.recovery_api===true;
  s.blockingJob=data.jobs.filter(j=>!['ready','preview'].includes(j.mode)
    &&['failed','unknown','interrupted'].includes(j.state)&&!j.recovery_ack&&j.requires_recovery!==false)
    .sort((a,b)=>(b.created_at||0)-(a.created_at||0))[0]||null;
  s.activeMode=data.jobs.find(j=>j.request_id===data.active_job)?.mode||null;
  s.activeTask=data.jobs.find(j=>j.request_id===data.active_job&&['run','return_observation'].includes(j.mode))?.request_id||null;
  if(s.uncertain&&data.jobs.some(j=>j.request_id===s.uncertain)){s.uncertain=null;sessionStorage.removeItem('jxb.board.pending');submitMessage='';}
  el('connection').textContent=`开发板接入在线 · ${s.busy?'有运行任务':s.motionEnabled?'已启用运动':'只读模式'}`;
  feedback(data.jobs.find(j=>j.request_id===data.active_job)||data.jobs.at(-1));

 }catch(e){s.online=false;el('connection').textContent='开发板连接断开 · 历史记录仍可查看';el('hint').textContent=e.message;}
 finally{polling=false;ui();}
}
function message(text){submitMessage=text;el('feedback').hidden=false;el('feedback').textContent=text;}
async function check(mode){
 if(!controls(s)[mode==='ready'?'check':'preview'])return;
 s.posting=true;ui();message('正在提交检查…');
 try{
  const r=await fetch('/api/board/jobs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode,request_id:crypto.randomUUID()}),signal:AbortSignal.timeout(8000)});
  const data=await r.json();if(!r.ok||!data.accepted)throw Error(data.detail||data.error||'检查未接受');
  submitMessage='';feedback(data.job);
 }catch(e){message('提交结果未确认：'+e.message+'；请刷新状态，不要连续重试');}
 finally{s.posting=false;await poll();}
}
function openStart(command=null){
 if(!controls(s).start)return false;
 if(dialog.open){message('已有启动窗口，请先关闭后再提交新指令');return false;}
 commandContext=command?Object.freeze({...command}):null;
 modal('command-selection').hidden=!!commandContext;
 modal('preset').disabled=!!commandContext;
 modal('locked-command').hidden=!commandContext;
 if(commandContext){
  modal('locked-label').textContent=reviewedInstruction(commandContext,'');
  modal('command-source').textContent=commandContext.command_source==='manual_text'?'手动文字指令（已固定）':'语音指令（已固定）';
 }
 modal('confirm').checked=false;
 modal('dialog-error').textContent=commandContext?`将执行：${commandContext.label||commandContext.instruction}`:'';
 ui();dialog.showModal();return true;
}

async function run(){
 if(!dialog.open||!controls(s).start||!modal('confirm').checked)return;
 s.posting=true;ui();s.uncertain=crypto.randomUUID();sessionStorage.setItem('jxb.board.pending',s.uncertain);
 try{
  const r=await fetch('/api/board/tasks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(taskPayload(s.uncertain,commandContext,modal('preset').value)),signal:AbortSignal.timeout(8000)});
  const data=await r.json();
  if(!r.ok||!data.accepted){
   if([400,403,404,409,422].includes(r.status)){s.uncertain=null;sessionStorage.removeItem('jxb.board.pending');}
   throw Error(data.detail||data.error||'任务未接受');
  }
  s.uncertain=null;sessionStorage.removeItem('jxb.board.pending');submitMessage='';dialog.close();feedback(data.job);
 }catch(e){modal('dialog-error').textContent='未确认启动：'+e.message;message('提交结果未确认，请核对状态，不要重复启动');}
 finally{s.posting=false;modal('confirm').checked=false;await poll();}
}
async function stop(){
 if(!controls(s).stop)return;
 const key=s.activeTask;s.posting=true;ui();
 try{
  const r=await fetch('/api/board/stop',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({request_id:key}),signal:AbortSignal.timeout(8000)});
  const data=await r.json();if(!r.ok||!data.accepted)throw Error(data.detail||data.error||'未接受');
  message('已请求停止后续派发；已发动作可能继续，不是机械急停');
 }catch(e){message('停止请求未确认：'+e.message+'；请由现场人员处理');}
 finally{s.posting=false;await poll();}
}
document.addEventListener('jxb:board-action',e=>{
 const command=typeof e.detail==='object'?e.detail:{action:e.detail};
 if(command.action==='start'){
  let accepted=false;
  if(!controls(s).start){
   message('当前不能启动：'+top.start.title+(s.blockingJob?.error?'；原因：'+s.blockingJob.error:''));
   el('hint').scrollIntoView?.({block:'nearest'});
  }
  else accepted=openStart(command.instruction?command:null);
  if(command.review_id)document.dispatchEvent(new CustomEvent('jxb:task-review-result',{detail:{review_id:command.review_id,accepted,reason:accepted?'':top.start.title}}));
 }else if(command.action==='stop'){
  if(typeof e.detail==='object'&&!window.confirm('请求停止后续派发；已发动作可能继续，不是机械急停。是否继续？'))return;
  stop();
 }else if(command.action==='ready')check('ready');else if(command.action==='preview')check('preview');
});
recoveryButton.onclick=recover;
preview.onclick=()=>check('preview');el('retry').onclick=poll;
modal('confirm').onchange=ui;modal('run').onclick=run;
dialog.addEventListener('close',()=>{commandContext=null;modal('confirm').checked=false;modal('dialog-error').textContent='';});
ui();poll();setInterval(poll,2000);
setInterval(()=>{if(last&&Date.now()-last>10000){s.online=false;el('connection').textContent='开发板数据已过期 · 保留结果不是实时状态';ui();}},1000);

async function recover(){
 if(recoveryButton.disabled)return;
 if(!window.confirm('请确认：夹爪为空、机械臂已回到拍摄位、现场通道已清理。继续后只做识别预览，检查通过才解除锁；原中断记录不会改为成功。'))return;
 s.posting=true;ui();message('正在提交恢复检查…');
 try{
  const r=await fetch('/api/board/recovery',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({request_id:crypto.randomUUID(),operator_confirmed:true}),signal:AbortSignal.timeout(8000)});
  const d=await r.json();if(!r.ok||!d.accepted)throw Error(d.detail||d.error||'请求未接受');
  submitMessage='';feedback(d.job);
 }catch(e){message('恢复确认未完成：'+e.message+'；请核对任务状态，未确认前不要启动');}
 finally{s.posting=false;await poll();}
}


returnButton.onclick=async()=>{
 if(returnButton.disabled)return;
 if(!window.confirm('回到拍照位会先移动1～5号轴，到位后将6号夹爪缓慢恢复至标定开爪106°。请确认夹爪为空、通道及夹爪张开空间无遮挡、手已移开，并全程监督。到位并开爪反馈通过后，无需另点恢复按钮。是否回位？'))return;
 s.posting=true;ui();s.uncertain=crypto.randomUUID();sessionStorage.setItem('jxb.board.pending',s.uncertain);
 try{
  const response=await fetch('/api/board/return-observation',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({request_id:s.uncertain,scene_confirmed:true,empty_gripper_confirmed:true}),signal:AbortSignal.timeout(8000)});
  const data=await response.json();
  if(!response.ok||!data.accepted){
   if([400,403,404,409,422].includes(response.status)){s.uncertain=null;sessionStorage.removeItem('jxb.board.pending');}
   throw Error(data.detail||data.error||'回位请求未接受');
  }
  s.uncertain=null;sessionStorage.removeItem('jxb.board.pending');submitMessage='';feedback(data.job);
 }catch(e){message('回位提交未确认：'+e.message+'；请核对状态，不重复点击。');}
 finally{s.posting=false;await poll();}
};
