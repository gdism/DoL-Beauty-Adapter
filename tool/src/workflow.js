/* Loaded/imported inventory -> immutable originals -> version candidates -> independent results. */
(function(root,factory){const node=typeof module==='object'&&module.exports;const api=factory(node?require('./engine.js'):root.DBMEngine,node?require('./version-chain.js'):root.DBMVersionChain,node?require('./sources.js'):root.DBMSources,node?require('./delivery-catalogs.js'):root.DBMDeliveryCatalogs);if(node)module.exports=api;else root.DBMWorkflow=api;})(globalThis,(E,V,S,R)=>{
'use strict';
const abort=signal=>{if(signal?.aborted)throw new DOMException('取消','AbortError');};
const clean=value=>JSON.parse(JSON.stringify(value));
function create({workspace,catalogs=[],deliveryRegistry,inspect,Zip,getFingerprint,getHostContext,getTargetVersion,getTargetBuilds,recognizeImageExport,maxAssetBytes=32*1024*1024,maxTotalBytes=512*1024*1024}={}){
 if(!workspace||typeof inspect!=='function')throw Error('workspace-and-decoder-required');
 const delivery=R.create(deliveryRegistry);
 const chains=new Map(catalogs.map(c=>[c.id,V.create(c)]));if(chains.size!==catalogs.length)throw Error('duplicate-catalog');
 async function identifyTree(tree,catalogId){
  const chain=chains.get(catalogId);if(!chain)throw Error('catalog-not-registered');
  const known=new Set([...chain.catalog.components,...delivery.registry.entries.flatMap(e=>e.catalog.components)].flatMap(c=>Object.values(c.contracts).flatMap(v=>Object.values(v.slots).map(s=>s.path)))),assets=[],issues=[];
  for(const [path,bytes]of tree.files){let dimensions=null;if(known.has(path))try{dimensions=await inspect(new Uint8Array(bytes),path);}catch(e){issues.push({path,code:'layout-unverified',reason:String(e)});}assets.push({path,dimensions});}
  const report=chain.identify(assets),sourceVersions=new Map(delivery.registry.nodes.map(n=>[n.id,n.version]));
  for(const extra of delivery.identify(assets))for(const c of extra.components)report.components.push({...c,catalogId:extra.catalogId,buildCandidates:c.candidates,candidates:[...new Set(c.candidates.map(v=>sourceVersions.get(v)||v))]});
  const accounted=new Set(report.components.flatMap(c=>c.paths));report.uncovered=assets.filter(a=>!accounted.has(a.path)).map(a=>a.path);
  const present=report.components.filter(c=>c.paths.length);let candidates=present.length?[...new Set([...chain.catalog.versions,...sourceVersions.values()])]:[];
  for(const c of present)candidates=candidates.filter(v=>c.candidates.includes(v));
  const status=!present.length?'unknown':issues.length||present.some(c=>c.status==='layout-unverified')?'layout-unverified':!candidates.length?'mixed-or-unsupported':report.uncovered.length?'partially-identified':candidates.length===1?'identified':'compatible-candidates';
  return {catalogId,catalogHash:await E.hash(JSON.stringify(chain.catalog)),status,candidates,components:report.components,uncovered:report.uncovered,issues,hostVersionInferred:false,scope:'catalogued components; package and current host versions are not source evidence'};
 }
 async function identify(sourceId,{catalogId,signal}={}){abort(signal);const {tree}=await workspace.readSource(sourceId),result=await identifyTree(tree,catalogId);abort(signal);return result;}
 async function captureInventory(inventory,{signal,onProgress=()=>{},fingerprint,verifyFingerprint=false}={}){
  const pending=new Map(),prepared=[],failures=[],captured=[];let total=0,done=0;
  for(const source of inventory){if(!source?.sourceId||pending.has(source.sourceId))throw Error('duplicate-or-missing-source-id');pending.set(source.sourceId,source);}
  // Resolve real parent IDs before reading or publishing anything; never infer hierarchy from names.
  for(const s of inventory){const seen=new Set([s.sourceId]);let p=s.parentSourceId;while(p!==undefined&&p!==null){if(!pending.has(p)||seen.has(p))throw Error('invalid-inventory-parent');seen.add(p);p=pending.get(p).parentSourceId;}}
  for(const s of inventory){
   abort(signal);const tree=new E.Tree(),issues=clean(s.issues||[]),excluded=[];let failed=false;
   for(const asset of s.assets.values()){
    abort(signal);const path=asset.logicalPath;
    if(!path?.startsWith('img/')){excluded.push(path||null);if(asset.declared||asset.registered){issues.push({path:path||null,code:'logical-path-outside-img'});failed=true;}continue;}
    try{S.safe(path);if(tree.files.has(path))throw Error('duplicate-logical-path');const bytes=new Uint8Array(await asset.read());abort(signal);if(bytes.length>maxAssetBytes)throw Error('asset-byte-limit');total+=bytes.length;if(total>maxTotalBytes)throw Error('total-byte-limit');tree.set(path,bytes);
     if(asset.runtimeRead){const actual=new Uint8Array(await asset.runtimeRead());abort(signal);if(await E.hash(actual)!==await E.hash(bytes))issues.push({path,code:'runtime-archive-mismatch'});}
    }catch(e){abort(signal);if(total>maxTotalBytes)throw e;failed=true;issues.push({path,code:'asset-read-failed',reason:String(e)});}
    await onProgress({phase:'read',sourceId:s.sourceId,path,done:++done});if(done%16===0)await new Promise(r=>setTimeout(r,0));
   }
   const folded=new Map();for(const path of tree.files.keys()){const key=path.toLowerCase();if(folded.has(key))issues.push({code:'case-collision',paths:[folded.get(key),path]});else folded.set(key,path);}
   if(failed||(!tree.files.size&&!s.container)){failures.push({sourceId:s.sourceId,name:s.name,issues:issues.length?issues:[{code:'empty-img-source'}]});continue;}
   const identification=[];if(tree.files.size)for(const catalogId of chains.keys())identification.push(await identifyTree(tree,catalogId));
   prepared.push({id:s.sourceId,name:s.name,kind:s.kind,parentId:s.parentSourceId||null,container:!!s.container,tree,...(fingerprint===undefined?{}:{fingerprint}),metadata:clean({originId:s.sourceId,priorDeliveryReport:s.priorDeliveryReport||null,modName:s.modName||null,type:s.type||null,version:s.version||null,nonImageDependencies:s.nonImageDependencies||[],issues,excludedOutsideImg:excluded,identification,...(s.recognizedImageExport?{recognizedImageExport:s.recognizedImageExport}:{})})});
  }
  abort(signal);if(verifyFingerprint&&getFingerprint&&fingerprint!==await getFingerprint())throw Error('upstream-changed-during-read');
  // Parent-first publication. Each source is atomic; a batch receipt explicitly lists failures.
  while(prepared.length){const index=prepared.findIndex(s=>s.parentId===null||captured.some(c=>c.source.id===s.parentId));if(index<0){for(const s of prepared)failures.push({sourceId:s.id,name:s.name,issues:[{code:'parent-not-captured'}]});break;}
   const [source]=prepared.splice(index,1);abort(signal);try{captured.push(await workspace.captureSource(source,{signal}));}catch(e){abort(signal);failures.push({sourceId:source.id,name:source.name,issues:[{code:'source-not-saved',reason:String(e)}]});}
  }
  return {status:failures.length?(captured.length?'partial':'blocked'):'captured',captured:captured.map(c=>({sourceId:c.source.id,revisionId:c.revision.id,container:c.source.container,files:c.revision.manifest.length})),failures,totalBytes:total};
 }
 async function captureLoaded(options={}){if(!getHostContext||!getFingerprint)throw Error('host-context-required');const fingerprint=await getFingerprint(),inventory=await S.host({...getHostContext(),completeImg:true,hierarchy:true});return captureInventory(inventory,{...options,fingerprint,verifyFingerprint:true});}
 async function importDirectory(files,{name,...options}={}){const inventory=await S.importDirectory(files,{name,completeImg:true});return captureInventory(inventory,options);}
 async function importZip(bytes,{name,rootPrefix='',...options}={}){
  const inventory=await S.importZip(bytes,{Zip,name,rootPrefix,completeImg:true,hierarchy:true});
  // Imported reports are provenance, never compatibility authority or executable instructions.
  const reportFile=(await Zip.loadAsync(bytes)).file(rootPrefix+'beauty-report.json');
  if(reportFile&&reportFile._data?.uncompressedSize<=16*1024*1024){try{const raw=await reportFile.async('uint8array');if(raw.length<=16*1024*1024){const report=JSON.parse(new TextDecoder().decode(raw));for(const source of inventory)source.priorDeliveryReport={origin:'untrusted-imported-report',report};}}catch{ /* Malformed metadata never blocks otherwise readable images. */ }}
  if(!rootPrefix&&typeof recognizeImageExport==='function'){
   const proof=await recognizeImageExport(bytes);
   if(proof?.status==='recognized-image-wrapper'&&inventory.length===1&&inventory[0].modName===proof.name){
    const source=inventory[0],allowed=new Set(proof.wrapperPaths);source.nonImageDependencies=(source.nonImageDependencies||[]).filter(d=>!(['scriptFileList','scriptFileList_inject_early'].includes(d.field)&&allowed.has(d.path)));source.recognizedImageExport=clean(proof);
   }
  }
  return captureInventory(inventory,options);
 }
 async function prepareSelected({sourceIds,catalogId,to,from},{signal,onProgress}={}){
  if(!Array.isArray(sourceIds)||!sourceIds.length||new Set(sourceIds).size!==sourceIds.length)throw Error('unique-source-selection-required');if(!chains.has(catalogId))throw Error('catalog-not-registered');if(to===undefined)to=await getTargetVersion?.();if(!chains.get(catalogId).catalog.versions.includes(to))throw Error('unknown-target-version');
  const listing=await workspace.list(),selected=new Set(sourceIds);if(sourceIds.some(id=>!listing.sources.some(s=>s.id===id)))throw Error('selected-source-not-found');
  let changed=true;while(changed){changed=false;for(const s of listing.sources)if(selected.has(s.parentId)&&!selected.has(s.id)){selected.add(s.id);changed=true;}}
  const results=[],failures=[],containers=[];for(const source of listing.sources.filter(s=>selected.has(s.id))){
   abort(signal);if(source.container){containers.push(source.id);continue;}
   // Source observations and code dependencies are warnings, not a blanket image ban.
   try{const upstreamFingerprint=getFingerprint?await getFingerprint():undefined;const r=await workspace.prepareResult({sourceId:source.id,catalogId,to,from,allowUnverified:true,...(getTargetBuilds?{targetBuilds:await getTargetBuilds()}:{}),...(upstreamFingerprint===undefined?{}:{upstreamFingerprint})},{signal,onProgress});const current=getFingerprint?await getFingerprint():undefined;results.push((await workspace.readResult(r.id,{upstreamFingerprint:current})).result);}catch(e){abort(signal);failures.push({sourceId:source.id,code:'conversion-not-prepared',reason:String(e)});}
  }
  return {status:!results.length?'blocked':failures.length||results.some(r=>r.report.status==='partial'||r.stale)?'partial':'prepared-catalogued-scope',results,failures,containers,readyToApply:false};
 }
 return {captureInventory,captureLoaded,importDirectory,importZip,identify,prepareSelected};
}
return {create};
});
