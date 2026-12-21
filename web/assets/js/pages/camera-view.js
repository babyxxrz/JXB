const panel=document.getElementById('camera-view');
const image=document.getElementById('live-camera-image');
const message=document.getElementById('live-camera-message');
let currentUrl;let busy=false;
async function refresh(){
 if(document.hidden||panel.hidden||busy)return;
 busy=true;
 try{
  const response=await fetch('/api/board/camera/frame',{cache:'no-store'});
  if(!response.ok){
   const data=await response.json();
   message.textContent=data.detail||data.message||'相机暂不可用';
   image.hidden=true;
   return;
  }
  if(!response.headers.get('content-type')?.includes('image/jpeg'))throw Error('视频帧格式不正确');
  const blob=await response.blob();const next=URL.createObjectURL(blob);
  await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src=next;});
  if(currentUrl)URL.revokeObjectURL(currentUrl);currentUrl=next;
  image.hidden=false;message.textContent='机械臂摄像头 · 实时预览（最高约3帧/秒）；画面仅供现场观察';
 }catch(error){image.hidden=true;message.textContent='相机连接失败，请检查板端服务和隧道';}
 finally{busy=false;}
}
setInterval(refresh,350);refresh();
