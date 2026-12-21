import {speechGate,STAGES} from './voice-service.js?v=1';
import {parseVoiceCommand,suggestVoiceCommand} from './voice-command.js?v=domain-2';
import {selectVoiceCandidate} from './voice-candidate-policy.js?v=1';
import {validateAudioFile,audioSize} from './voice-file-policy.js?v=1';
import {getState,subscribe} from '../core/store.js';

const $=id=>document.getElementById(id);
const panel=$('voice-panel'),record=$('voice-record'),file=$('voice-file'),audio=$('voice-audio');
const status=$('voice-status'),text=$('voice-text'),manualApply=$('voice-apply-text');
let reviewId=null,lastHandoff=null;
const card=$('voice-command-card'),choices=$('voice-candidates');
const evidence=document.createElement('p');evidence.className='voice-original';evidence.hidden=true;$('voice-original').parentElement.after(evidence);
let audioValid=false;
let audioName='麦克风录音',audioDuration=null,uploaded=false;
let phase='idle',pending=null,blob=null,raw=null,candidates=[],recorder,stream,url,request;
let version=0,started=0,limit,ticker,manualTimer,discard=false,disposed=false;
const colors={红:['#e34948','红色投放区'],绿:['#28a06b','绿色投放区'],蓝:['#2878dc','蓝色投放区'],黄:['#cc9300','灰色投放区']};
function say(message,state=''){status.textContent=message;status.dataset.state=state;}
function cancelRequest(){version++;request?.abort();clearTimeout(manualTimer);}
function clearIntent(){pending=null;card.hidden=true;choices.replaceChildren();choices.hidden=true;manualApply.disabled=true;}
function buttonState(){
 record.disabled=['permission','finishing','recognizing','warming'].includes(phase);
 record.dataset.recording=String(phase==='recording');
 record.innerHTML=phase==='recording'?'<span aria-hidden="true">■</span> 结束并识别':'<span aria-hidden="true">●</span> '+(blob?'重新录音':'点击说话');
 file.disabled=['permission','recording','finishing','checking','recognizing','warming'].includes(phase);
 $('voice-upload-button').disabled=file.disabled;
 $('voice-file-clear').disabled=['permission','recording','finishing'].includes(phase);
 const progress=$('voice-file-state');
 if(blob)progress.textContent=phase==='checking'?'正在检查文件…':phase==='recognizing'?'正在上传并识别…':phase==='error'?'未完成识别，请查看上方提示。':phase==='ready'||phase==='candidates'?'识别已完成，请核对指令。':'可回放或重新识别。';
 text.disabled=['permission','recording','finishing','checking','recognizing','warming'].includes(phase);$('voice-recognize').disabled=!audioValid||!blob||['recognizing','recording','warming'].includes(phase);
 $('voice-step-record').dataset.active=String(['idle','permission','recording','finishing'].includes(phase));
 $('voice-step-recognize').dataset.active=String(['recognizing','candidates','error'].includes(phase));
 $('voice-step-confirm').dataset.active=String(phase==='ready');
 updateAvailability();
}
function updateAvailability(){
 const state=getState();
 const online=state.connection?.status==='online';
 const board=state.realSource?.board;
 const reason=!online?'开发板连接未恢复':pending?.action==='start'&&board?.recovery_required?'先完成现场恢复核对':pending?.action==='start'&&state.device.state!=='idle'?'已有任务运行或待核对':pending?.action==='start'&&board?.motion_enabled!==true?'板端未启用运动':'';
 manualApply.disabled=!pending||phase!=='ready'||!!reason;
 manualApply.textContent='应用修改并核对现场';
 $('voice-execution-hint').textContent=reason||'识别指令确定任务后直接进入现场确认；仅在最终窗口点击启动才会运动。';
}
subscribe(updateAvailability);
function showCommand(command,openTask=true){
 pending=command;phase='ready';choices.hidden=true;card.hidden=false;
 $('voice-command-title').textContent=command.instruction==='分拣'?'全部分拣':command.instruction||command.label;
 const color=command.instruction?.match(/[红绿蓝黄]/)?.[0];
 const single=color&&/^(只夹|先夹)/.test(command.instruction);
 const chip=$('voice-command-chip');chip.textContent=single?`${color}色目标`:'机械臂指令';chip.style.setProperty('--voice-color',single?colors[color][0]:'#416184');
 $('voice-command-rule').textContent=command.label;
 $('voice-command-destination').textContent=single?`目标投放区：${colors[color][1]}`:command.action==='start'?'投放规则沿用机械臂现有配置':command.action==='stop'?'请求停止后续派发；已发动作可能继续，不是机械急停':'不发送机械臂运动指令';
 say(openTask?'指令已识别，正在进入现场确认。':'修改后的指令已解析；点击详情中的“应用修改并核对现场”继续。','success');buttonState();
 if(openTask)handoffCommand(command);
}
function parseCurrent(openTask=true){
 clearIntent();
 const command=parseVoiceCommand(text.value);
 if(command){showCommand(command,openTask);return;}
 const acoustic=text.value.trim()===raw?candidates.filter(c=>typeof c.text==='string'&&Number.isFinite(c.log_score)&&parseVoiceCommand(c.text)):[];
 const suggestion=suggestVoiceCommand(text.value);
 const decision=acoustic.length?selectVoiceCandidate(acoustic,raw):null;
 if(decision&&!decision.candidate){
  phase='error';say('颜色或指令区分不够明确，请重新说一遍；也可展开详情手动修改。','error');buttonState();return;
 }
 const rows=decision?.candidate?[{text:decision.candidate.text,score:decision.candidate.log_score}]:suggestion?[{text:suggestion.instruction}]:[];
 const unique=new Set();
 for(const row of rows){
  const command=parseVoiceCommand(row.text);const label=command.instruction||row.text;
  if(unique.has(label))continue;unique.add(label);
  const button=document.createElement('button');button.type='button';button.className='btn voice-candidate';
  button.textContent=`采用“${label}”`;button.title=Number.isFinite(row.score)?`声学得分 ${row.score}，不是置信度`:'常见同音误识别建议';
  button.onclick=()=>{text.value=row.text;showCommand(command);};choices.append(button);
 }
 if(unique.size){
  phase='candidates';choices.hidden=false;
  say('首选指令如下，请核对是否与你说的一致；不一致请重新录音。');
 }else{phase=text.value.trim()?'error':'idle';say(text.value.trim()?'暂时无法理解这条指令，请重新录音或展开详情修改文字。':'点击麦克风，说一句机械臂指令。',text.value.trim()?'error':'');}
 buttonState();
}
function setAudio(value){
 cancelRequest();clearIntent();audioValid=true;blob=value;raw=null;candidates=[];text.value='';$('voice-original').textContent='尚无识别结果';evidence.hidden=true;
 if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(blob);audio.src=url;audio.hidden=false;
 $('voice-file-card').hidden=false;$('voice-file-name').textContent=audioName;updateAudioMeta();
}
function updateAudioMeta(){
 $('voice-file-meta').textContent=`${uploaded?'上传的语音':'现场录音'} · ${blob?audioSize(blob.size):''} · ${Number.isFinite(audioDuration)?audioDuration.toFixed(2)+' 秒':'时长待解码确认'}`;
}
function getDuration(value){
 return new Promise(resolve=>{
  const probe=new Audio();const source=URL.createObjectURL(value);let done=false;
  const finish=seconds=>{if(done)return;done=true;clearTimeout(timer);probe.removeAttribute('src');probe.load();URL.revokeObjectURL(source);resolve(seconds);};
  const timer=setTimeout(()=>finish(null),2500);
  probe.onloadedmetadata=()=>finish(Number.isFinite(probe.duration)?probe.duration:null);probe.onerror=()=>finish(null);probe.preload='metadata';probe.src=source;
 });
}
async function speechHealth(signal){
 const response=await fetch('/api/board/speech/health',{cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(5000)])});
 const health=await response.json();
 if(!response.ok){const error=Error(health.detail||'语音服务尚未启动');error.status=response.status;throw error;}
 return health;
}
async function waitSpeechReady(token,signal){
 const began=performance.now();
 while(true){
  let health;
  try{health=await speechHealth(signal);}
  catch(error){
   if(signal.aborted||token!==version||disposed)throw new DOMException('cancelled','AbortError');
   if((error.status===503||error instanceof TypeError)&&performance.now()-began<30000){
    health={reliability_api:true,ready:false,runtime_verified:false,stage:'service_starting'};
   }else throw Error(error.status===503?'语音服务未在30秒内恢复；录音尚未提交，请检查板端自动启动服务。':error.message);
  }
  if(token!==version||disposed)throw new DOMException('cancelled','AbortError');
  const gate=speechGate(health);
  if(gate.state==='ready')return;
  if(gate.state!=='warming')throw Error(gate.message);
  const elapsed=Math.floor((performance.now()-began)/1000);
  say(`语音服务正在恢复或预热：${gate.message} · ${elapsed}秒；尚未提交录音。`);
  if(elapsed>=90)throw Error('模型预热超过90秒，录音未提交。请查看语音服务诊断，不要反复重启。');
  await new Promise((resolve,reject)=>{
   const abort=()=>{clearTimeout(timer);reject(new DOMException('cancelled','AbortError'));};
   const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},1500);
   signal.addEventListener('abort',abort,{once:true});
   if(signal.aborted)abort();
  });
 }
}
async function recognize(){
 if(!audioValid||!blob||['recording','recognizing','warming'].includes(phase))return;
 cancelRequest();clearIntent();const token=version;const controller=new AbortController();request=controller;
 let timer,progressTimer,probeBusy=false;const began=performance.now();
 phase='warming';say('正在检查语音模型是否就绪…');buttonState();
 try{
  await waitSpeechReady(token,controller.signal);
  if(token!==version||disposed)return;
  phase='recognizing';say('WeNet 正在识别，请稍候…');buttonState();
  const submitted=performance.now();timer=setTimeout(()=>controller.abort(),50000);
  progressTimer=setInterval(async()=>{
   if(probeBusy||token!==version||phase!=='recognizing')return;probeBusy=true;
   try{
    const health=await speechHealth(controller.signal);
    if(token===version&&phase==='recognizing')say(`正在识别 · ${Math.floor((performance.now()-submitted)/1000)}秒 · ${STAGES[health.stage]||'等待板端返回'}${health.stage_elapsed_seconds?`（阶段已用${health.stage_elapsed_seconds}秒）`:''}`);
   }catch{}finally{probeBusy=false;}
  },2000);
  const response=await fetch('/api/board/speech/transcribe',{method:'POST',headers:{'Content-Type':blob.type||'application/octet-stream'},body:blob,signal:controller.signal});
  const result=await response.json();if(token!==version||disposed)return;
  if(!response.ok)throw Error(result.detail||'语音识别失败');
  if(typeof result.text!=='string')throw Error('识别服务返回格式错误');
  if(Number.isFinite(result.details?.audio_seconds)){audioDuration=result.details.audio_seconds;updateAudioMeta();}
  raw=result.text.trim();text.value=raw;candidates=Array.isArray(result.command_candidates)?result.command_candidates:[];
  $('voice-original').textContent=raw||'未识别到文字';
  evidence.textContent='模型对比记录（非可执行选项，得分不是准确率）：'+candidates.filter(c=>typeof c.text==='string'&&Number.isFinite(c.log_score)).slice(0,3).map(c=>`${c.text}：${c.log_score.toFixed(2)}`).join('；');evidence.hidden=!candidates.length;
  parseCurrent();
 }catch(error){
  clearTimeout(timer);clearInterval(progressTimer);
  if(token!==version||disposed)return;
  phase='error';clearIntent();
  say(error.name==='AbortError'?'等待已结束；网页取消等待不等于板端已停止。请先检查服务状态，不要重复提交。':error.message||'无法连接语音服务','error');buttonState();
  // Read-only health check after failure. Never resubmit the user's audio automatically.
  try{
   const health=await speechHealth(new AbortController().signal);
   if(token===version&&phase==='error'){
    const elapsed=Math.floor((performance.now()-began)/1000);
    if(health.recognition_busy)say(`本次等待超过时限（${elapsed}秒），板端仍在${STAGES[health.stage]||'处理上一条录音'}，请勿重复提交。`,'error');
    else if(error.name==='AbortError'||/timed out|超时/i.test(error.message))say(`本次识别超时；板端当前${health.ready===false?'尚未就绪':'已空闲'}。录音仍保留，可检查服务后手动重新识别。`,'error');
   }
  }catch{}
 }finally{clearTimeout(timer);clearInterval(progressTimer);if(request===controller)request=null;}
}

function stopRecording(){
 if(recorder?.state!=='recording')return;
 clearTimeout(limit);clearInterval(ticker);phase='finishing';say('录音结束，正在准备识别…');recorder.stop();buttonState();
}
record.onclick=async()=>{
 if(phase==='recording'){stopRecording();return;}
 if(phase==='permission'||phase==='finishing'||phase==='checking')return;
 cancelRequest();clearIntent();
 if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){phase='error';say('此浏览器无法录音，请展开详情上传音频。','error');buttonState();return;}
 phase='permission';say('请允许使用电脑麦克风…');buttonState();const token=version;
 try{
  const microphone=await navigator.mediaDevices.getUserMedia({audio:true});
  if(token!==version||disposed){microphone.getTracks().forEach(t=>t.stop());return;}
  stream=microphone;discard=false;recorder=new MediaRecorder(stream);const active=recorder;const chunks=[];
  active.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
  active.onstop=()=>{
   clearTimeout(limit);clearInterval(ticker);microphone.getTracks().forEach(t=>t.stop());
   if(discard||disposed)return;
   if(!chunks.length){phase='error';say('没有录到有效音频，请重试。','error');buttonState();return;}
   uploaded=false;audioName='麦克风录音';audioDuration=(performance.now()-started)/1000;
   setAudio(new Blob(chunks,{type:active.mimeType}));recognize();
  };
  active.start();phase='recording';started=performance.now();
  const elapsed=()=>say(`正在听 · ${((performance.now()-started)/1000).toFixed(1)} 秒 / 14 秒 · 说完点击结束`);
  elapsed();ticker=setInterval(elapsed,200);limit=setTimeout(stopRecording,14000);buttonState();
 }catch(error){stream?.getTracks().forEach(t=>t.stop());phase='error';say('无法使用麦克风，请检查浏览器权限或上传音频。','error');buttonState();}
};
$('voice-upload-button').onclick=()=>{file.value='';file.click();};
file.onchange=async()=>{
 const selected=file.files[0];if(!selected)return;
 cancelRequest();clearIntent();
 const problem=validateAudioFile(selected);
 if(problem){$('voice-file-clear').click();phase='error';say(problem,'error');buttonState();return;}
 uploaded=true;audioName=selected.name;audioDuration=null;setAudio(selected);
 phase='checking';const token=version;say('正在检查音频文件…');buttonState();
 const duration=await getDuration(selected);if(token!==version||disposed)return;
 audioDuration=duration;updateAudioMeta();
 const error=validateAudioFile(selected,duration);
 if(error){audioValid=false;phase='error';say(error,'error');buttonState();return;}
 recognize();
};
$('voice-file-clear').onclick=()=>{
 cancelRequest();clearIntent();audioValid=false;blob=null;raw=null;candidates=[];audioDuration=null;
 if(url)URL.revokeObjectURL(url);url=null;audio.removeAttribute('src');audio.load();audio.hidden=true;
 $('voice-file-card').hidden=true;text.value='';$('voice-original').textContent='尚无识别结果';evidence.hidden=true;file.value='';
 phase='idle';say('已移除语音，可以重新录音或上传文件。');buttonState();
};
audio.onerror=()=>{if(blob)$('voice-file-state').textContent='浏览器无法回放此格式；是否能识别以板端解码结果为准。';};
$('voice-recognize').onclick=recognize;
text.oninput=()=>{clearIntent();clearTimeout(manualTimer);manualTimer=setTimeout(()=>parseCurrent(false),250);};
function handoffCommand(command,force=false){
 if(!command)return;
 const signature=JSON.stringify([version,command.action,command.instruction,text.value]);
 if(!force&&lastHandoff===signature)return;
 reviewId=crypto.randomUUID();
 const detail={...command,review_id:reviewId,recognized_text:raw||text.value.trim(),command_source:raw?(raw===text.value.trim()?'voice':'voice_corrected'):'manual_text'};
 document.dispatchEvent(new CustomEvent('jxb:board-action',{detail}));
 if(command.action!=='start')say('请求已交给真实控制入口，请查看工作台反馈。');
}
document.addEventListener('jxb:task-review-result',event=>{
 const result=event.detail;if(!result||result.review_id!==reviewId)return;
 if(result.accepted){
  lastHandoff=JSON.stringify([version,pending?.action,pending?.instruction,text.value]);
  say(`任务已固定为“${pending?.instruction||pending?.label}”，请在窗口确认现场后启动。`,'success');
 }else say('指令已识别，但暂不能进入启动窗口：'+(result.reason||'请先关闭已有窗口或检查工作台状态'),'error');
});
manualApply.onclick=()=>{if(!manualApply.disabled&&pending)handoffCommand(pending,true);};

$('voice-toggle').onclick=()=>{
 panel.hidden=!panel.hidden;$('voice-toggle').setAttribute('aria-expanded',String(!panel.hidden));
 if(!panel.hidden)record.focus();
 else{cancelRequest();if(recorder?.state==='recording'){discard=true;stopRecording();}clearIntent();phase='idle';buttonState();say('点击麦克风，说一句机械臂指令。');}
};
window.addEventListener('pagehide',()=>{disposed=true;discard=true;cancelRequest();clearTimeout(limit);clearInterval(ticker);if(recorder?.state==='recording')recorder.stop();stream?.getTracks().forEach(t=>t.stop());if(url)URL.revokeObjectURL(url);});
buttonState();
