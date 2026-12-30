'use strict';
const assert=require('assert/strict'),F=require('../tools/frame-contracts.cjs'),S=require('../tools/source-contracts.cjs');
let count=0;function test(name,fn){fn();count++;console.log('PASS '+name);}
const parse=text=>F.registry([F.analyze(text)]),decl=text=>parse('Renderer.Animations.idle='+text+';').declarations[0];
test('literal count and keyframes are declaration evidence only',()=>{
 assert.deepEqual(decl('{frames:2,duration:1000}').frameIndices,[0,1]);
 assert.deepEqual(decl('{keyframes:[{frame:1,duration:10},{frame:0},{frame:1}]}').frameIndices,[0,1]);
 assert.equal(parse('Renderer.Animations.idle={frames:2}').runtimeDomainProven,false);
});
test('counts have explicit resource bounds and reject missing or fractional values',()=>{
 for(const value of ['0','-1','1.5','Infinity','4097','count','2 ** 20'])assert.equal(decl('{frames:'+value+'}').status,'unresolved');
 assert.equal(decl('{frames:4096}').frameIndices.length,4096);
 assert.equal(decl('{}').status,'unresolved');
});
test('dynamic code is parsed without execution',()=>{
 delete global.frameAuditExecuted;
 for(const text of ['makeSpec()','{frames:(global.frameAuditExecuted=true,2)}','{keyframes:[0,1].map(frame=>({frame}))}'])assert.equal(decl(text).status,'unresolved');
 assert.equal(global.frameAuditExecuted,undefined);
});
test('ambiguous getters spread computed properties and duplicates remain unresolved',()=>{
 for(const text of ['{get frames(){return 2}}','{...other,frames:2}',"{['frames']:2}",'{frames:2,frames:3}','{frames:2,keyframes:[{frame:0}]}','{frames(){return 2}}'])assert.equal(decl(text).status,'unresolved');
});
test('invalid keyframes sparse arrays aliases and duplicate fields do not become domains',()=>{
 for(const text of ['{keyframes:[,]}','{keyframes:[{duration:1}]}','{keyframes:[{frame:-1}]}','{keyframes:[{frame:0,frame:1}]}','{keyframes:[{...x,frame:0}]}','{keyframes:frames}','{keyframes:[]}'])assert.equal(decl(text).status,'unresolved');
});
test('nested conditional compound and repeated registry writes remain diagnostic',()=>{
 for(const text of ['if(flag)Renderer.Animations.idle={frames:2};','function f(){Renderer.Animations.idle={frames:2};}','Renderer.Animations.idle||={frames:2};','Renderer.Animations.idle={frames:2};Renderer.Animations.idle={frames:3};'])assert(parse(text).declarations.every(d=>d.status==='unresolved'));
 const r=F.registry([F.analyze('Renderer.Animations.idle={frames:2};'),F.analyze('Renderer.Animations.idle={frames:2};')]);assert(r.declarations.every(d=>d.reason==='multiple-declarations'));
});
test('provider overrides are inventoried without calling the provider or declaring closure',()=>{
 const r=parse('Renderer.AnimationProvider=layer=>makeSpec(layer);function f(){Renderer.AnimationProvider=other;}');
 assert.equal(r.providers.length,2);assert.equal(r.providers[0].topLevel,true);assert.equal(r.providers[1].topLevel,false);assert.equal(r.runtimeDomainProven,false);
});
const row=fields=>S.analyze('Renderer.CanvasModels.main={width:256,height:256,frames:2,scale:true,layers:{body:{srcfn(){return "img/body.png"},'+fields+'}}};').consumers[0];
test('static animation and explicit index selectors keep their evidence separate',()=>{
 const s=row('animation:"idle",frames:[1,0]').sampling;assert.equal(s.animation,'idle');assert.deepEqual(s.explicitFrames,[1,0]);assert.equal(s.runtimeDomainProven,false);
 assert.equal(row('').sampling.animation,null);
});
test('dynamic duplicated and nonliteral selectors cannot supply a frame domain',()=>{
 for(const fields of ['animationfn(options){return options.animation}','framesfn(options){return options.frames}','animation:options.animation','animation:"idle",animation:"blink"','frames:[0,,1]','frames:2'])assert.equal(row(fields).sampling.status,'unresolved');
});
test('pending tail diagnostics retain all consumers and unsupported-path risk',()=>{
 const r=row('animation:"idle"'),v={id:'v0',frameRegistry:parse('Renderer.Animations.idle={frames:2}'),rows:new Map([[r.id,r]]),uses:new Map([['img/body.png',new Set([r.id])]]),possibleUnsupported:new Set(['img/body.png'])};
 const before={width:512,height:256,frameWidth:256,frameHeight:256,nativeFrames:2},after={...before,width:516,trailingWidth:4};
 const result=F.pendingAudit([v,{...v,id:'v1'}],[{source:'v0',target:'v1',path:'img/body.png',targetPath:'img/body.png',reason:'layout-or-animation-needs-converter',before,after}])[0];
 assert.equal(result.change,'trailing-columns-change');assert.equal(result.ruleEligible,false);assert.equal(result.target.runtimeDomainProven,false);assert.equal(result.source.possibleUnsupported,true);
 assert.deepEqual(result.source.consumers[0].declaration.frameIndices,[0,1]);assert.equal(result.source.consumers[0].modelFrames,2);
});
test('out of complete-frame declaration warns but never certifies sampling',()=>{
 const r=row('animation:"idle"'),v={id:'v0',frameRegistry:parse('Renderer.Animations.idle={frames:3}'),rows:new Map([[r.id,r]]),uses:new Map([['img/body.png',new Set([r.id])]]),possibleUnsupported:new Set()};
 const l={width:516,height:256,frameWidth:256,frameHeight:256,nativeFrames:2,trailingWidth:4};
 const a=F.pendingAudit([v],[{source:'v0',target:'v0',path:'img/body.png',targetPath:'img/body.png',before:l,after:l,reason:'renderer-semantics-unverified'}])[0];
 assert.deepEqual(a.source.consumers[0].declaredIndicesBeyondCompleteFrames,[2]);assert.equal(a.change,'same-layout-unverified-rendering');assert.equal(a.ruleEligible,false);
});
test('missing layouts and unrecorded declarations remain explicit',()=>{
 const r=row('animation:"missing"'),v={id:'v0',frameRegistry:parse(''),rows:new Map([[r.id,r]]),uses:new Map([['img/body.png',new Set([r.id])]]),possibleUnsupported:new Set()};
 const a=F.pendingAudit([v],[{source:'v0',target:'v0',path:'img/body.png',targetPath:'img/body.png',before:null,after:null,reason:'layout-or-animation-needs-converter'}])[0];
 assert.equal(a.change,'unresolved-image-layout');assert.equal(a.source.consumers[0].declaration,null);assert.equal(a.ruleEligible,false);
});
console.log(JSON.stringify({groups:count,scope:'declaration and pending-layout diagnostics; no runtime closure or conversion proof'}));
