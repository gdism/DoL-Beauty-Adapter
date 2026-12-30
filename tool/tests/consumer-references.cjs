'use strict';
const assert=require('assert/strict'),R=require('../tools/consumer-references.cjs');let count=0;
const test=(name,fn)=>{fn();console.log('PASS '+name);count++;};
test('literal and computed source references keep fields and provenance',()=>{
 const r=R.analyze('const x=this.model.layers.base.src; const y=this.model.layers["face"]["masksrc"];',{sourcePath:'model.js'}).references;assert.equal(r.length,2);assert.deepEqual(r.map(x=>[x.selector.value,x.field]),[['base','src'],['face','masksrc']]);assert(r.every(x=>x.sourcePath==='model.js'&&x.expressionSha256.length===64&&!x.bindingProven&&!x.runtimeDomainProven));
});
test('factory parameters and literal calls are candidates rather than binding proofs',()=>{
 const r=R.analyze('function make(slot){return {srcfn(){return this.model.layers[slot].src;}}} make("base");make("arm");').references[0];assert.equal(r.factoryCandidate.parameterIndex,0);assert.deepEqual(r.callCandidates.map(c=>c.selectorLiteral),['base','arm']);assert(r.callCandidates.every(c=>c.bindingProven===false));
});
test('dynamic caller arguments and selectors remain unknown',()=>{
 const r=R.analyze('function make(slot){return ()=>this.model.layers[slot].src} make(options.slot); const x=this.model.layers[getSlot()].src;').references;assert.equal(r[0].callCandidates[0].selectorLiteral,null);assert.equal(r[1].selector.kind,'dynamic');assert.equal(r[1].factoryCandidate,undefined);
});
test('nested parameter shadowing and duplicate declarations cannot suggest a factory binding',()=>{
 for(const s of ['function make(slot){return function(slot){return this.model.layers[slot].src;}} make("base");','function make(slot){return this.model.layers[slot].src;} function make(slot){return null;} make("base");'])assert(R.analyze(s).references.every(r=>!r.factoryCandidate));
});
test('mutable selectors and shadowed calls never acquire a binding proof',()=>{
 const r=R.analyze('function make(slot){slot=other;return this.model.layers[slot].src;} function wrapper(make){make("base")}').references[0];assert.equal(r.bindingProven,false);assert.equal(r.callCandidates[0].bindingProven,false);
});
test('source writes are visible as syntactic accesses without exclusion authority',()=>{
 const r=R.analyze('this.model.layers.base.src=other; delete this.model.layers.base.masksrc;').references;assert.equal(r.length,2);assert(r.every(x=>!x.bindingProven));
});
test('unsupported definitions are not executed',()=>{
 delete global.consumerReferenceExecuted;const r=R.analyze('global.consumerReferenceExecuted=true; factory(()=>this.model.layers[run()].src);');assert.equal(global.consumerReferenceExecuted,undefined);assert.equal(r.references.length,1);assert.equal(r.runtimeDomainProven,false);
});
test('ordinary object and image path properties do not invent model references',()=>{
 const r=R.analyze('const src="img/a.png"; const a=options.src; const b=this.model.layers.base.show; const c=layers[slot].src;');assert.equal(r.references.length,0);assert.equal(r.runtimeDomainProven,false);
});
console.log(JSON.stringify({groups:count,scope:'indirect reference diagnostics, not consumer closure'}));
