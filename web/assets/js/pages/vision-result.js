export function emptyResult(result) {
  if (!Array.isArray(result?.completed_colors) || result.completed_colors.length ||
      result.skipped_colors?.length) return '';
  if (result.finish_reason === 'no_candidates') return '未识别到有效方块，本次未执行抓取';
  if (result.finish_reason === 'requested_colour_absent') return '未识别到指定颜色，本次未执行抓取';
  return '';
}

// Screen-space hint only. Never generate robot coordinates or task inputs.
export function edgeHint(data,w,h) {
  if (w!==640 || h!==480 || data.length!==w*h*4) return '';
  const mask=new Uint8Array(w*h), queue=new Int32Array(w*h);
  for(let i=0;i<mask.length;i++){
    const r=data[4*i],g=data[4*i+1],b=data[4*i+2];
    if(g>=32 && g>=Math.max(r,b)*1.24 && g-Math.max(r,b)>=13) mask[i]=1;
    else if(r>=65 && r>g*1.6 && r>b*1.6) mask[i]=2;
    else if(b>=55 && b>r*1.6 && b>g*1.3) mask[i]=3;
    else if(r>=100 && g>=75 && Math.min(r,g)>b*1.8 && r>=g && r<g*1.6) mask[i]=4;
  }
  for(let i=0;i<mask.length;i++){
    if(!mask[i]) continue;
    const color=mask[i];
    let left=w,right=0,top=h,bottom=0,n=1;
    queue[0]=i; mask[i]=0;
    function add(j){if(mask[j]===color){mask[j]=0;queue[n++]=j;}}
    for(let k=0;k<n;k++){
      const j=queue[k],x=j%w,y=Math.floor(j/w);
      left=Math.min(left,x);right=Math.max(right,x);
      top=Math.min(top,y);bottom=Math.max(bottom,y);
      if(x) add(j-1);
      if(x<w-1) add(j+1);
      add(j-w);add(j+w);
    }
    const dx=right-left+1,dy=bottom-top+1;
    const sides=[left<5,right>=w-5,top<5,bottom>=h-5];
    if(sides.some(Boolean) && dx>=35 && dx<=170 && dy>=30 && dy<=155 &&
       n>=1500 && n>=dx*dy*.55 && dx/dy>.5 && dx/dy<2.5)
      return '画面'+['左','右','上','下'][sides.indexOf(true)]+'边缘疑似有'+['','绿','红','蓝','黄'][color]+'块，顶面可能不完整。请在机械臂停止后将方块向中心移动，再做识别预览。';
  }
  return '';
}
export function inspectPhoto(frame,panel){
  const img=frame.querySelector('img');
  if(!img)return;
  function inspect(){
    if(!panel.contains(frame) || img.naturalWidth!==640 || img.naturalHeight!==480)return;
    const canvas=document.createElement('canvas');
    canvas.width=640;canvas.height=480;
    try{
      const ctx=canvas.getContext('2d');
      ctx.drawImage(img,0,0);
      const hint=edgeHint(ctx.getImageData(0,0,640,480).data,640,480);
      if(!hint)return;
      const p=document.createElement('p');
      p.textContent=hint;p.setAttribute('role','status');p.style.color='#975500';panel.append(p);
    }catch(error){console.warn('抓拍边缘分析不可用',error);}
  }
  if(img.complete)inspect();else img.addEventListener('load',inspect,{once:true});
}
