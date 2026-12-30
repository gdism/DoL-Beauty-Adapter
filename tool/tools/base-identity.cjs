/* Fixed source/static identity verifier. Fresh process receipts, not stored claims. */
'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto'),cp=require('child_process'),Zip=require('../vendor/jszip/jszip.min.js'),PNG=require('../vendor/pngjs/browser.js').PNG,E=require('../src/engine.js'),V=require('../src/version-chain.js'),VC=require('../src/version-contracts.js'),compiler=require('./certify-source.cjs');
const T=require('./native-png-reference.cjs');
const normalize=v=>Array.isArray(v)?v.map(normalize):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,normalize(v[k])])):v;
const canonical=v=>JSON.stringify(normalize(v)),hash=v=>crypto.createHash('sha256').update(typeof v==='string'||Buffer.isBuffer(v)||v instanceof Uint8Array?v:canonical(v)).digest('hex');
const codec=E.pngCodec(PNG),fresh=new WeakMap(),FILES=['tools/base-identity.cjs','tools/base-identity.py','tools/certify-source.cjs','tools/source-contracts.cjs','tools/frame-contracts.cjs','tools/consumer-references.cjs','tools/return-shapes.cjs','tools/factory-contracts.cjs','tools/renderer-protocol.cjs','vendor/acorn/acorn.js','src/engine.js','src/version-chain.js','src/version-contracts.js','vendor/pngjs/browser.js','vendor/jszip/jszip.min.js'];
FILES.push('tools/native-png-reference.cjs');
const implementation=()=>Object.fromEntries(FILES.map(n=>[n,hash(fs.readFileSync(path.resolve(__dirname,'..',n)))]));
function validContract(contract){
 return !!contract&&typeof contract==='object'&&!Array.isArray(contract)&&!!contract.slots&&typeof contract.slots==='object'&&!Array.isArray(contract.slots)&&Object.keys(contract.slots).length>0&&Array.isArray(contract.roles)&&contract.roles.length>0&&contract.roles.every(r=>!!r&&typeof r==='object'&&!Array.isArray(r)&&typeof r.id==='string'&&r.id.length>0);
}
function normalizeContract(contract){
 if(!validContract(contract)||new Set(contract.roles.map(r=>r.id)).size!==contract.roles.length)return null;
 // Unique consumers of one physical slot, never renderer layer or frame order.
 return {...contract,roles:[...contract.roles].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)};
}
function compareContracts(a,b){
 if(!validContract(a)||!validContract(b))return null;
 // Exact equality also preserves repeated IDs used by distinct branch bindings.
 if(canonical(a)===canonical(b))return {mode:'exact-contract',contract:a};
 const x=normalizeContract(a),y=normalizeContract(b);
 return x!==null&&y!==null&&canonical(x)===canonical(y)?{mode:'unique-consumer-role-set',contract:x}:null;
}
function equivalentContracts(a,b){return compareContracts(a,b)!==null;}
function below(root,name){if(typeof name!=='string'||path.isAbsolute(name)||name.split(/[\\/]/).includes('..'))throw Error('base-identity-reference-unsafe');const file=path.resolve(root,name);if(!file.startsWith(root+path.sep)||fs.lstatSync(file).isSymbolicLink())throw Error('base-identity-reference-unsafe');return file;}
function select(catalog,pair,source,target){
 const components=new Map(catalog.components.map(c=>[c.id,c])),a=new Map(source.inventory.files.map(x=>[x.path,x])),b=new Map(target.inventory.files.map(x=>[x.path,x])),ambiguous=new Set([...source.inventory.caseAmbiguousFiles,...target.inventory.caseAmbiguousFiles]);
 const selected=[],gaps=[];
 for(const edge of catalog.edges.filter(e=>e.from===pair.from&&e.to===pair.to)){
  const component=components.get(edge.component),from=component.contracts[edge.from],to=component.contracts[edge.to];let reason;
  if(!pair.baseSnapshotIdentical)reason='base-snapshot-not-identical';else if(edge.operation!=='preserve-layout'||!equivalentContracts(from,to))reason='identity-consumer-set-contract-required';
  else if(Object.values(from.slots).some(s=>ambiguous.has(s.path)))reason='case-ambiguous-original-path';
  else if(Object.values(from.slots).some(s=>!a.has(s.path)||!b.has(s.path)||a.get(s.path).sha256!==b.get(s.path).sha256))reason='original-asset-not-identical';
  if(reason)gaps.push({edgeId:edge.id,reason});else selected.push({edge,component,files:Object.values(from.slots).map(s=>a.get(s.path))});
 }
 return {selected,gaps};
}
async function templateControls(catalog,component,edge){
 const slots=component.contracts[edge.from].slots;if(Object.keys(slots).length!==1)throw Error('base-identity-template-single-slot-required');const slot=Object.values(slots)[0],layouts=V.matchingLayouts(slot,slot),dimensions=new Map();
 for(const l of layouts){dimensions.set(l.width+':'+l.height,{width:l.width,height:l.height});if(slot.scaling==='model-height')for(const scale of [.5,2])if(Number.isInteger(l.width*scale)&&Number.isInteger(l.height*scale)&&l.width*l.height*scale*scale<=4*1024*1024)dimensions.set(l.width*scale+':'+l.height*scale,{width:l.width*scale,height:l.height*scale});}
 if(!dimensions.size)throw Error('base-identity-template-layout-required');
 const sub={...catalog,versions:[edge.from,edge.to],components:[{...component,contracts:{[edge.from]:component.contracts[edge.from],[edge.to]:component.contracts[edge.to]}}],edges:[edge]},chain=V.create(sub),controls=[];
 for(const d of dimensions.values())for(const seed of [17,203]){
  if(d.width*d.height>4*1024*1024)throw Error('base-identity-template-pixel-budget');const data=new Uint8Array(d.width*d.height*4);for(let i=0;i<data.length;i+=4){data[i]=(i+seed)%256;data[i+1]=(i/4+3*seed)%256;data[i+2]=255-seed;data[i+3]=(i/4)%5?255:0;}
  const bytes=codec.encode({...d,data}),tree=new E.Tree([[slot.path,bytes],['img/__dbm_control__/note.txt',new Uint8Array([0,1,255])]],['img/__dbm_empty__']),original=await E.treeHash(tree),dirs=canonical([...tree.dirs].sort()),inspect=b=>VC.inspectPNG(b,codec);
  const forward=await chain.convert(tree,{from:edge.from,to:edge.to,components:[component.id],inspect}),reverse=await chain.convert(forward.tree,{from:edge.to,to:edge.from,components:[component.id],inspect}),restored=await V.restoreBackup(forward.backup);
  for(const result of [forward.tree,reverse.tree,restored])if(await E.treeHash(result)!==original||canonical([...result.dirs].sort())!==dirs||hash(result.files.get(slot.path))!==hash(bytes))throw Error('base-identity-template-byte-or-directory-mismatch');
  if(await E.treeHash(tree)!==original||forward.report.readyToApply!==false||forward.report.journal.length!==1||reverse.report.journal.length!==1)throw Error('base-identity-template-transaction-mismatch');
  controls.push({seed,...d,inputSha256:hash(bytes),forwardSha256:hash(forward.tree.files.get(slot.path)),reverseSha256:hash(reverse.tree.files.get(slot.path)),backupRestored:true,unknownFileAndEmptyDirectoryPreserved:true,scope:'synthetic byte/backup controls; no native renderer or full-pack claim'});
 }
 return controls;
}
async function verify(specFile,output){
 specFile=path.resolve(specFile);output=path.resolve(output);if(fs.existsSync(output))throw Error('base-identity-output-exists');const ledger=new Map(),track=file=>{file=path.resolve(file);if(fs.lstatSync(file).isSymbolicLink())throw Error('base-identity-input-link');const bytes=fs.readFileSync(file),sha256=hash(bytes);if(ledger.has(file)&&ledger.get(file)!==sha256)throw Error('base-identity-input-changed');ledger.set(file,sha256);return {file,bytes,sha256};},raw=track(specFile),spec=JSON.parse(raw.bytes),root=path.dirname(specFile);
 for(const key of ['sourceIndex','scanConfig','auditChain','catalogFile'])if(typeof spec[key]!=='string')throw Error('base-identity-input-required:'+key);for(const key of Object.keys(spec))if(!['sourceIndex','scanConfig','auditChain','catalogFile','pairs','nativeOriginalTrailers','playwright'].includes(key))throw Error('base-identity-unknown-input:'+key);
 if(spec.nativeOriginalTrailers!==undefined&&typeof spec.nativeOriginalTrailers!=='boolean')throw Error('base-identity-native-reference-flag-required');if(spec.nativeOriginalTrailers===true&&typeof spec.playwright!=='string')throw Error('base-identity-native-reference-runtime-required');
 const source=track(path.resolve(root,spec.sourceIndex)),index=JSON.parse(source.bytes),scan=track(path.resolve(root,spec.scanConfig)),cfg=JSON.parse(scan.bytes),asset=track(path.resolve(root,spec.auditChain)),catalogInput=track(path.resolve(root,spec.catalogFile)),catalog=JSON.parse(catalogInput.bytes);V.validate(catalog);
 const impl=implementation(),report={kind:'fresh-base-identity-static-scopes',status:'running',implementation:impl,candidateSha256:catalogInput.sha256,sourceIndexSha256:source.sha256,nativeOriginalTrailers:spec.nativeOriginalTrailers===true,baseSnapshotReport:null,proofs:[],gaps:[],imageGaps:[],templateFamilies:[],defaultAdmissionChanged:false};fs.mkdirSync(output);const save=()=>fs.writeFileSync(path.join(output,'static-identity.json'),JSON.stringify(report,null,2)+'\n');save();let referenceSession=null;
 try{
  const stdout=cp.execFileSync('python',['-B',path.join(__dirname,'base-identity.py'),'--spec',specFile,'--output',path.join(output,'base')],{encoding:'utf8',maxBuffer:2*1024*1024});fs.writeFileSync(path.join(output,'base-execution.txt'),stdout,{flag:'wx'});const final=JSON.parse(stdout.trim().split(/\r?\n/).at(-1)),baseFile=path.join(output,'base/base-identity.json'),baseBytes=fs.readFileSync(baseFile),base=JSON.parse(baseBytes);
  if(final.reportSha256!==hash(baseBytes)||base.status!=='passed-base-snapshot-comparison'||base.implementationSha256!==impl['tools/base-identity.py'])throw Error('base-identity-fresh-process-receipt-mismatch');report.baseSnapshotReport={sha256:hash(baseBytes),pairs:base.pairs,scope:base.scope};
  for(const input of base.inputLedger)if(track(input.path).sha256!==input.sha256)throw Error('base-identity-python-input-mismatch');
  const sourceRoot=path.dirname(source.file),assetRoot=path.dirname(asset.file);for(const v of index.versions){for(const m of v.modules)if(track(below(sourceRoot,m.file)).sha256!==m.sha256)throw Error('base-identity-source-module-mismatch');track(below(assetRoot,v.id+'.manifest.json'));}track(path.join(assetRoot,'image-features.json'));
  const replay=compiler.compile({sourceIndex:source.file,auditChain:asset.file});if(canonical(replay.catalog)!==canonical(catalog))throw Error('base-identity-catalog-replay-mismatch');report.sourceReplay={status:'source-replay-equal-not-all-promoted',catalogSha256:catalogInput.sha256,compilerSummary:replay.summary};save();
  const snapshots=new Map();for(const v of base.versions){const file=below(path.join(output,'base'),v.manifest),bytes=fs.readFileSync(file);if(hash(bytes)!==v.manifestSha256)throw Error('base-identity-snapshot-manifest-mismatch');const snapshot=JSON.parse(bytes);if(snapshot.version!==v.version||snapshot.inventory.inventorySha256!==v.inventorySha256)throw Error('base-identity-snapshot-version-mismatch');snapshots.set(v.version,snapshot);}
  const families=new Map(),inspections=new Map();
  for(const pair of base.pairs){const sourceSnapshot=snapshots.get(pair.from),targetSnapshot=snapshots.get(pair.to);if(!sourceSnapshot||!targetSnapshot)throw Error('base-identity-pair-snapshot-missing');const selection=select(catalog,pair,sourceSnapshot,targetSnapshot);report.gaps.push(...selection.gaps);if(!selection.selected.length)continue;
   const version=index.versions.find(v=>v.id===pair.from),config=cfg.versions.find(v=>v.id===pair.from),archive=track(path.resolve(path.dirname(scan.file),config.archive));if(archive.sha256!==version.archiveSha256)throw Error('base-identity-inspection-archive-mismatch');const zip=await Zip.loadAsync(archive.bytes);
   for(const item of selection.selected){const slot=Object.values(item.component.contracts[pair.from].slots)[0];if(Object.keys(item.component.contracts[pair.from].slots).length!==1){report.gaps.push({edgeId:item.edge.id,reason:'single-slot-template-only'});continue;}const key=pair.from+'\0'+slot.path;let inspection=inspections.get(key);
    if(!inspection){let bytes;try{const file=zip.file(slot.path);if(!file)throw Error('original-img-member-missing');bytes=await file.async('nodebuffer');if(hash(bytes)!==item.files[0].sha256)throw Error('original-img-hash-mismatch');inspection={status:'decoded',sha256:hash(bytes),...VC.inspectPNG(bytes,codec),referencePolicy:'strict-original-png'};}catch(e){
      inspection={status:'unresolved',reason:e.message};
      if(bytes&&spec.nativeOriginalTrailers===true&&e.message==='incomplete-or-trailing-png'){
       let primary;try{primary=T.primary(bytes);}catch(error){inspection.nativeReferenceReason=error.message;}
       if(primary){if(!referenceSession){const runtime=path.resolve(root,spec.playwright);track(path.join(runtime,'package.json'));track(require.resolve(runtime));referenceSession=await T.open({playwright:runtime,output:path.join(output,'nr')});}
        try{const nativeReference=await referenceSession.observe(bytes,{version:pair.from,path:slot.path,expectedSha256:item.files[0].sha256});if(!T.isFresh(nativeReference))throw Error('fresh-source-png-reference-required');inspection={status:'decoded',sha256:hash(bytes),...primary.dimensions,referencePolicy:'native-original-primary-with-opaque-trailer',strictOriginalInspectionError:e.message,nativeReference};}catch(error){inspection.nativeReferenceReason=error.message;}
       }
      }
      if(inspection.status!=='decoded')report.imageGaps.push({version:pair.from,path:slot.path,...inspection});
     }inspections.set(key,inspection);}
    if(inspection.status!=='decoded'||inspection.width!==slot.width||inspection.height!==slot.height||inspection.format!==slot.format||inspection.animated!==slot.animated){report.gaps.push({edgeId:item.edge.id,reason:'fresh-original-layout-unverified'});continue;}
    const familySlot={...slot};delete familySlot.path;const familyId=hash(familySlot);if(!families.has(familyId)){const controls=await templateControls(catalog,item.component,item.edge),family={id:familyId,slot:familySlot,controls,template:{id:'same-base-identity-preserve-layout',version:2,contractComparison:'exact-or-unique-consumer-role-set-v1',executorBindings:Object.fromEntries(['src/engine.js','src/version-chain.js','src/version-contracts.js'].map(k=>[k,impl[k]])),scope:'equal endpoint contracts modulo unique consumer-record order only; preserve supplied bytes, other files and directories; never changes renderer layer/frame/operation order or claims image repair'}};families.set(familyId,family);report.templateFamilies.push(family);}
    const before=item.component.contracts[pair.from],after=item.component.contracts[pair.to];
    report.proofs.push({ruleId:item.edge.id,edgeSha256:hash(item.edge),component:item.component.id,from:pair.from,to:pair.to,contractSha256:hash(before),targetContractSha256:hash(after),contractComparison:compareContracts(before,after).mode,comparisonContractSha256:hash(compareContracts(before,after).contract),consumerRoleOrder:{from:before.roles.map(r=>r.id),to:after.roles.map(r=>r.id)},templateFamily:familyId,originalAsset:{path:slot.path,...inspection},baseHtmlSha256:sourceSnapshot.core.normalizedHtmlSha256,baseImgInventorySha256:sourceSnapshot.inventory.inventorySha256,embeddedModsIdentical:pair.sameEmbeddedModList,scope:'conditional original base asset-protocol identity, including every original base HTML byte except the one excluded embedded-mod data array; no active-mod or beauty/full-pack acceptance',preconditions:['actual imported image must satisfy the source schema and existing strict player-input parser; source-reference trailer observations do not admit player trailers; original art hashes are provenance, never an artist whitelist','live renderer/loaders/paths/layout dependencies must retain the declared original base protocol; excluded embedded mods and arbitrary runtime overrides are unverified','case-exact source/target slot is not affected by original case collisions; full imported namespace and overlay priority require separate checks'],defaultAdmissionChanged:false});
   }save();
  }
  if(referenceSession){report.nativeOriginalReferenceReceipt=await referenceSession.close();if(report.nativeOriginalReferenceReceipt.status!=='completed-recorded-source-png-references'||report.nativeOriginalReferenceReceipt.pageErrors)throw Error('source-png-reference-session-incomplete');}
  for(const [file,digest]of ledger)if(hash(fs.readFileSync(file))!==digest)throw Error('base-identity-input-changed');if(canonical(implementation())!==canonical(impl))throw Error('base-identity-implementation-changed');report.inputLedger=[...ledger].map(([file,sha256])=>({kind:'base-identity-input',path:file,sha256}));report.status='passed-scoped-base-identity-static';report.summary={baseVersions:base.versions.length,identicalBoundaries:base.pairs.filter(p=>p.baseSnapshotIdentical).length,provenRules:report.proofs.length,ruleGaps:report.gaps.length,decodedOriginalAssets:[...inspections.values()].filter(x=>x.status==='decoded').length,nativeOriginalPngReferences:report.nativeOriginalReferenceReceipt?.observations||0,imageGaps:report.imageGaps.length,templateFamilies:families.size,syntheticControls:report.templateFamilies.reduce((n,f)=>n+f.controls.length,0)};save();fresh.set(report,hash(report));return report;
 }catch(error){report.status='failed';report.error=String(error.stack||error);save();throw error;}finally{await referenceSession?.close();}
}
function isFresh(report){const value=report&&fresh.get(report);return typeof value==='string'&&value===hash(report);}
module.exports={verify,isFresh,select,templateControls,implementation,hash,canonical,normalizeContract,compareContracts,equivalentContracts};
if(require.main===module){const args=process.argv.slice(2);if(args.length!==4||args[0]!=='--spec'||args[2]!=='--output')throw Error('usage: --spec spec.json --output new-directory');verify(args[1],args[3]).then(r=>console.log(JSON.stringify(r.summary))).catch(e=>{console.error(e);process.exitCode=1;});}
