const colors={红:'red',绿:'green',蓝:'blue',黄:'yellow'};
export function parseVoiceCommand(raw){
 const text=raw.trim().replace(/[\s，。！？,.!?]/g,'').replace(/^请(?:帮我)?/,'');
 if(['分拣','全部','全部分拣','开始分拣','启动任务'].includes(text))return {action:'start',instruction:'分拣',label:'全部分拣（按距离选择）'};
 if(['停止','停止任务','停止分拣','停止派发'].includes(text))return {action:'stop',label:'请求停止后续派发，已发动作可能继续，不是机械急停'};
 if(['软件检查','检查软件配置','设备自检','开机自检'].includes(text))return {action:'ready',label:'检查软件配置（不访问硬件）'};
 if(['识别预览','拍照识别','预览识别'].includes(text))return {action:'preview',label:'拍照与识别预览（不运动）'};
 const only=text.match(/^(只夹|夹取|夹|先夹)([红绿蓝黄])(?:色)?(?:块|方块)?$/);
 if(only){const instruction=`${only[1]==='先夹'?'先夹':'只夹'}${only[2]}块`;return {action:'start',instruction,label:instruction+(only[1]==='先夹'?'，其余按原程序策略处理':'，其他颜色不处理')};}
 const order=text.match(/^按([红绿蓝黄]{1,4})(?:顺序)?(?:夹取|分拣)?$/);
 if(order&&new Set(order[1]).size===order[1].length)return {action:'start',instruction:`按${order[1]}顺序分拣`,label:`优先顺序：${[...order[1]].join(' → ')}；其余颜色沿用原程序规则`};
 return null;
}

// Domain suggestions only: never silently change a colour, negation or sequence.
export function suggestVoiceCommand(raw){
 if(parseVoiceCommand(raw))return null;
 const text=raw.trim().replace(/[\s，。！？,.!?]/g,'').replace(/^请(?:帮我)?/,'');
 const match=text.match(/^(指甲|只加|只架|只佳|指夹|纸夹)([红绿蓝黄])(?:色)?(?:方)?(?:块|快)$/);
 if(!match)return null;
 const instruction=`只夹${match[2]}块`;
 return {instruction,reason:`“${match[1]}”可能是“只夹”的同音误识别；颜色保持不变`};
}
