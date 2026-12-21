export const FIXED_PROFILES=Object.freeze({speed_profile:'fast-v2',handoff_profile:'continuous-v3',layout_policy:'nearest'});
export function profilesSupported(state) {
 return state.profilesAPI===true&&state.supportedProfiles?.speed_profile?.includes('fast-v2')===true
  &&state.supportedProfiles?.handoff_profile?.includes('continuous-v3')===true
  &&state.nearestExecutionAPI===true&&state.supportedProfiles?.layout_policy?.includes('nearest')===true;
}
export function reviewedInstruction(context,preset) {
 const instruction=context?context.instruction:preset;
 if(typeof instruction!=='string'||!instruction.trim()||instruction.length>100)throw Error('任务指令无效，请重新录音或选择指令');
 return instruction.trim();
}
export function taskPayload(id,context,preset) {
 return {request_id:id,instruction:reviewedInstruction(context,preset),scene_confirmed:true,
  ...FIXED_PROFILES,command_source:context?.command_source||'button',recognized_text:context?.recognized_text||null};
}
