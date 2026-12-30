/* Fixed M3 runner. Persisted JSON remains an observation, not a fresh execution receipt. */
'use strict';
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const E=require('../src/engine.js'),VC=require('../src/version-contracts.js'),S=require('./source-contracts.cjs'),A=require('./compile-migration-alias.cjs'),M=require('./migration-alias.cjs'),C=require('./migration-context.cjs'),N=require('./native-host.cjs');
const codec=E.pngCodec(require('../vendor/pngjs/browser.js').PNG),inspect=b=>VC.inspectPNG(b,codec),read=f=>JSON.parse(fs.readFileSync(f,'utf8')),fresh=new WeakMap();
const byteHash=b=>S.hash(Buffer.from(b));
const DEPENDENCIES=['tools/native-alias-verifier.cjs','tools/native-alias-probe.cjs','tools/native-host.cjs','tools/migration-context.cjs','tools/runtime-witness.cjs','tools/compile-migration-alias.cjs','tools/migration-alias.cjs','tools/template-registry.cjs','tools/renderer-protocol.cjs','tools/source-contracts.cjs','src/engine.js','src/version-chain.js','src/version-contracts.js','tools/frame-contracts.cjs','tools/consumer-references.cjs','tools/return-shapes.cjs','tools/factory-contracts.cjs','tools/label-templates.cjs','tools/mask-extension.cjs','src/manager.js','src/host.js','src/bootstrap.js','src/sources.js','vendor/acorn/acorn.js','vendor/pngjs/browser.js','vendor/jszip/jszip.min.js'];
function implementation(){return Object.fromEntries(DEPENDENCIES.map(n=>[n,S.hash(fs.readFileSync(path.resolve(__dirname,'..',n)))]));}
function artwork(slot,seed,scale) {
 const width=slot.width*scale,height=slot.height*scale;if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width*height>32*1024*1024)throw Error('native-artwork-size-outside-budget');
 const data=new Uint8Array(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4;data.set([(x*7+seed)%251,(y*5+seed*3)%251,(x+y*3+seed)%251,(x+y+seed)%11===0?0:255],i);}return codec.encode({width,height,data});
}
function passageRaw(html) {
 const hits=[...html.matchAll(/<tw-passagedata\b[^>]*\bname="Widgets variablesVersionUpdate"[^>]*>([\s\S]*?)<\/tw-passagedata>/g)];
 if(hits.length!==1)throw Error('native-original-migration-passage-not-unique');return hits[0][0];
}
function routeReceipt(bundle,journal,component,from,to,allowReverse=false){
 let current=from;const route=[];
 for(const j of journal){const edge=bundle.recipes.find(r=>r.id===j.edgeId);if(!edge||edge.component!==component||(j.reverse&&!allowReverse)||j.from!==current||(j.reverse?(edge.from!==j.to||edge.to!==j.from):(edge.from!==j.from||edge.to!==j.to))||(j.operation===undefined?edge.operation!=='preserve-layout':j.operation!==edge.operation))throw Error('native-route-receipt-mismatch');route.push({edgeId:j.edgeId,from:j.from,to:j.to,operation:edge.operation,reverse:!!j.reverse});current=j.to;}
 if(!route.length||current!==to)throw Error('native-route-receipt-missing');return route;
}
async function prepare(bundle,target,sourceRoot) {
 A.validateBundle(bundle);if(!bundle.versions.includes(target))throw Error('native-unknown-target');const cases=[],transactions=[];
 for(const c of bundle.components.filter(c=>c.contracts[target])) {
  const from=bundle.versions.find(v=>c.contracts[v]);if(from===target)throw Error('native-zero-hop-source');
  const first=bundle.recipes.find(r=>r.component===c.id&&r.newBridge),p=first?.evidence?.mappingParameters,slot=c.contracts[from].slots.asset,to=c.contracts[target].slots.asset;
  if(!p||p.variable!=='$fringetype'||p.option!=='options.hair_fringe_type'||typeof p.before['options.hair_fringe_length']!=='string')throw Error('native-alias-producer-not-supported');
  const inputs=[];for(const seed of [37,149])for(const scale of [0.5,1])inputs.push({variant:{kind:'synthetic',author:seed,scale},bytes:artwork(slot,seed,scale)});
  if(sourceRoot){const f=path.resolve(sourceRoot,slot.path);if(!f.startsWith(path.resolve(sourceRoot)+path.sep))throw Error('native-private-art-path-unsafe');if(fs.existsSync(f))inputs.push({variant:{kind:'private-artwork'},bytes:fs.readFileSync(f)});}
  for(const input of inputs) {
   const tree=new E.Tree([[slot.path,new Uint8Array(input.bytes)]]),initial=await E.treeHash(tree),result=await A.preview(bundle,tree,{from,to:target,components:[c.id],inspect}),output=result.tree.files.get(to.path);
   const route=routeReceipt(bundle,result.report.journal,c.id,from,target);
   if(!output||byteHash(input.bytes)!==byteHash(output)||route.some(j=>!['preserve-layout','preserve-matching-layout'].includes(j.operation)))throw Error('native-direct-reference-not-byte-preserving');
   const reverse=await A.preview(bundle,result.tree,{from:target,to:from,components:[c.id],inspect}),backup=await require('../src/version-chain.js').restoreBackup(result.backup);
   assert.equal(await E.treeHash(reverse.tree),initial);assert.equal(await E.treeHash(backup),initial);assert.equal(await E.treeHash(tree),initial);
   let sequential=tree;for(const step of route)sequential=(await A.preview(bundle,sequential,{from:step.from,to:step.to,components:[c.id],inspect})).tree;assert.equal(await E.treeHash(sequential),await E.treeHash(result.tree));
   const d=inspect(input.bytes),binding={component:c.id,from,to:target,route,variant:input.variant,sourcePath:slot.path,targetPath:to.path,originalSha256:byteHash(input.bytes),convertedSha256:byteHash(output),inputLayout:{width:d.width,height:d.height}},caseId=S.hash(binding);
   cases.push({...binding,caseId,mapping:p.pair,length:p.after['options.hair_fringe_length'],geometry:c.contracts[target].roles[0].geometry,original:Buffer.from(input.bytes).toString('base64'),converted:Buffer.from(output).toString('base64')});
   transactions.push({...binding,caseId,inverseFileBytesExact:true,backupFileBytesExact:true,sequentialFileBytesExact:true,readyToApply:false});
  }
 }
 if(!cases.length)throw Error('native-no-cases');return {cases,transactions};
}
function checkResult(plan,result) {
 const tail=plan.kind==='normalized-tail';if(plan.kind&& !['alias','normalized-tail'].includes(plan.kind))throw Error('native-result-kind-unsupported');
 if(!result.host?.ok||result.host.issues.length||!result.restored||!Array.isArray(result.states)||!result.states.length||new Set(result.states).size!==result.states.length)throw Error('native-observation-incomplete');
 if(!tail){const pairs=[...new Map(plan.cases.map(c=>[c.mapping.from,c.mapping])).values()],guardKeys=new Set();
 for(const g of result.guards||[]){const pair=pairs.find(p=>p.from===g.mapping?.from&&p.to===g.mapping?.to),key=g.mapping?.from+'\0'+g.hairFixBefore;if(!pair||!['missing',0,1,2].includes(g.hairFixBefore)||guardKeys.has(key)||![pair.from,pair.to].includes(g.actualValue)||g.migrated!==(g.actualValue===pair.to)||g.produced?.type!==g.actualValue)throw Error('native-guard-observation-invalid');guardKeys.add(key);}
 if(guardKeys.size!==pairs.length*4)throw Error('native-guard-observations-missing');}else{if(result.producerFunctionSha256!==plan.producer.functionSha256||!Array.isArray(result.producerControls)||result.producerControls.length!==plan.producer.witnesses.length)throw Error('native-producer-controls-missing');for(const [i,c]of result.producerControls.entries()){const w=plan.producer.witnesses[i];if(c.value!==w.value||c.helperValue!==w.expected||c.produced.level!==w.expected||c.produced.facestyle!=='default'||c.visible!==(w.expected>0))throw Error('native-producer-control-invalid');}}
 const expected=new Map(plan.cases.flatMap(c=>result.states.map(state=>[c.caseId+'\0'+state,{c,state}]))),seen=new Set();
 for(const control of result.controls||[]) {
  const key=control.caseId+'\0'+control.state,entry=expected.get(key);if(!entry||seen.has(key))throw Error('native-control-unknown-or-duplicate');seen.add(key);
  const c=entry.c;if(!c.inputLayout||!Number.isSafeInteger(c.inputLayout.width)||!Number.isSafeInteger(c.inputLayout.height)||c.inputLayout.width<1||c.inputLayout.height<1||S.hash(control.inputLayout)!==S.hash(c.inputLayout))throw Error('native-input-layout-binding-invalid');
  if(control.status!=='passed'||control.component!==c.component||control.sourcePath!==c.sourcePath||control.targetPath!==c.targetPath||control.originalSha256!==c.originalSha256||control.convertedSha256!==c.convertedSha256||S.hash(control.route)!==S.hash(c.route)||(tail?(control.produced.facestyle!==c.facestyle||control.produced.level!==c.level):(control.produced.type!==c.mapping.to||control.produced.length!==c.length))||!control.actual?.visible||!control.expected?.visible||!/^[a-f0-9]{64}$/.test(control.actual.sha256)||control.actual.sha256!==control.expected.sha256||control.actual.width!==control.expected.width||control.actual.height!==control.expected.height)throw Error('native-control-binding-or-pixels-invalid');
  const validSurface=d=>d&&d.encodedBytesObserved===false&&/^[a-f0-9]{64}$/.test(d.referenceEncodedSha256)&&/^[a-f0-9]{64}$/.test(d.rgbaSha256)&&/^[a-f0-9]{64}$/.test(d.referenceRgbaSha256)&&d.bytes>0&&d.width>0&&d.height>0&&d.referenceWidth>0&&d.referenceHeight>0&&d.sameSurface===(d.width===d.referenceWidth&&d.height===d.referenceHeight&&d.rgbaSha256===d.referenceRgbaSha256);
  if(control.actual.width!==c.geometry.width*c.geometry.frames||control.actual.height!==c.geometry.height||S.hash(control.variant)!==S.hash(c.variant)||(tail?(!result.producerControls.some(p=>p.value===control.guardState?.pain&&p.produced.level===c.level&&p.visible)||control.guardState.facestyle!==c.facestyle||control.guardState.tears!==c.level):(control.guardState?.hairFixBefore!==1||control.guardState.hairFixAfter!==1||control.guardState.fringetype!==c.mapping.to))||control.effectiveImage?.path!==c.targetPath||control.effectiveImage.referenceEncodedSha256!==c.convertedSha256||!validSurface(control.effectiveImage)||!control.applied||!/^[a-f0-9]{64}$/.test(control.applied.outputHash)||typeof control.applied.persisted!=='boolean'||!Array.isArray(control.dependencies)||S.hash(control.dependencies.map(d=>d.path))!==S.hash(control.maskPaths)||control.dependencies.some(d=>!validSurface(d)))throw Error('native-effective-assets-or-state-invalid');
  if(control.referenceSourceBypassedLoader!==true||control.referenceMasksBypassedLoader!==true)throw Error('native-reference-must-bypass-loader');
 }
 if(seen.size!==expected.size)throw Error('native-controls-missing');return true;
}
async function verify(spec,output) {
 if(fs.existsSync(output))throw Error('native-verification-output-exists');
 const files=['bundle','sourceIndex','migrationIndex','catalogFile','consumerAuditFile','assetChain','scanConfig','build'];for(const k of files)if(typeof spec[k]!=='string')throw Error('native-required-input:'+k);
 if(!Array.isArray(spec.targets)||!spec.targets.length||new Set(spec.targets).size!==spec.targets.length)throw Error('native-invalid-targets');
 const inputLedger=files.map(k=>({kind:k,path:path.resolve(spec[k]),sha256:S.hash(fs.readFileSync(spec[k]))})),impl=implementation(),bundle=read(spec.bundle),index=read(spec.sourceIndex),migrations=read(spec.migrationIndex),config=read(spec.scanConfig),base=read(spec.catalogFile);
 const replay=A.compile(Object.fromEntries(['sourceIndex','migrationIndex','catalogFile','consumerAuditFile','assetChain'].map(k=>[k,spec[k]])));if(S.hash(replay)!==S.hash(bundle))throw Error('native-candidate-source-replay-differs');
 fs.mkdirSync(output,{recursive:false});const report={schemaVersion:1,kind:'fresh-native-alias-observations',status:'running',implementation:impl,inputLedger,candidateSha256:inputLedger.find(x=>x.kind==='bundle').sha256,targets:[],scope:'selected alias routes, original migration fragment and actual target option producers, Chrome native visible layers; not all states, complete static proof, full widget lifecycle or full-pack acceptance',gradePromotions:0,defaultAdmissionChanged:false};
 const save=()=>fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
 try {
  for(const [ti,target]of spec.targets.entries()) {
   const v=index.versions.find(v=>v.id===target),m=migrations.versions.find(v=>v.id===target),cfg=config.versions.find(v=>v.id===target);if(!v||!m||!cfg||v.archiveSha256!==m.archiveSha256||v.buildArtifactSha256!==m.buildArtifactSha256||v.archiveSha256!==cfg.archiveSha256)throw Error('native-target-provenance-mismatch');
   const text=fs.readFileSync(path.resolve(path.dirname(spec.migrationIndex),m.file),'utf8');if(S.hash(text)!==m.sourceSha256)throw Error('native-migration-source-mismatch');
   const maps=M.analyze(text,m).found.filter(m=>m.variable==='$fringetype');if(maps.length!==1)throw Error('native-fringe-map-not-unique');const context=C.enclosing(text,maps[0].offset),plan=await prepare(bundle,target,spec.sourceRoot);
   const original=await N.original(cfg.archive,{archiveSha256:v.archiveSha256,htmlSha256:v.buildArtifactSha256}),raw=passageRaw(original.bytes.toString('utf8')),maskReferences={};for(const f of Object.values(original.zip.files).filter(f=>!f.dir&&/^img\/clothes\/head\/.*mask.*\.png$/.test(f.name)))maskReferences[f.name]=(await f.async('nodebuffer')).toString('base64');
   const row={version:target,status:'running',context:{...context,block:undefined},transactions:plan.transactions};report.targets.push(row);save();
   const observed=await N.withHost({archive:cfg.archive,archiveSha256:v.archiveSha256,htmlSha256:v.buildArtifactSha256,build:spec.build,playwright:spec.playwright,output:path.join(output,'h'+ti)},async page=>{
    const decoded=await page.evaluate(raw=>new DOMParser().parseFromString(raw,'text/html').querySelector('tw-passagedata').textContent.replace(/\r\n/g,'\n'),raw);if(S.hash(decoded)!==m.sourceSha256)throw Error('native-archive-passage-differs');
    row.bootstrap=await N.startGame(page,!!original.zip.file('img/misc/banner.png'));save();
    await page.addScriptTag({content:fs.readFileSync(path.join(__dirname,'native-alias-probe.cjs'),'utf8')});
    const hostCatalog={...base,components:bundle.components,edges:[],evidence:[]};
    const result=await page.evaluate(args=>DBMNativeAliasProbe.observe(args),{version:target,context,cases:plan.cases,hostCatalog,maskReferences});row.observationBeforeHostCheck=result;save();return result;
   });
   for(const dependency of new Map(observed.result.controls.flatMap(c=>c.dependencies).map(d=>[d.path,d])).values()){const f=original.zip.file(dependency.path);if(!f||S.hash(await f.async('nodebuffer'))!==dependency.referenceEncodedSha256)throw Error('native-original-dependency-mismatch');}
   checkResult(plan,observed.result);Object.assign(row,{status:'passed-scoped-native-observations',hostReceipt:observed.receipt,result:observed.result});delete row.observationBeforeHostCheck;save();console.log(JSON.stringify({version:target,cases:plan.cases.length,controls:observed.result.controls.length,states:observed.result.states,guardStates:observed.result.guards.length}));
  }
  for(const f of inputLedger)if(S.hash(fs.readFileSync(f.path))!==f.sha256)throw Error('native-verification-input-changed');if(S.hash(implementation())!==S.hash(impl))throw Error('native-verifier-changed-during-run');
  if(S.hash(A.compile(Object.fromEntries(['sourceIndex','migrationIndex','catalogFile','consumerAuditFile','assetChain'].map(k=>[k,spec[k]]))))!==S.hash(bundle))throw Error('native-source-inputs-changed-during-run');
  if(spec.sourceRoot)for(const t of report.targets)for(const c of t.transactions.filter(c=>c.variant.kind==='private-artwork'))if(byteHash(fs.readFileSync(path.resolve(spec.sourceRoot,c.sourcePath)))!==c.originalSha256)throw Error('native-private-artwork-changed-during-run');
  report.status='passed-scoped-native-observations';save();fresh.set(report,S.hash(report));return report;
 }catch(e){report.status='failed';report.error=String(e.stack||e);save();throw e;}
}
function isFresh(report){return !!report&&typeof report==='object'&&fresh.has(report)&&fresh.get(report)===S.hash(report);}
module.exports={verify,prepare,checkResult,routeReceipt,artwork,passageRaw,implementation,isFresh};
if(require.main===module){const args=process.argv.slice(2);if(args.length!==4||args[0]!=='--manifest'||args[2]!=='--output')throw Error('Usage: --manifest private.json --output new-directory');const f=path.resolve(args[1]),spec=read(f);for(const key of ['bundle','sourceIndex','migrationIndex','catalogFile','consumerAuditFile','assetChain','scanConfig','build','playwright','sourceRoot'])if(spec[key])spec[key]=path.resolve(path.dirname(f),spec[key]);verify(spec,path.resolve(args[3])).catch(e=>{console.error(e);process.exitCode=1;});}
