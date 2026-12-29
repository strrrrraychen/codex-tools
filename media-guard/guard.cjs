'use strict';
// No network, prompt logging, processes, configuration or transcript writes.
// Read only bounded, complete records of the calling local interactive session.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const MiB=1024*1024,budget=64*MiB/48000;
function mp3(b){
 let i=0,s=0,frames=0,bad=0;
 if(b.toString('ascii',0,3)==='ID3'&&b.length>=10)i=10+(b[6]<<21)+(b[7]<<14)+(b[8]<<7)+b[9]+((b[5]&16)?10:0);
 while(i+4<=b.length&&bad<4096){
 const h=b.readUInt32BE(i),v=h>>>19&3,layer=h>>>17&3,ix=h>>>12&15,sr=h>>>10&3;
 if(h>>>21!==2047||v===1||layer!==1||!ix||ix===15||sr===3){i++;bad++;continue}
 const rate=[44100,48000,32000][sr]/(v===3?1:v===2?2:4);
 const br=(v===3?[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320]:[0,8,16,24,32,40,48,56,64,80,96,112,128,144,160])[ix];
 const len=Math.floor((v===3?144000:72000)*br/rate)+(h>>>9&1);
 if(i+len>b.length)break;
 const tag=frames===0&&/Xing|Info/.test(b.toString('latin1',i+4,i+Math.min(len,46)));
 if(!tag)s+=(v===3?1152:576)/rate;
 i+=len;frames++;
 }
 return frames>1&&s>0?s:null;
}
function seconds(uri){
 if(typeof uri!=='string'||uri.length>68*MiB)return null;
 const m=/^data:audio\/(wav|x-wav|mpeg|mp3|pcm|mp4);base64,/i.exec(uri);if(!m)return null;
 const b=Buffer.from(uri.slice(m[0].length),'base64'),type=m[1].toLowerCase();
 if(type==='mpeg'||type==='mp3')return mp3(b);
 if(type==='pcm')return b.length/48000;
 if(type==='mp4'){
 const pos=b.indexOf('mvhd');if(pos<4||pos+36>b.length)return null;
 const v=b[pos+4],i=pos+(v===1?24:16),rate=b.readUInt32BE(i);
 const t=v===1?Number(b.readBigUInt64BE(i+4)):b.readUInt32BE(i+4);
 return rate&&t>0&&t/rate<=1202?t/rate:null;
 }
 if(b.length<44||b.toString('ascii',0,4)!=='RIFF'||b.toString('ascii',8,12)!=='WAVE')return null;
 let r=0;
 for(let i=12;i+8<=b.length;){
 const tag=b.toString('ascii',i,i+4),n=b.readUInt32LE(i+4);
 if(tag==='fmt '&&n>=16&&i+24<=b.length)r=b.readUInt32LE(i+16);
 if(tag==='data'&&r)return Math.min(n,b.length-i-8)/r;
 i+=8+n+(n&1);
 }return null;
}
function *reverse(file,r){
 const fd=fs.openSync(file,'r');
 try{
 let end=fs.fstatSync(fd).size,stop=Math.max(0,end-160*MiB),parts=[],ended=false;
 while(end>stop){
 const n=Math.min(end-stop,2*MiB),block=Buffer.allocUnsafe(n);end-=n;
 if(fs.readSync(fd,block,0,n,end)!==n){r.partial=true;return}
 let right=n;
 while(right>0){
 const cut=block.lastIndexOf(10,right-1);
 if(cut<0){parts.push(block.subarray(0,right));break}
 const part=block.subarray(cut+1,right);
 if(ended)yield parts.length?Buffer.concat([part,...parts.reverse()]):part;
 else if(part.length||parts.length)r.partial=true;
 ended=true;parts=[];right=cut;
 }}
 if(stop)r.partial=true;
 else if(parts.length&&ended)yield Buffer.concat(parts.reverse());
 }finally{fs.closeSync(fd)}
}
function inspect(file){
 const r={seconds:0,audio:0,unknown:0,images:0,partial:false,measured:0,retained:false,repeat:false,loop:false};
 let cp=0,previous=null,between=0,minInput=Infinity,after=Infinity;
 for(const line of reverse(file,r)){
 const h=line.subarray(0,180).toString(),kind=/^\{"timestamp":"[^"]+",(?:\s*"ordinal":\d+,)?"type":"(\w+)"/.exec(h)?.[1];
 if(kind==='token_usage_record'){
 const input=JSON.parse(line).payload?.usage?.input_tokens;
 if(input>0&&!r.measured)r.measured=input;
 if(input>0){
 if(cp===0)after=Math.min(after,input);
 if(cp===1){between++;minInput=Math.min(minInput,input)}
 if(cp===2){r.loop=Number.isFinite(after)&&input>=100000&&minInput>=input*.95&&after>=input*.95;break}
 }
 continue;
 }
 if(kind==='thread_rolled_back'){r.partial=true;break}
 if(kind==='event_msg'&&h.includes('thread_rolled_back')){r.partial=true;break}
 const checkpoint=kind==='compacted';
 if(!checkpoint&&(kind!=='response_item'||cp||(!line.includes('"input_audio"')&&!line.includes('"input_image"'))))continue;
 if(cp>=2)break;
 const entry=JSON.parse(line),p=entry.payload;
 let imgs=0,audios=0;const hash=crypto.createHash('sha256'),clips=new Set();
 for(const row of checkpoint?p.replacement_history||[]:[p]){
 for(const list of [row.content,row.output]){
 if(!Array.isArray(list))continue;
 for(const item of list){
 if(item?.type==='input_audio'){
 audios++;if(checkpoint&&item.audio_url)clips.add(crypto.createHash('sha256').update(item.audio_url).digest('hex'));
 if(!cp){r.audio++;const t=seconds(item.audio_url);if(t==null)r.unknown++;else r.seconds+=t}
 }else if(item?.type==='input_image'){
 imgs++;if(!cp)r.images++;if(checkpoint)hash.update(item.image_url||'').update('\0');
 }
 }}}
 if(!checkpoint)continue;
 const mark={imgs,clips,hash:hash.digest('hex'),remote:!!p.compaction_response_id,time:Date.parse(entry.timestamp)};
 cp++;
 if(cp===1){
 r.retained=!mark.remote&&audios>0;
 if(!r.retained&&imgs<8)break;
 previous=mark;
 }else{
 r.repeat=r.retained&&!mark.remote&&audios>0&&[...clips].some(k=>previous.clips.has(k));
 // Only stop a confirmed image loop with unchanged content and high measured input.
 if(imgs>=8&&imgs===previous.imgs&&previous.hash===mark.hash&&between>=1&&between<=3&&
 previous.time>=mark.time&&previous.time-mark.time<=300000&&minInput>=100000)continue;
 break;
 }
 }
 r.seconds=Math.round(r.seconds*10)/10;
 r.danger=r.loop||r.seconds>=budget||r.retained&&(r.seconds>=22*60||(r.unknown>0&&r.repeat&&r.measured>=100000));
 return r;
}
function decide(e,r){
 const submit=e.hook_event_name==='UserPromptSubmit';
 if(!submit&&(!['PreCompact','PostCompact'].includes(e.hook_event_name)||e.trigger!=='auto'))return {};
 const reason='已暂停重复提交。'+(r.loop?'连续两次压缩仍带相同图片，输入未明显下降。':'本对话已接近音频容量上限或反复保留旧录音。')+'请在同项目新建空白对话，按成品位置和已审秒点接续，别从本对话分叉。原对话和文件保留。';
 if(r.danger)return submit?{decision:'block',reason}:{continue:false,stopReason:reason,systemMessage:reason};
 if(submit&&(r.seconds>=900||r.retained||r.unknown>=10)){
 return {hookSpecificOutput:{hookEventName:'UserPromptSubmit',additionalContext:'本对话已累计较多音频。先保存文件位置、已审秒点与待办，避免反复加载旧音频，到安全停点换空白会话续做。未完整看听的版本仍待审。'}};
 }
 return {};
}
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function valid(e,base){
 if(!e||!uuid.test(e.session_id)||!path.isAbsolute(e.transcript_path)||!path.isAbsolute(e.cwd)||
 e.agent_id||e.agent_type||e.parent_thread_id||e.automation_id||e.source==='automation'||
 process.env.CODEX_AUTOMATION_ID||process.env.CODEX_SUBAGENT_ID||
 /(?:^|[\\/])(?:\.openclaw|automations)(?:[\\/]|$)/i.test(e.cwd))return false;
 const f=e.transcript_path,rel=path.relative(base,f);
 if(!rel||rel.startsWith('..')||path.isAbsolute(rel)||!path.basename(f).endsWith('-'+e.session_id+'.jsonl')||
 path.relative(base,fs.realpathSync(base))||path.relative(f,fs.realpathSync(f))||!fs.lstatSync(f).isFile()||fs.statSync(f).nlink!==1)return false;
 const fd=fs.openSync(f,'r'),b=Buffer.alloc(384*1024);let n;
 try{n=fs.readSync(fd,b,0,b.length,0)}finally{fs.closeSync(fd)}
 const end=b.subarray(0,n).indexOf(10);if(end<0)return false;
 const first=JSON.parse(b.subarray(0,end)),a=first.payload;
 return first.type==='session_meta'&&a.id===e.session_id&&['cli','vscode'].includes(a.source)&&
 (!a.thread_source||a.thread_source==='user')&&!a.parent_thread_id&&!a.agent_id&&!a.automation_id&&
 !/openclaw/i.test(a.originator||'')&&!path.relative(a.cwd,e.cwd);
}
function handle(e,base=path.join(process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),'sessions')){
 try{
 if(!['UserPromptSubmit','PreCompact','PostCompact'].includes(e.hook_event_name)||
 (e.hook_event_name!=='UserPromptSubmit'&&e.trigger!=='auto')||!valid(e,base))return {};
 return decide(e,inspect(e.transcript_path));
 }catch{return {}}
}
module.exports={inspect,handle,decide,seconds};
if(require.main===module){
 try{const raw=fs.readFileSync(0,'utf8');if(raw.length<=4*MiB)process.stdout.write(JSON.stringify(handle(JSON.parse(raw))))}catch{}
}
