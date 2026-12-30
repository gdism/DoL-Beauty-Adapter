'use strict';
const assert=require('assert/strict'),path=require('path'),S=require('../tools/source-contracts.cjs'),R=require('../tools/root-causes.cjs');
const hash=require('../tools/rule-audit.cjs').hash;
const source=(folder,guard='options.enabled',extra='')=>`Renderer.CanvasModels.main={width:8,height:8,frames:2,scale:false,layers:{base:{showfn(options){return ${guard};},srcfn(options){return \`img/${folder}/\${options.kind}.png\`;}${extra}}}};`;
const version=(id,text)=>R.indexVersion(id,[S.analyze(text,{sourcePath:id+'.js',sourceSha256:hash(text)})]);
function fixture(){
 const slots=p=>({asset:{path:p,format:'PNG',animated:false,width:16,height:8,frameWidth:8,frameHeight:8,nativeFrames:2}});
 const catalog={schemaVersion:1,id:'test',versions:['a','b','c'],evidence:[{id:'s',source:'test.js',sourceSha256:hash('test'),scope:'synthetic only'}],components:[{id:'body',contracts:{a:{slots:slots('img/old/soft.png')},b:{slots:slots('img/new/soft.png')},c:{slots:slots('img/end/soft.png')}}}],edges:[]};
 const versions=new Map([['a',version('a',source('old'))],['b',version('b',source('new'))],['c',version('c',source('end'))]]);
 const beauties=[{label:'unseen',inventoryComplete:true,caseExactMappingSafe:true,files:[{path:'img/old/soft.png',dimensions:{width:16,height:8,format:'PNG',animated:false}}]}];
 const pending=[{source:'a',target:'b',reason:'target-asset-missing',path:'img/old/soft.png',expected:'img/new/soft.png'}];return {catalog,versions,beauties,pending,targetVersions:['c']};
}
let count=0;function test(name,fn){fn();count++;console.log('PASS '+name);}
test('every original occurrence remains traceable after exact diagnostic deduplication',()=>{
 const f=fixture();f.pending=Array.from({length:12},()=>({...f.pending[0]}));const r=R.analyze(f);assert.equal(r.summary.inputDiagnostics,12);assert.equal(r.diagnostics.length,1);assert.deepEqual(r.diagnostics[0].occurrences,Array.from({length:12},(_,i)=>'/'+i));assert.equal(r.groups[0].occurrences,12);
});
test('missing consumer IDs are attributed by matching both original path expressions',()=>{
 const r=R.analyze(fixture()),d=r.diagnostics[0];assert.equal(d.attribution,'one-expression-family');assert.equal(d.sourceCandidates.length,1);assert.equal(r.witnesses[d.sourceCandidates[0].left].consumer,'main.base.srcfn');assert.deepEqual(Object.values(d.sourceCandidates[0].binding),['soft']);
});
test('a different predicted target cannot borrow an unrelated expression',()=>{
 const f=fixture();f.pending[0].expected='img/elsewhere/soft.png';assert.equal(R.analyze(f).diagnostics[0].attribution,'unattributed');
});
test('false source visibility excludes a path match rather than inventing attribution',()=>{
 const f=fixture();f.versions.set('a',version('a',source('old','false')));assert.equal(R.analyze(f).diagnostics[0].attribution,'unattributed');
});
test('unknown diagnostics with the same reason never merge without source evidence',()=>{
 const f=fixture();f.pending=['x','y'].map(p=>({source:'a',target:'b',reason:'unknown',path:'img/unread/'+p+'.png'}));const r=R.analyze(f);assert.equal(r.groups.length,2);assert.equal(r.summary.unattributedDiagnostics,2);
});
test('semantic and dependency changes keep distinct source families',()=>{
 const f=fixture();const a=S.analyze(source('old')),changed=S.analyze(source('old','!options.enabled'));
 f.versions.set('a',R.indexVersion('a',[a,changed]));f.pending=[{version:'a',consumer:'main.base.srcfn',reason:'unsupported-consumer'}];const r=R.analyze(f);assert.equal(r.diagnostics[0].attribution,'multiple-expression-families');
});
test('layout frame-count tail-width and unresolved geometry remain separate modes',()=>{
 const before={width:16,height:8,frameWidth:8,frameHeight:8,nativeFrames:2};
 assert.equal(R.changeKind({reason:'layout-or-animation-needs-converter',before,after:{...before,nativeFrames:1}}),'frame-count-transition-candidate');
 assert.equal(R.changeKind({reason:'layout-or-animation-needs-converter',before,after:{...before,width:18,trailingWidth:2}}),'tail-width-transition-candidate');
 assert.equal(R.changeKind({reason:'layout-or-animation-needs-converter',before,after:null}),'geometry-unresolved');
});
test('real file presence is distinct from target-only or consumer-envelope overlap',()=>{
 const f=fixture();f.pending.push({version:'a',consumer:'main.base.srcfn',reason:'unsupported-consumer'});f.beauties[0].files.push({path:'img/new/soft.png'});const r=R.analyze(f);
 assert(r.diagnostics[0].beautyIntersections.some(x=>x.relation==='source-path'));assert(r.diagnostics[0].beautyIntersections.some(x=>x.relation==='target-path-only'));assert(r.diagnostics[1].beautyIntersections.some(x=>x.relation==='consumer-envelope'));assert(r.diagnostics.every(d=>d.beautyIntersections.every(x=>!x.conditionsVerified)));
});
test('graph gaps keep identified origin candidates and never claim runtime blockage',()=>{
 const r=R.analyze(fixture());assert.equal(r.graphGaps[0].status,'no-route-for-identified-candidates');assert.deepEqual(r.graphGaps[0].sourceCandidates,['a']);assert.equal(r.diagnostics[0].catalogRouteGaps.length,1);assert.equal(r.summary.sourceOrTargetHostDetected,false);assert.equal(r.summary.gradePromotions,0);
});
test('unknown image dimensions cannot manufacture an identified route gap',()=>{
 const f=fixture();f.beauties[0].files[0].dimensions=null;const r=R.analyze(f);assert.equal(r.graphGaps[0].status,'source-version-unresolved');assert.equal(r.summary.catalogRouteGapCases,0);
});
test('a gap later in the graph cannot be attributed to an already connected boundary',()=>{
 const f=fixture();f.catalog.edges.push({id:'ab',from:'a',to:'b',component:'body',operation:'preserve-layout',status:'source-reviewed',evidence:['s']});const r=R.analyze(f);assert.equal(r.graphGaps[0].status,'no-route-for-identified-candidates');assert.equal(r.diagnostics[0].catalogRouteGaps.length,0);
});
test('actual file impact outranks hundreds of duplicate diagnostic rows',()=>{
 const f=fixture(),unrelated={source:'a',target:'b',path:'img/unrelated/large.png',expected:'img/unrelated/large.png',reason:'target-asset-missing'};f.pending.push(...Array.from({length:200},()=>({...unrelated})));const r=R.analyze(f);assert.equal(r.groups[0].impact.directBeautyFiles,1);assert.equal(r.groups[1].occurrences,200);assert.equal(r.groups[0].occurrences,1);
});
test('expected static exclusions are preserved without becoming repair blockers',()=>{
 const f=fixture();f.versions.set('a',version('a',source('old','false')));f.pending=[{source:'a',target:'b',consumer:'main.base.srcfn',path:'img/old/soft.png',reason:'infeasible-consumer-binding'}, {source:'a',target:'b',reason:'unknown',path:'img/unknown.png'}];const r=R.analyze(f);assert.equal(r.summary.expectedExclusionDiagnostics,1);assert.equal(r.groups[0].workClass,'adaptation-research');assert.equal(r.groups[1].workClass,'expected-exclusion');assert.equal(r.diagnostics[0].catalogRouteGaps.length,0);assert.equal(r.diagnostics[0].exclusionVerification.status,'recomputed-exclusion');
});
test('a claimed static exclusion without a recomputed false guard remains research',()=>{
 const f=fixture();f.pending[0].consumer='main.base.srcfn';f.pending[0].reason='infeasible-consumer-binding';const r=R.analyze(f);assert.equal(r.summary.expectedExclusionDiagnostics,0);assert.equal(r.groups[0].workClass,'adaptation-research');assert.equal(r.diagnostics[0].exclusionVerification.status,'reported-only');
});
test('duplicate pack labels and unknown planning targets are rejected',()=>{
 const f=fixture();f.beauties.push(f.beauties[0]);assert.throws(()=>R.analyze(f),/duplicate-beauty/);f.beauties.pop();f.targetVersions=['unknown'];assert.throws(()=>R.analyze(f),/unknown-planning-target/);
});
test('source parsing never evaluates game code',()=>{
 globalThis.__rootProbe=0;version('test',source('old')+';globalThis.__rootProbe=1;');assert.equal(globalThis.__rootProbe,0);delete globalThis.__rootProbe;
});
test('module references cannot escape the verified extraction root',()=>{
 const root=path.resolve(__dirname,'example');assert.equal(R.safeModule(root,'deep/model.js'),path.join(root,'deep/model.js'));assert.throws(()=>R.safeModule(root,'../outside.js'),/unsafe-module-reference/);assert.throws(()=>R.safeModule(root,root),/unsafe-module-reference/);
});
console.log('PASS '+count+' root attribution and priority groups; no runtime or rule certification claimed');
