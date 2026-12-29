'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {inspect,decide,handle,seconds}=require('./guard.cjs');
function wave(s){
 const r=8000,n=s*r,b=Buffer.alloc(44+n);
 b.write('RIFF');b.writeUInt32LE(n+36,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);
 b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(r,24);b.writeUInt32LE(r,28);
 b.writeUInt16LE(1,32);b.writeUInt16LE(8,34);b.write('data',36);b.writeUInt32LE(n,40);
 return {type:'input_audio',audio_url:'data:audio/wav;base64,'+b.toString('base64')};
}
const id=crypto.randomUUID(),cwd=process.cwd(),meta={type:'session_meta',payload:{id,cwd,source:'vscode',thread_source:'user'}};
const media=parts=>({type:'custom_tool_call_output',output:parts});
const rec=parts=>({type:'response_item',payload:media(parts)});
const cp=(parts,r=null)=>({type:'compacted',payload:{replacement_history:[media(parts)],compaction_response_id:r}});
const usage=n=>({type:'token_usage_record',payload:{usage:{input_tokens:n}}});
const mk=(t,rows)=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'guard-unit-')),file=path.join(dir,'rollout-2026-12-29T22-00-00-'+id+'.jsonl');
 t.after(()=>{fs.unlinkSync(file);fs.rmdirSync(dir)});
 fs.writeFileSync(file,[meta,...rows].map((x,ordinal)=>JSON.stringify({timestamp:new Date().toISOString(),ordinal,...x})+'\n').join(''));
 return {file,dir,input:{cwd,session_id:id,hook_event_name:'UserPromptSubmit',transcript_path:file}};
};
const pre={hook_event_name:'PreCompact',trigger:'auto'},post={hook_event_name:'PostCompact',trigger:'auto'};
test('oversize active wave stops before a retry even without a checkpoint',t=>{
 let f=mk(t,[rec([wave(720),wave(690)])]);
 let r=inspect(f.file);assert.equal(r.seconds,1410);assert.equal(decide(pre,r).continue,false);assert.equal(handle(f.input,f.dir).decision,'block');
 assert.deepEqual(decide({...pre,trigger:'manual'},r),{});
});
test('old retained audio blocks post-checkpoint replay, even on later text',t=>{
 let f=mk(t,[cp([wave(700),wave(680)]),usage(200000)]);
 assert.equal(decide(post,inspect(f.file)).continue,false);
 assert.equal(handle(f.input,f.dir).decision,'block');
 assert.deepEqual(handle({...f.input,agent_id:'sub'},f.dir),{});
 assert.deepEqual(handle({...f.input,session_id:crypto.randomUUID()},f.dir),{});
 assert.deepEqual(handle(f.input,path.join(f.dir,'bad')),{});
});
test('new real summary resets the retained total without counting duplicate events',t=>{
 const s=mk(t,[cp([wave(700),wave(680)]),cp([],'new'),rec([wave(3)]),{type:'event_msg',payload:{type:'user_message',audio:wave(3)}}]);
 assert.equal(inspect(s.file).seconds,3);assert.deepEqual(handle(s.input,s.dir),{});
});
test('tiny distinct recordings at local checkpoints never lock out later work',t=>{
 const f=mk(t,[cp([wave(2)]),cp([wave(3)])]);
 assert.equal(handle(f.input,f.dir).decision,undefined);
});
test('short audio, text containing tool names and partial writes do not stop a normal task',t=>{
 const s=mk(t,[rec([wave(2),{type:'input_text',text:'input_audio data:audio/wav;base64,AA'}]),usage(215000)]);
 fs.appendFileSync(s.file,'{"type":"compacted"');assert.deepEqual(decide(pre,inspect(s.file)),{});assert.deepEqual(handle(s.input,s.dir),{});
});
test('unchanged heavy images and no token relief stop, ordinary image summaries pass',t=>{
 const images=Array.from({length:60},(_,i)=>({type:'input_image',image_url:'data:image/png;base64,aaa'+i}));
 const f=mk(t,[usage(215000),cp(images,'a'),usage(213000),cp(images,'b'),usage(212000)]);
 const noNext=mk(t,[usage(215000),cp(images,'a'),usage(213000),cp(images,'b')]);
 assert.deepEqual(decide(post,inspect(noNext.file)),{});
 const g=mk(t,[usage(215000),cp(images,'a'),usage(45000),cp(images,'b')]);
 const longWork=mk(t,[usage(244000),cp(images,'a'),usage(99847),usage(244310),cp(images,'b')]);
 assert.deepEqual(decide(post,inspect(longWork.file)),{});
 assert.equal(decide(post,inspect(f.file)).continue,false);assert.deepEqual(decide(post,inspect(g.file)),{});
});
test('estimates do not replace measured responses or create fake loops',t=>{
 const f=mk(t,[usage(215000),cp([],'a'),usage(216000),cp([],'b')]);assert.deepEqual(decide(post,inspect(f.file)),{});
});
test('one long session before its limit receives a warning and still runs',t=>{
 const f=mk(t,[rec([wave(660),wave(550)])]);const d=handle(f.input,f.dir);
 assert.ok(d.hookSpecificOutput?.additionalContext);assert.equal(d.decision,undefined);assert.deepEqual(decide(pre,inspect(f.file)),{});
});
test('malformed audio is bounded and unknown rather than a false duration',()=>{
 assert.equal(seconds('data:audio/wav;base64,ICA='),null);assert.equal(seconds('data:audio/mpeg;base64,AAA='),null);
});
