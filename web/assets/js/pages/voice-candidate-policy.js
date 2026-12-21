import {parseVoiceCommand} from './voice-command.js?v=domain-2';
// Provisional display gate, not calibrated recognition confidence.
export function selectVoiceCandidate(rows,raw,minMargin=6){
 if(!raw||/(不|别|没|勿|停止|取消)/.test(raw))return {candidate:null,reason:'uncertain'};
 const grouped=new Map();
 for(const row of rows||[]){
  if(typeof row.text!=='string'||!Number.isFinite(row.log_score))continue;
  const parsed=parseVoiceCommand(row.text);if(!parsed)continue;
  const key=parsed.instruction||parsed.action;
  if(!grouped.has(key)||row.log_score>grouped.get(key).log_score)grouped.set(key,row);
 }
 const ranked=[...grouped.values()].sort((a,b)=>b.log_score-a.log_score);
 if(ranked.length<2)return {candidate:null,reason:'uncertain'};
 const margin=ranked[0].log_score-ranked[1].log_score;
 const rawColors=[...new Set(raw.match(/[红绿蓝黄]/g)||[])];
 const topColors=[...new Set(ranked[0].text.match(/[红绿蓝黄]/g)||[])];
 if(margin<minMargin||rawColors.some(c=>!topColors.includes(c)))return {candidate:null,reason:'uncertain',margin};
 return {candidate:ranked[0],margin,reason:'separated'};
}
