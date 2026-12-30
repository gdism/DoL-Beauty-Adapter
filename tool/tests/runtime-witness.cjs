'use strict';
const assert=require('assert/strict'),vm=require('vm'),fs=require('fs'),path=require('path'),W=require('../tools/runtime-witness.cjs');
let count=0;const test=(name,fn)=>{fn();console.log('PASS '+name);count++;};
const role={model:'main',layer:'base',field:'srcfn',binding:{'options.size':'2'},hints:{'options.enabled':[false,true]},stateHints:{'options.offset':[0,2,25]}};
const defaults={size:'',enabled:false,offset:0,skin:{tone:'plain'}};
let calls=0;
const createModel=()=>({defaultOptions:()=>defaults,compile(o){calls++;return [{name:'base',show:o.enabled&&typeof o.size==='number',src:typeof o.size==='number'?'img/'+o.size+'.png':'',dx:o.offset}];}});
test('optional numeric fields, visible-only roles, multiple representative states and immutable defaults',()=>{
 const original=JSON.stringify(defaults),result=W.find(role,'img/2.png',{createModel});
 assert(result.states.length>=3);assert(result.states.every(s=>s.visible&&s.layer.show));assert(result.states.some(s=>s.layer.dx===25));assert.equal(JSON.stringify(defaults),original);
 assert(result.states.every(s=>typeof s.patch['options.size']==='number'));
});
test('enum fields whose defaults are false remain enum strings',()=>{
 const r={...role,binding:{},hints:{'options.kind':['urchin','slime']}};
 const found=W.find(r,'img/slime.png',{createModel:()=>({defaultOptions:()=>({kind:false}),compile:o=>[{name:'base',show:typeof o.kind==='string',src:'img/'+o.kind+'.png'}]})});
 assert(found.states.length);assert.equal(found.states[0].patch['options.kind'],'slime');
});
test('invisible or mismatching sources never count as a witness',()=>{
 const found=W.find(role,'img/2.png',{createModel:()=>({defaultOptions:()=>({}),compile:()=>[{name:'base',show:false,src:'img/2.png'}]})});assert.equal(found.states.length,0);
 assert.equal(W.find(role,'img/missing.png',{createModel}).states.length,0);
});
test('attempt limit is enforced on impossible models',()=>{
 calls=0;const result=W.find(role,'img/missing.png',{createModel,maxAttempts:3});assert.equal(calls,3);assert.equal(result.attempts,3);assert(result.truncated);
});
test('large hint products retain late-axis boundary samples',()=>{
 const hints={'options.a':Array.from({length:80},(_,i)=>i),'options.z':[false,true]};const patches=W.patches(hints,{},128);
 assert(patches.some(p=>p['options.z']===true&&!Object.hasOwn(p,'options.a')));assert(W.valuesFor(hints['options.a']).slice(0,3).includes(79));
});
test('nested bindings are safe and prototype paths are rejected',()=>{
 const object={};W.setOption(object,'options.skin.tone','warm');assert.deepEqual(object,{skin:{tone:'warm'}});
 for(const key of ['options.__proto__.polluted','options.constructor.prototype.polluted'])assert.throws(()=>W.setOption(object,key,1),/unsafe-option/);
 assert.equal({}.polluted,undefined);assert.throws(()=>W.setOption(object,'options[x]',1),/unsupported/);
});
test('each trial uses a fresh model and no stale visible layer is accepted',()=>{
 let models=0;const found=W.find(role,'img/2.png',{createModel:()=>{models++;return createModel();}});assert.equal(models,found.attempts);assert(found.states.length);
});
test('browser helper exposes the same bounded API without game-source evaluation',()=>{
 const context={};vm.createContext(context);vm.runInContext(fs.readFileSync(path.join(__dirname,'../tools/runtime-witness.cjs'),'utf8'),context);assert.equal(typeof context.DBMRuntimeWitness.find,'function');
});
test('global-derived options have visible witnesses and exact primitive state restoration',()=>{
 const environment={T:{},V:{options:{feature:false}}},before=Object.getOwnPropertyDescriptors(environment.V.options),r={model:'main',layer:'base',field:'srcfn',hints:{'options.enabled':[false,true]},environmentHints:{'T.demo':[false,true],'V.options.feature':[false,true]}};
 const found=W.find(r,'img/enabled.png',{environment,createModel:()=>({defaultOptions:()=>({enabled:false}),compile:o=>{o.enabled=environment.T.demo&&environment.V.options.feature;return [{name:'base',show:!!o.enabled,src:'img/enabled.png'}];}})});
 assert(found.states.length);assert(found.states.every(s=>s.patch['T.demo']&&s.patch['V.options.feature']));assert(!Object.hasOwn(environment.T,'demo'));assert.deepEqual(Object.getOwnPropertyDescriptors(environment.V.options),before);
});
test('throwing trials restore state and descriptors before the next attempt',()=>{
 const environment={T:{demo:false},V:{}},original=Object.getOwnPropertyDescriptors(environment.T);
 assert.throws(()=>W.withEnvironment(environment,{'T.demo':true},()=>{assert.equal(environment.T.demo,true);throw Error('deliberate');}),/deliberate/);assert.deepEqual(Object.getOwnPropertyDescriptors(environment.T),original);
 const found=W.find({model:'m',layer:'b',environmentHints:{'T.demo':[true]}},'img/x.png',{environment,createModel:()=>({defaultOptions:()=>({}),compile:()=>{throw Error('failed model');}})});assert.equal(found.states.length,0);assert.deepEqual(Object.getOwnPropertyDescriptors(environment.T),original);
});
test('global patches reject unsafe, accessor, inherited, nonboolean and readonly fields before writes',()=>{
 let reads=0,called=false;const environment={T:{ok:false},V:{}};Object.defineProperty(environment.T,'getter',{get(){reads++;return false;}});Object.defineProperty(environment.T,'fixed',{value:false,writable:false});
 for(const key of ['T.__proto__.x','T.constructor.x','window.flag','T.getter','T.fixed','T.missing.child'])assert.throws(()=>W.withEnvironment(environment,{'T.ok':true,[key]:true},()=>{called=true;}),/environment/);
 assert.throws(()=>W.withEnvironment(environment,{'T.ok':'yes'},()=>{}),/unsafe-environment/);assert.equal(environment.T.ok,false);assert.equal(reads,0);assert.equal(called,false);
});
(async()=>{
 const environment={T:{flag:false}};
 await W.withEnvironment(environment,{'T.flag':true},async()=>{assert(environment.T.flag);await Promise.resolve();assert(environment.T.flag);});assert.equal(environment.T.flag,false);
 await assert.rejects(()=>W.withEnvironment(environment,{'T.flag':true},async()=>{await Promise.resolve();throw Error('async failure');}),/async failure/);assert.equal(environment.T.flag,false);
 console.log('PASS async environment scopes restore on success and rejection');count++;
 console.log('PASS '+count+' bounded runtime witness groups');
})().catch(error=>{console.error(error);process.exitCode=1;});
