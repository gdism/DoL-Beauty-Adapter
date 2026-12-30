// Self-contained tests, no original game fixtures.
'use strict';
const assert=require('assert/strict'),D=require('../tools/direct-layer-fields.cjs'),crypto=require('crypto'),hash=s=>crypto.createHash('sha256').update(s).digest('hex'),wrap=body=>'Renderer.CanvasModels.main={width:512,height:256,layers:{'+body+'}};';
const source=wrap("head:{srcfn(o){return 'img/'+o.kind+'.png';},masksrc:'img/mask.png'},generated:factory('head')"),r=D.analyze(source);assert.equal(r.consumers.length,2);for(const c of r.consumers){assert.equal(c.sourceSha256,hash(source));assert.equal(c.sourceReviewEligible,false);if(c.functionSourceHash)assert.equal(c.functionSourceHash,hash(source.slice(c.range.start,c.range.end)));}assert.equal(r.newRules,0);
for(const body of ["head:{src:'a',src:'b'}","head:{get src(){throw Error('must not run');}}","head:{...unknown,src:'a'}","head:{src:'a'},head:{src:'b'}","[name]:{src:'a'}"]){const r=D.analyze(wrap(body));assert.equal(r.consumers.length,0);assert(r.issues.length);}
const x=D.analyze(wrap("head:{src:dynamic,masksrc:null}"));assert.equal(x.consumers.length,1);assert.equal(x.issues[0].code,'direct-source-field-unresolved');assert.equal(x.consumers[0].literal.value,null);
assert.throws(()=>D.analyze(source,{sourceSha256:'0'.repeat(64)}),/source-binding/);assert.throws(()=>D.analyze(source,{maxFields:1}),/field-budget/);assert(D.analyze(source+source).issues.some(i=>i.code==='ambiguous-direct-consumer'));
const a=D.analyze(wrap("'head':{'srcfn':function named(o){return o.path;}}"));assert.equal(a.consumers[0].functionSourceHash,hash('function named(o){return o.path;}'));assert.deepEqual(a.consumers[0].closureBindings,{});
assert.equal(D.analyze("throw Error('never executed');"+wrap("head:{src:'img/a.png'}")).consumers.length,1);
console.log('PASS direct-layer-fields 6 source/projection/rejection groups; no supplied code executed');
