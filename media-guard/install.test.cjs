'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {merge,settings,definitions}=require('./install.cjs');
const c='C:/node.exe "C:/safe/codex-media-guard-abcd/guard.cjs"';
const base={hooks:{UserPromptSubmit:[{hooks:[{type:'command',command:'owner'}]}],PreCompact:[{matcher:'manual',hooks:[{command:'manual'}]}],Stop:[]}};
test('installation preserves the existing events, only enables scoped automatic checks and avoids duplicates',()=>{
 const before=structuredClone(base),n=merge(base,c);
 assert.deepEqual(base,before);assert.deepEqual(n.hooks.UserPromptSubmit[0],base.hooks.UserPromptSubmit[0]);
 assert.deepEqual(n.hooks.PreCompact[0],base.hooks.PreCompact[0]);assert.equal(n.hooks.PostCompact[0].matcher,'auto');
 assert.deepEqual(merge(n,c),n);assert.deepEqual(merge(n,c,true),base);
 assert.throws(()=>merge(n,c.replace('abcd','bad')));
 const concurrent=structuredClone(n);
 concurrent.hooks.PreCompact.push({hooks:[{command:'later'}]});
 assert.throws(()=>merge(concurrent,c,true));
 assert.equal(concurrent.hooks.PreCompact.at(-1).hooks[0].command,'later');
});
test('do not record a trust decision for any command or hash outside the reviewed set',()=>{
 const file='C:\\local\\hooks.json',groups=merge(base,c);
 const s=definitions(groups,c,file);
 const list=s.map(z=>({...z,currentHash:'sha256:'+'a'.repeat(64),sourcePath:file,command:c,enabled:true,handlerType:'command',timeoutSec:5,async:false}));
 assert.equal(list.length,3);
 const added=settings(list,groups,c,file);assert.equal((added.match(/trusted_hash/g)||[]).length,3);
 assert.throws(()=>settings(list.slice(0,2),groups,c,file));
 assert.throws(()=>settings(list.map(z=>({...z,command:'different'})),groups,c,file));
 assert.throws(()=>settings(list.map(z=>({...z,currentHash:'invalid'})),groups,c,file));
 assert.throws(()=>settings(list.map(z=>({...z,key:'other'})),groups,c,file));
});
