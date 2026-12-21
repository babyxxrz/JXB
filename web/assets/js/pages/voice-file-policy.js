export const MAX_AUDIO_BYTES=20*1024*1024;
export const MAX_AUDIO_SECONDS=14;
export function validateAudioFile(file,duration=null){
 if(!file||!file.size)return '文件为空，请重新选择音频。';
 if(file.size>MAX_AUDIO_BYTES)return '文件超过20MB，请压缩或缩短后上传。';
 const extension=file.name?.split('.').pop().toLowerCase();
 if(!['wav','mp3','m4a','webm','weba','ogg','flac','aac','opus','amr'].includes(extension))return '暂不支持这个文件格式，请导出为WAV、MP3、M4A或WebM音频；修改扩展名不能转换格式。';
 if(Number.isFinite(duration)&&duration>MAX_AUDIO_SECONDS+.05)return '音频超过14秒，请截取一条完整指令后上传；系统不会自动截断。';
 return null;
}
export function audioSize(bytes){return bytes>=1024**2?`${(bytes/1024**2).toFixed(1)} MB`:`${(bytes/1024).toFixed(1)} KB`;}
