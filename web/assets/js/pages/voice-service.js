export const STAGES={warming_up:'模型预热',engine_prepare:'准备识别引擎',audio_upload:'接收音频',audio_decode:'解码音频',feature_extraction:'提取语音特征',model_loading:'加载模型',npu_inference:'NPU推理',ctc_decode:'解码文字',command_scoring:'核对指令候选',idle:'等待结果返回',ready:'模型已就绪'};
export function speechGate(h) {
  if(h?.recognition_busy)return {state:'busy',message:'板端仍在处理上一条语音，请等待完成；不要重复提交。'};
  if(h?.service==='error'||h?.warmup_error)return {state:'error',message:'语音服务启动或推理失败：'+(h.warmup_error||h.stage||'请查看板端日志')};
  if(h?.reliability_api&&(!h.ready||!h.runtime_verified))return {state:'warming',message:STAGES[h.stage]||'正在准备语音模型'};
  if(h?.service==='online'&&h?.engine==='wenet_npu'&&h?.sample_verified)return {state:'ready'};
  return {state:'error',message:'语音服务尚未就绪，请先检查板端服务状态。'};
}
