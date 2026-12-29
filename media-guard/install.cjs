'use strict';
// Explicit, reversible local installation. Only the three reviewed commands qualify.
const fs=require('node:fs'),p=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process'),readline=require('node:readline');
function powershell(source,env={}){
 const exe=p.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 return execFileSync(exe,['-NoProfile','-NonInteractive','-Command',"[Console]::OutputEncoding=[Text.Encoding]::UTF8;"+source],{cwd:os.homedir(),env:{...process.env,...env},encoding:'utf8',windowsHide:true,timeout:15000}).trim();
}
function findCodex(){
 const exe=powershell("$app=Get-AppxPackage -Name OpenAI.Codex -ErrorAction SilentlyContinue | Select-Object -First 1; if($app){$x=Join-Path $app.InstallLocation 'app\\resources\\codex.exe';if(Test-Path -LiteralPath $x){$x;exit}};(Get-Command codex.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source");
 assert(p.isAbsolute(exe)&&p.basename(exe).toLowerCase()==='codex.exe'&&fs.existsSync(exe),'Codex for Windows is required');return exe;
}
function nodePath(){
 const exe=process.execPath;
 if(/^[a-z]:\\[a-z0-9._\\-]+$/i.test(exe))return exe;
 const short=powershell('(New-Object -ComObject Scripting.FileSystemObject).GetFile($env:MEDIA_GUARD_NODE).ShortPath',{MEDIA_GUARD_NODE:exe});
 assert(short&&!p.relative(fs.realpathSync.native(short),fs.realpathSync.native(exe)),'No safe short Node.js path');return short;
}
let codex;
const pin='a66d2923c102f386c59c98d3b15ce7f71cb58fcd73eb3c4f4c44f936428b4c47';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const events={UserPromptSubmit:'user_prompt_submit',PreCompact:'pre_compact',PostCompact:'post_compact'};
const group=(k,command)=>({...k==='UserPromptSubmit'?{}:{matcher:'auto'},hooks:[{type:'command',command,timeout:5}]});
function merge(original,command,remove=false){
 const next=structuredClone(original);
 for(const k of Object.keys(events)){
 const a=next.hooks[k]??=[],b=group(k,command);
 const i=a.findIndex(x=>x.hooks.some(h=>h.command?.includes('codex-media-guard-')));
 if(i>=0){assert.deepEqual(a[i],b);if(remove){assert.equal(i,a.length-1);a.pop();if(!a.length)delete next.hooks[k]}}
 else if(!remove)a.push(b);
 }return next;
}
function definitions(g,c,file){
 return Object.entries(events).map(([k,n])=>{
 const a=g.hooks[k],i=a.findIndex(x=>x.hooks.some(h=>h.command===c));assert(i>=0);assert.deepEqual(a[i],group(k,c));
 return {key:file+':'+n+':'+i+':0',eventName:k[0].toLowerCase()+k.slice(1),matcher:a[i].matcher??null};
 });
}
function settings(list,g,c,file){
 const expected=definitions(g,c,file);
 assert.equal(list.length,3);assert(!file.includes("'"));
 return '\n'+expected.map(e=>{
 const x=list.find(z=>z.key===e.key);assert(x&&x.eventName===e.eventName&&x.matcher===e.matcher);
 assert(x.command===c&&x.sourcePath===file&&x.handlerType==='command'&&x.timeoutSec===5&&!x.async&&x.enabled&&!x.isManaged);
 assert(/^sha256:[0-9a-f]{64}$/.test(x.currentHash));
 return "[hooks.state.'"+e.key+"']\ntrusted_hash = "+JSON.stringify(x.currentHash)+"\n";
 }).join('\n');
}
function readHooks(){
 return new Promise((resolve,reject)=>{
 const cwd=os.homedir(),app=spawn(codex,['app-server','--stdio'],{cwd,windowsHide:true,stdio:['pipe','pipe','ignore']});
 const io=readline.createInterface({input:app.stdout});
 const timer=setTimeout(()=>done(new Error('hooks/list timeout')),18000);let end=false;
 const done=(error,result)=>{if(end)return;end=true;clearTimeout(timer);io.close();app.stdin.end();app.kill();error?reject(error):resolve(result)};
 const send=r=>app.stdin.write(JSON.stringify(r)+'\n');
 app.on('error',done);app.on('exit',()=>done(new Error('app-server exit')));app.stdin.on('error',done);
 io.on('line',l=>{let v;try{v=JSON.parse(l)}catch{return}
 if(v.error)return done(new Error('RPC '+v.error.code));
 if(v.id===1){send({method:'initialized',params:{}});send({id:2,method:'hooks/list',params:{cwds:[cwd]}})}
 if(v.id===2){const a=v.result?.data?.[0];if(!a||a.errors.length)return done(new Error('hooks/list invalid'));
 done(null,a)}
 });
 send({id:1,method:'initialize',params:{clientInfo:{name:'media_guard_check',version:'1.0'},capabilities:{experimentalApi:true}}});
 });
}
function plain(f){
 const a=fs.lstatSync(f);assert(a.isFile()&&a.nlink===1&&!p.relative(f,fs.realpathSync(f)));
}
function write(f,prev,next){
 plain(f);const check=()=>assert(fs.readFileSync(f,'utf8')===prev,'file changed, stopped');
 check();const id=crypto.randomUUID(),tmp=f+'.'+id+'.tmp';
 fs.writeFileSync(f+'.before-media-'+id,prev,{flag:'wx'});
 fs.writeFileSync(tmp,next,{flag:'wx'});
 try{check();fs.renameSync(tmp,f);assert(fs.readFileSync(f,'utf8')===next)}
 finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
}
async function main(mode){
 assert(['install','check','rollback'].includes(mode));
 assert(process.platform==='win32','Windows required');codex=findCodex();
 const home=p.join(os.homedir(),'.codex'),f=p.join(home,'hooks.json'),cfg=p.join(home,'config.toml');
 const name='codex-media-guard-'+pin.slice(0,16),folder=p.join(home,name),file=p.join(folder,'guard.cjs'),node=nodePath();
 const c=node.replaceAll('\\','/')+' "'+file.replaceAll('\\','/')+'"';
 assert(/^[a-z]:\/[a-z0-9._~/-]+ "[a-z]:\/[\p{L}\p{N} ._~/-]+"$/iu.test(c),'Unsupported shell path');
 assert(!process.env.CODEX_HOME||!p.relative(home,process.env.CODEX_HOME));[process.execPath,cfg].forEach(plain);
 const body=Buffer.from(fs.readFileSync(p.join(__dirname,'guard.cjs'),'utf8').replace(/\r\n/g,'\n'));assert.equal(sha(body),pin);
 if(mode==='install'){
 if(!fs.existsSync(f))fs.writeFileSync(f,'{"hooks":{}}\n',{flag:'wx'});
 if(!fs.existsSync(folder))fs.mkdirSync(folder);
 assert(!p.relative(folder,fs.realpathSync(folder)));
 if(!fs.existsSync(file))fs.writeFileSync(file,body,{flag:'wx'});
 }
 plain(f);plain(file);assert.equal(sha(fs.readFileSync(file)),pin);
 const old=fs.readFileSync(f,'utf8'),o=JSON.parse(old.replace(/^\uFEFF/,'')),oldCfg=fs.readFileSync(cfg,'utf8');
 o.hooks??={};
 const g=merge(o,c),added=JSON.stringify(o)!==JSON.stringify(g);
 const next=added?JSON.stringify(g,null,2)+'\n':old;
 const candidates=x=>x.hooks.filter(z=>z.command===c);
 let changed=false,newCfg,removed;
 try{
 if(added){assert.equal(mode,'install');write(f,old,next);changed=true}
 const current=await readHooks(),ours=candidates(current);
 const block=settings(ours,g,c,f);
 const trusted=ours.every(x=>x.trustStatus==='trusted');
 if(mode==='rollback'){
 const prior=merge(g,c,true);
 if(oldCfg.includes(block)){newCfg=oldCfg.replace(block,'');write(cfg,oldCfg,newCfg)}
 else assert(!trusted&&ours.every(x=>!oldCfg.includes(x.key)));
 removed=JSON.stringify(prior,null,2)+'\n';
 write(f,old,removed);const a=await readHooks();assert(!candidates(a).length);
 console.log('Guard disabled. Other hooks remaining: '+a.hooks.length);return;
 }
 if(mode==='install'&&!trusted){
 assert(added&&ours.every(x=>!oldCfg.includes(x.key)));
 assert(sha(fs.readFileSync(file))===pin&&fs.readFileSync(f,'utf8')===next);
 newCfg=oldCfg+block;write(cfg,oldCfg,newCfg);
 }
 const a=newCfg?await readHooks():current,ours2=candidates(a);
 assert(settings(ours2,g,c,f)===block&&ours2.every(x=>x.trustStatus==='trusted'));
 assert.equal(sha(fs.readFileSync(file)),pin);assert(fs.readFileSync(f,'utf8')===next);
 assert(a.hooks.filter(x=>x.command!==c&&x.enabled&&x.trustStatus==='trusted').length>=
 current.hooks.filter(x=>x.command!==c&&x.enabled&&x.trustStatus==='trusted').length);
 console.log(JSON.stringify({verified:ours2.map(x=>[x.eventName,x.matcher,x.trustStatus,x.enabled]),otherTrusted:a.hooks.filter(x=>x.command!==c&&x.trustStatus==='trusted').length,errors:a.errors.length,warnings:a.warnings.length,sha256:pin,changed}));
 }catch(e){
 if(removed&&fs.readFileSync(f,'utf8')===removed)write(f,removed,old);
 if(newCfg!==undefined&&fs.readFileSync(cfg,'utf8')===newCfg)write(cfg,newCfg,oldCfg);
 if(changed&&fs.readFileSync(f,'utf8')===next)write(f,next,old);throw e;
 }
}
module.exports={merge,settings,definitions};
if(require.main===module)main(process.argv[2]).catch(e=>{console.error(e.code??'installation error',e.stack?.split('\n').find(l=>l.includes('install.cjs:')));process.exitCode=1})
