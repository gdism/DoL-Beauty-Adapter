'use strict';
const assert=require('assert/strict'),S=require('../tools/source-contracts.cjs');
const model=(show,body="return `img/family/${options.size}.png`;")=>`Renderer.CanvasModels.main={width:8,height:8,frames:2,scale:true,layers:{base:{showfn(options){${show}},srcfn(options){${body}}}}};`;
const row=source=>S.analyze(source).consumers[0];let count=0;const test=(name,fn)=>{fn();console.log('PASS '+name);count++;};
test('immutable local folder alternatives reject unrelated directories',()=>{
 const r=row(model('return true;',"const folder=options.alt?'setA':'setB';return `img/${folder}/${options.size}.png`;")),p=r.patterns[0];assert(r.sourceReviewEligible);
 const a=S.matchPattern(p,'img/setA/2.png');assert(a);assert.equal(S.matchPattern(p,'img/mannequin/2.png'),null);assert.deepEqual(S.optionBindings(p,a),{'options.size':'2'});
});
test('immutable aliases bind the originating option instead of a local variable',()=>{
 const r=row(model('return true;',"const folder=options.family;return `img/${folder}/${options.size}.png`;")),p=r.patterns[0],b=S.matchPattern(p,'img/custom/2.png');assert(r.sourceReviewEligible);assert.deepEqual(S.optionBindings(p,b),{'options.family':'custom','options.size':'2'});
});
test('unknown, shadowed and cyclic local domains stay unsupported',()=>{
 for(const body of ["const folder=external;return `img/${folder}.png`;","{const folder='x';}{const folder='y';}return `img/${folder}.png`;","const folder=other,other=folder;return `img/${folder}.png`; "])assert(!row(model('return true;',body)).sourceReviewEligible);
});
test('pure range guards exclude impossible bindings using the actual helper AST',()=>{
 const text="function between(x,a,b){return typeof x==='number'&&x>=a&&x<=b;}"+model('return !!options.size && options.body===\'soft\' && between(options.size,21,24);'),report=S.analyze(text),r=report.consumers[0],helpers=new Map(report.helpers.map(h=>[h.name,h]));
 assert.equal(S.visibility(r,{'options.size':'1'},helpers),false);assert.equal(S.visibility(r,{'options.size':'24'},helpers),null);
 assert.equal(S.visibility(r,{'options.size':'24','options.body':'soft'},helpers),null); // string and numeric branches differ
 assert.equal(S.visibility(r,{'options.size':24,'options.body':'soft'},helpers),true);
 assert.equal(S.visibility(r,{'options.size':24},new Map()),null);
});
test('unknown values cannot be collapsed into exact booleans',()=>{
 assert.equal(S.visibility(row(model('return options.unknown && false;')),{}),false);
 assert.equal(S.visibility(row(model('return (options.unknown && false) === false;')),{}),null);
 assert.equal(S.visibility(row(model('return options.unknown || true;')),{}),true);
});
test('default helper parameters and conditional returns produce bounded range proofs',()=>{
 const text="function between(x,min,max,exclusive=false){if(exclusive)return typeof x==='number'&&x>min&&x<max;return typeof x==='number'&&x>=min&&x<=max;}"+model('return between(options.size,21,24);');
 const report=S.analyze(text),r=report.consumers[0],helpers=new Map(report.helpers.map(h=>[h.name,h]));assert.equal(S.visibility(r,{'options.size':'1'},helpers),false);assert.equal(S.visibility(r,{'options.size':24},helpers),true);
 assert.equal(S.visibility(row(model('if(options.unknown)return false;return 0;')),{}),false);
 assert.equal(S.visibility(row(model('if(options.unknown)return false;return true;')),{}),null);
});
test('returned-path ternaries and enclosing if statements keep their conditions',()=>{
 const text="function between(x,min,max,exclusive=false){if(exclusive)return typeof x==='number'&&x>min&&x<max;return typeof x==='number'&&x>=min&&x<=max;}"+model('return !!options.size;',"return between(options.size,21,24)?`img/family/${options.size}.png`:'';");
 const report=S.analyze(text),r=report.consumers[0],p=r.patterns[0],helpers=new Map(report.helpers.map(h=>[h.name,h]));assert.equal(S.pathReachability(r,p,{'options.size':'1'},helpers),false);assert.equal(S.pathReachability(r,p,{'options.size':24},helpers),null);
 const guarded=row(model('return true;',"if(options.allowed)return `img/family/${options.size}.png`;return '';"));assert.equal(S.pathReachability(guarded,guarded.patterns[0],{'options.allowed':false}),false);assert.equal(S.pathReachability(guarded,guarded.patterns[0],{}),null);
});
test('side effects and unknown calls do not provide static exclusion proof',()=>{
 assert.equal(S.visibility(row(model('delete options.x;return false;')),{}),null);
 assert.equal(S.visibility(row(model('return unknownCall();')),{}),null);
});
test('visibility proof is bounded and supports no game-code execution',()=>{
 global.__domainProofExecuted=false;const r=row(model('return false;globalThis.__domainProofExecuted=true;'));assert.equal(S.visibility(r,{}),null);assert.equal(global.__domainProofExecuted,false);delete global.__domainProofExecuted;
 assert.equal(S.visibility(row(model('if(options.unknown){} '.repeat(24)+'return false;')),{}),null);
});
test('offset state hints remain separate from source-path and visibility hints',()=>{
 const src=model('return options.enabled;').replace('srcfn(options)', 'dxfn(options){return options.offset>=20?2:0;},srcfn(options)');const r=row(src);assert(r.stateHints['options.offset'].includes(21));assert.equal(r.witnessHints['options.offset'],undefined);assert(r.witnessHints['options.enabled'].includes(true));
});
test('unsupported calls still have exhaustive immutable directory alternatives',()=>{
 const r=row(model('return true;',"const folder=options.kind.includes('x')?'only':'other';return `img/${folder}/${options.kind}.png`;")),p=r.patterns[0];
 assert.equal(r.sourceReviewEligible,false);assert.equal(p.parameters[0].exhaustiveDomain,true);assert.equal(S.mayMatchPattern(p,'img/body/x.png'),false);assert(S.mayMatchPattern(p,'img/only/x.png'));assert(S.mayMatchPattern(p,'img/other/x.png'));
});
test('mutable, block-scoped, shadowed and dynamic local bindings cannot exclude paths',()=>{
 const ret='return `img/${folder}/${options.kind}.png`;',init="options.kind?'only':'other'";
 const bodies=[`let folder=${init};folder='body';${ret}`,`if(options.flag){const folder=${init};}${ret}`,`function nested(){const folder=${init};}${ret}`,`const folder=${init};{const {folder}=options;${ret}}`,`const folder=${init};try{}catch(folder){${ret}}`,`const folder=${init};with(options){${ret}}`,`const base=${init};let folder=base;${ret}`];
 for(const body of bodies){const p=row(model('return true;',body)).patterns[0];assert.notEqual(p.parameters[0].exhaustiveDomain,true,body);assert(S.mayMatchPattern(p,'img/body/x.png'),body);}
});
test('immutable aliases retain exhaustive domains without executing conditions',()=>{
 global.__envelopeExecuted=false;const p=row(model('return true;',"const a=(globalThis.__envelopeExecuted=true)?'one':'two';const folder=a;return `img/${folder}/${options.kind}.png`;" )).patterns[0];assert(p.parameters[0].exhaustiveDomain);assert(!S.mayMatchPattern(p,'img/body/x.png'));assert.equal(global.__envelopeExecuted,false);delete global.__envelopeExecuted;
});
test('unknown parameters allow empty, nested and independently repeated values',()=>{
 const p=row(model('return true;',"return `img/${V.kind}/leaf/${V.kind}.png`;")).patterns[0];
 for(const asset of ['img/a/b/leaf/.png','img//leaf/x.png','img/a/leaf/b.png'])assert(S.mayMatchPattern(p,asset),asset);
 assert(!S.mayMatchPattern(p,'img/a/wrong/b.png'));
});
test('envelope matching includes every generated member of the proven path language',()=>{
 const p=row(model('return true;',"const family=options.x.includes('a')?'one':'two';return `img/${family}/fixed/${V.value}.png`;")).patterns[0];
 for(const family of ['one','two'])for(const value of ['', 'a','nested/a','a/fixed/b','..','中文','a.png'])assert(S.mayMatchPattern(p,`img/${family}/fixed/${value}.png`));
 for(const asset of ['img/three/fixed/a.png','img/one/wrong/a.png','img/one/fixed/a.gif'])assert(!S.mayMatchPattern(p,asset));
});
test('envelope work limits and malformed inputs stay conservative',()=>{
 assert(S.mayMatchPattern({},'img/a.png'));assert(S.mayMatchPattern({quasis:['img/','.png'],parameters:[{}]},'img/'+ 'a'.repeat(5000)+'.png'));
 assert(S.mayMatchPattern({quasis:['img/',...Array(40).fill(''),'.png'],parameters:Array.from({length:41},()=>({}))},'img/'+ 'a'.repeat(200)+'.png'));
});
console.log('PASS '+count+' source domain proof groups');
