'use strict';
const assert=require('assert/strict'),O=require('../tools/option-write-values.cjs');
const cases=[];function test(name,fn){fn();cases.push(name);}
test('source-bound RHS agrees with independent handwritten fallback on ordinary data',()=>{
 const source=`register(function(){T.modeloptions.body_type=V.player.bodyshape||{a:'slender',f:'curvy'}[V.player.gender_body]||'classic';});`,a=O.analyze(source),w=a.report.writes[0],p=a.programs.get(w.id);
 function expected(V){return V.player.bodyshape||{a:'slender',f:'curvy'}[V.player.gender_body]||'classic';}
 for(const bodyshape of [undefined,null,'',false,0,'classic','curvy','slender','m','unexpected'])for(const gender_body of ['m','f','a','o','',null,undefined]){if(!bodyshape&&gender_body==null)assert.throws(()=>p.evaluate({player:{bodyshape,gender_body}}),/member-key-type/);else assert.equal(p.evaluate({player:{bodyshape,gender_body}}).value,expected({player:{bodyshape,gender_body}}));}
 assert.deepEqual(w.target,['body_type']);assert.equal(source.slice(w.rhs.start,w.rhs.end),`V.player.bodyshape||{a:'slender',f:'curvy'}[V.player.gender_body]||'classic'`);assert.equal(w.owner.kind,'FunctionExpression');assert.equal(w.readyToApply,false);assert.equal(w.actualWriteProven,false);assert.equal(a.report.newRules,0);
});
test('all assignments to a field are retained without choosing final write or reachable branch',()=>{
 const a=O.analyze(`function f(){if(unknown())T.modeloptions.x='first';T.modeloptions.x=V.value;}`);assert.equal(a.report.writes.length,2);assert.notEqual(a.report.writes[0].id,a.report.writes[1].id);assert.equal(a.programs.get(a.report.writes[0].id).evaluate({}).value,'first');assert(a.report.writes.every(w=>!w.executionReachabilityProven&&!w.precedingAndFollowingWritesProven&&!w.fieldFinalDomainProven));
});
test('getter and proxy input never executes, and projection never performs original write',()=>{
 let touched=0;const a=O.analyze(`function f(){T.modeloptions.x=V.value;}`),p=a.programs.get(a.report.writes[0].id);assert.throws(()=>p.evaluate({get value(){touched++;return 1;}}),/accessor/);assert.throws(()=>p.evaluate(new Proxy({},{getPrototypeOf(){touched++;return null;}})),/data-only/);assert.equal(touched,0);assert.equal(p.evaluate({value:9}).value,9);
});
test('unknown RHS, compound writes, dynamic targets and root replacements remain gaps',()=>{
 const a=O.analyze(`function f(k){T.modeloptions.a=evil();T.modeloptions.b+=1;T.modeloptions[k]='x';T[k].x='y';T.modeloptions={};delete T.modeloptions.x;T.modeloptions.n++;T={};}`);assert.equal(a.report.writes.length,0);assert.equal(a.report.gaps.length,8);assert(a.report.gaps.some(g=>g.code.includes('unknown-call')));assert(a.report.gaps.some(g=>g.code==='option-value-root-or-ancestor-write'));
});
test('custom root and computed literal keys are supported; aliases and shadowing remain explicit premises',()=>{
 const a=O.analyze(`function f(State){options['nested'].value=State.x;const alias=options.nested;alias.value='later';}`,{targetRoot:'options.nested',contextRoot:'State'});assert.equal(a.report.writes.length,1);assert.deepEqual(a.report.writes[0].target,['value']);assert.equal(a.programs.get(a.report.writes[0].id).evaluate({x:'ok'}).value,'ok');assert.equal(a.report.aliasesAccountedFor,false);assert.equal(a.report.writes[0].contextBindingProven,false);
});
test('source drift, unsafe roots, excessive records and free names cannot produce proof',()=>{
 assert.throws(()=>O.analyze('T.modeloptions.x=1;',{sourceSha256:'a'.repeat(64)}),/source-binding/);for(const targetRoot of ['T.__proto__','T.constructor','T[x]','T'+'.x'.repeat(8)])assert.throws(()=>O.analyze('',{targetRoot}),/roots/);for(const contextRoot of ['eval','undefined','bad.x'])assert.throws(()=>O.analyze('',{contextRoot}),/roots/);assert.throws(()=>O.analyze('T.modeloptions.x=1;T.modeloptions.y=2;',{maxRecords:1}),/record-budget/);assert.equal(O.analyze('T.modeloptions.x=outside;').report.gaps.length,1);
});
test('provenance binds original owner and RHS, retaining nested owner and all static flags',()=>{
 const source=`function outer(){function inner(){T.modeloptions.x=V.value;}T.modeloptions.y=0;}`,a=O.analyze(source),b=O.analyze(source+'\n');assert.equal(a.report.writes.length,2);assert.notEqual(a.report.writes[0].id,b.report.writes[0].id);assert(source.slice(a.report.writes[0].owner.start,a.report.writes[0].owner.end).startsWith('function inner'));for(const w of a.report.writes)for(const flag of ['ownerBindingProven','contextBindingProven','rootIdentityProven','executionReachabilityProven','runtimeVerified','readyToApply'])assert.equal(w[flag],false);
});
console.log('PASS option-write-values',cases.length,'pure RHS/provenance and refusal groups; no game write or admission');
