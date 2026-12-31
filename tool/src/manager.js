/* DoL Beauty Manager: runtime prototype. Support is defined by tested profiles. */
(() => {
'use strict';
if (window.DoLBeautyManager) return;
if(window.DoLBeautyAdapter){console.error('请禁用旧版 DoLBeautyAdapter 后重载');return;}
const OWNER='DoLBeautyManager', TYPE='DoLBeautyManager/managed', VERSION='0.3.0';
const api=window.DoLBeautyManager=window.DoLBeautyAdapter={version:VERSION,status:'starting',events:[],openCount:0};
const record=(event,data={})=>api.events.push({time:new Date().toISOString(),event,...data});
const sha=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof value==='string'?new TextEncoder().encode(value):value))).map(x=>x.toString(16).padStart(2,'0')).join('');
const safePath=p=>{if(typeof p!=='string'||!p||p.includes('\\')||p.startsWith('/')||p.includes(':')||p.split('/').some(x=>!x||x==='.'||x==='..'))throw Error('不安全或歧义路径：'+p);return p;};
const bytesURL=(bytes,mime='image/png')=>{let s='';for(let i=0;i<bytes.length;i+=32768)s+=String.fromCharCode(...bytes.subarray(i,i+32768));return 'data:'+mime+';base64,'+btoa(s);};
const mime=b=>b[0]===71?'image/gif':b[0]===255?'image/jpeg':b[0]===82?'image/webp':b[0]===66?'image/bmp':b[0]===60?'image/svg+xml':'image/png';
const db=()=>new Promise((resolve,reject)=>{const r=indexedDB.open('DoLBeautyManagerSession-v3',1);r.onupgradeneeded=()=>r.result.createObjectStore('state');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('数据库升级被其他页面阻止'));});
async function store(mode,value,key='committed'){const d=await db();try{return await new Promise((resolve,reject)=>{const t=d.transaction('state',mode==='get'?'readonly':'readwrite'),s=t.objectStore('state');const r=mode==='get'?s.get(key):mode==='clear'?s.delete(key):s.put(value,key);let result;r.onsuccess=()=>result=r.result;t.oncomplete=()=>resolve(result);t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error||Error('存储事务取消'));});}finally{d.close();}}
let backend,bsa,own,before=null,committed=null,busy=false;
const upstream=()=>bsa.getTypeOrder().filter(t=>t.modRef.name!==OWNER);
async function fingerprint(){
 const canonical=t=>t.modRef.mod?.name||t.modRef.name;
 const used=(bsa.typeOrderUsed||[]).filter(t=>t.modRef.name!==OWNER);
 const mods=modUtils.getModListNameNoAlias().filter(n=>n!==OWNER).map(n=>{const m=modUtils.getMod(n),z=modUtils.getModZip(n);return [n,m?.version||m?.bootJson?.version,String(z?.modZipReaderHash||'unknown')];});
 return sha(JSON.stringify({schema:3,modelContracts:typeof Renderer==='object'?Object.entries(Renderer.CanvasModels||{}).map(([name,m])=>[name,m.width,m.height,m.frames,m.scale,String(m.preprocess),String(m.defaultOptions),Object.entries(m.layers||{}).map(([n,l])=>[n,Object.entries(l).filter(([k,v])=>typeof v==='function'||['src','scale','width','height','dx','dy','z','animation'].includes(k)).map(([k,v])=>[k,typeof v==='function'?String(v):v])])]):null,rules:window.DBMConfig?.ruleCatalogHash||'no-certified-rules',deliveryCatalogs:window.DBMConfig?.deliveryCatalogHash||null,applicationPolicy:window.DBMConfig?.applicationPolicyHash||'no-workspace-policy',mods,used:used.map(t=>[t.type,canonical(t)]),providers:backend.upstreamProviders(),renderer:typeof Renderer==='object'?['composeLayers','invalidateLayerCaches'].map(k=>String(Renderer[k])):null}));
}
async function refresh(paths){
 backend.publish();const changed=new Set(paths);
 if(window.Renderer){for(const p of changed){delete Renderer.ImageCaches?.[p];delete Renderer.ImageErrors?.[p];}
 const caches=Renderer.CanvasModelCaches||{};const models=new Set();
 const visit=(v,depth=0)=>{if(!v||typeof v!=='object'||depth>3)return;if(Array.isArray(v.layerList)&&typeof v.redraw==='function'){models.add(v);return;}for(const x of Object.values(v))visit(x,depth+1);};visit(caches);
 if(Renderer.lastModel)models.add(Renderer.lastModel);
 for(const model of models){if(model.layerList?.some(l=>changed.has(l.src)||(Array.isArray(l.masksrc)?l.masksrc:[l.masksrc]).some(m=>changed.has(typeof m==='string'?m:m?.path)))){Renderer.invalidateLayerCaches(model.layerList);model.redraw();}}
 Renderer.lastAnimation?.invalidateCaches?.();
 }
 for(const el of document.querySelectorAll('img')){const p=el.getAttribute('ml-src')||el.getAttribute('data-dbm-source')||el.getAttribute('src');if(!changed.has(p))continue;el.setAttribute('data-dbm-source',p);el.removeAttribute('data-dbm-replaced');el.removeAttribute('ml-src');el.removeAttribute('ml-replaced-src');el.setAttribute('src',p);}
 await window.modImgLoaderHooker?.replaceAllImageInHtmlElement(document.body);
 record('refresh',{paths:paths.length});
}
const checkCancelled=signal=>{if(signal?.aborted)throw new DOMException('取消','AbortError');};
async function prepare(input,{signal}={}){const items=[];const seen=new Set();for(const entry of input){checkCancelled(signal);const path=safePath(entry.path);if(!path.startsWith('img/'))throw Error('图片逻辑路径须以img/开头');if(seen.has(path))throw Error('重复路径：'+path);seen.add(path);const bytes=new Uint8Array(entry.bytes);if(!bytes.length)throw Error('空资源：'+path);const url=bytesURL(bytes,mime(bytes));await new Promise((res,rej)=>{const image=new Image();image.onload=res;image.onerror=()=>rej(Error('图片解码失败：'+path));image.src=url;});checkCancelled(signal);items.push({path,bytes,hash:await sha(bytes),url});}return items;}
function install(items){own.imgListRef.clear();for(const it of items)own.imgListRef.set(it.path,{path:it.path,realPath:it.path,getter:{invalid:false,getBase64Image:async()=>it.url,forceCache:async()=>{}}});bsa.typeOrderUsed=[own,...(bsa.typeOrderUsed||[]).filter(t=>t!==own)];}
async function exclusive(fn){if(busy)throw Error('已有操作进行中');busy=true;try{return await fn();}finally{busy=false;}}
async function applyInternal(input,metadata=null,{signal,expectedFingerprint,guard}={}){
 const items=await prepare(input,{signal});checkCancelled(signal);const fp=await fingerprint();const outputHash=await sha(JSON.stringify(items.map(x=>[x.path,x.hash]).sort()));
 if(expectedFingerprint!==undefined&&fp!==expectedFingerprint)throw Error('应用前上游组合已变化');
 if(guard)await guard();checkCancelled(signal);
 if(committed?.outputHash===outputHash&&committed?.fingerprint===fp&&JSON.stringify(committed.metadata)===JSON.stringify(metadata)){record('apply-noop');return {status:'unchanged',outputHash};}
 const old={entries:[...own.imgListRef.entries()],order:[...(bsa.typeOrderUsed||[])],before,committed};
 if(!before)before=(bsa.typeOrderUsed||[]).filter(t=>t!==own).map(t=>t.type);
 const previousSelection=old.committed?{metadata:old.committed.metadata,fingerprint:old.committed.fingerprint,outputHash:old.committed.outputHash,assets:old.committed.assets}:null;
 const state={schema:1,metadata,fingerprint:fp,outputHash,before,assets:items.map(({path,bytes,hash})=>({path,bytes,hash})),...(['workspace-results','library'].includes(metadata?.kind)?{previousSelection}:{})};
 try{checkCancelled(signal);install(items);await refresh([...new Set([...old.entries.map(x=>x[0]),...items.map(x=>x.path)])]);checkCancelled(signal);if(expectedFingerprint!==undefined&&await fingerprint()!==expectedFingerprint)throw Error('应用期间上游组合已变化');if(guard)await guard();if(metadata?.kind==='workspace-results'){await verifyWorkspaceDelivery(items,{signal});if(guard)await guard();if(expectedFingerprint!==undefined&&await fingerprint()!==expectedFingerprint)throw Error('图片验证期间上游组合已变化');}checkCancelled(signal);committed=state;}catch(e){own.imgListRef.clear();for(const [k,v]of old.entries)own.imgListRef.set(k,v);bsa.typeOrderUsed=old.order;before=old.before;committed=old.committed;await refresh([...new Set([...old.entries.map(x=>x[0]),...items.map(x=>x.path)])]);throw e;}
 let persisted=true;try{await store('put',state);}catch(e){persisted=false;record('storage-failed',{error:String(e)});}
 api.status=persisted?'applied-and-saved':'applied-session-only';record('apply',{outputHash,persisted,assets:items.length});return {status:api.status,outputHash,persisted};
}
api.apply=(input,metadata=null,options={})=>exclusive(()=>applyInternal(input,metadata,options));
async function undoInternal({signal}={}){
 checkCancelled(signal);const old={entries:[...own.imgListRef],order:[...bsa.typeOrderUsed],before,committed},upstreamChanged=committed&&await fingerprint()!==committed.fingerprint,paths=[...own.imgListRef.keys()];
 try{checkCancelled(signal);own.imgListRef.clear();const all=new Map(upstream().map(t=>[t.type,t]));if(before&&!upstreamChanged)bsa.typeOrderUsed=before.filter(t=>all.has(t)).map(t=>all.get(t));else bsa.typeOrderUsed=(bsa.typeOrderUsed||[]).filter(t=>t!==own);await refresh(paths);checkCancelled(signal);committed=null;before=null;}
 catch(e){own.imgListRef.clear();for(const [k,v]of old.entries)own.imgListRef.set(k,v);bsa.typeOrderUsed=old.order;before=old.before;committed=old.committed;await refresh(paths);throw e;}
 try{await store('clear');api.status='undone';}catch(e){api.status='undone-storage-failed';record('storage-failed',{error:String(e)});}record('undo');return api.status;
}
api.undo=options=>exclusive(()=>undoInternal(options));
api.clearCache=()=>exclusive(async()=>{
 if(committed)await undoInternal();
 // Clear stores transactionally per database, without waiting for other tabs to close.
 const d=await db();
 try{
  await new Promise((resolve,reject)=>{
   const tx=d.transaction('state','readwrite');
   tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('无法清理应用缓存'));
   tx.objectStore('state').clear();
  });
  api.importedSources=[];
 }finally{d.close();}
 decodedDeliveryAssets.clear();
});
async function restoreWorkspacePrevious(options={}){return exclusive(async()=>{
 if(!['workspace-results','library'].includes(committed?.metadata?.kind))throw Error('当前没有可回退的工作区应用');
 if(await fingerprint()!==committed.fingerprint)throw Error('上游组合已变化，无法安全恢复旧组合');
 const previous=committed.previousSelection;if(!previous)return {status:await undoInternal(options)};
 const items=await prepare(previous.assets,options);await verifyStoredSelection(previous,items);
 return applyInternal(previous.assets,previous.metadata,{...options,expectedFingerprint:previous.fingerprint});
});}
async function exportMod(state,{signal,onProgress,guard,stem}={}){
 checkCancelled(signal);
 if(!state)throw Error('没有已应用结果');if(state.metadata?.incomplete||state.metadata?.issues?.length)throw Error('当前只应用了独立验证组，来源问题未解决，不能导出完整组合');if(await fingerprint()!==state.fingerprint)throw Error('上游组合已变化，请重新检查后导出');
 if(guard)await guard();
 const entries=[],zip={file:(path,bytes)=>entries.push([path,bytes])},paths=state.assets.map(x=>x.path);
 const boot={name:stem||'DoLBeautyAdapterExport-'+state.outputHash.slice(0,12),version:'1.0.0',styleFileList:[],scriptFileList_inject_early:['export-bootstrap.js'],scriptFileList:['export-runtime.js'],tweeFileList:[],imgFileList:paths.filter(DBMDeliveryPlan.imagePath),additionFile:['beauty-report.json',...paths.filter(p=>!DBMDeliveryPlan.imagePath(p))],addonPlugin:[],dependenceInfo:[{modName:'ModLoader',version:'>=2.100.0'}]};
 const exportName=boot.name;
 const scripts=DBMResultExport.scripts(exportName,DBMHost.create.toString());zip.file('export-bootstrap.js',scripts.bootstrap);zip.file('export-runtime.js',scripts.runtime);
 zip.file('boot.json',JSON.stringify(boot,null,2));for(const a of state.assets)zip.file(a.path,a.bytes);
 zip.file('beauty-report.json',JSON.stringify({schema:1,scope:state.metadata?.scope||'explicit selected image set',repairReport:state.metadata||null,fingerprint:state.fingerprint,outputHash:state.outputHash,assets:state.assets.map(({path,hash})=>({path,hash})),unverified:['all game states','Android']},null,2));
 const bytes=await DBMArchive.generate(entries,{Zip:DBMZip,workerSource:DBMConfig.zipWorkerSource,signal,onProgress});checkCancelled(signal);if(await fingerprint()!==state.fingerprint)throw Error('导出期间上游组合已变化，请重新检查');if(guard)await guard();record('export',{bytes:bytes.length,assets:paths.length});return bytes;
}
api.exportZip=options=>exclusive(()=>exportMod(committed,options));
api.inspect=()=>({status:api.status,backend:backend.kind,managedPaths:[...own.imgListRef.keys()],using:bsa.getUsingTypeOrder(),before,outputHash:committed?.outputHash,workspaceManaged:['workspace-results','library'].includes(committed?.metadata?.kind),events:api.events});
api.savedSelection=()=>committed?.metadata?.selection;
api.saveImports=async sources=>{const data=sources.map(s=>({...s,assets:[...s.assets.values()].map(({read,runtimeRead,...a})=>a)}));await store('put',data,'imports');};
api.clearImports=()=>store('clear',null,'imports');
api.fingerprint=fingerprint;api.sha=sha;api.prepare=prepare;api.safePath=safePath;
api.identifyHost=()=>DBMProfiles.identify();
let workspace;
api.workspace=()=>workspace||(workspace=DBMWorkspace.create({features:DBMConfig.features,catalogs:DBMConfig.versionChains||[],deliveryRegistry:DBMConfig.deliveryRegistry,codec:DBMEngine.pngCodec(DBMPNG.PNG),inspect:bytes=>DBMVersionContracts.inspectPNG(bytes,DBMEngine.pngCodec(DBMPNG.PNG))}));
let workflow;
api.workflow=()=>workflow||(workflow=DBMWorkflow.create({workspace:api.workspace(),features:DBMConfig.features,catalogs:DBMConfig.versionChains||[],deliveryRegistry:DBMConfig.deliveryRegistry,inspect:bytes=>DBMVersionContracts.inspectPNG(bytes,DBMEngine.pngCodec(DBMPNG.PNG)),Zip:DBMZip,getFingerprint:()=>api.fingerprint(),getHostContext:()=>api.hostContext(),getTargetVersion:()=>DBMProfiles.usageTargetVersion(),getTargetBuilds:async()=>(await DBMProfiles.identify()).candidateBuilds||[],recognizeImageExport:bytes=>DBMResultExport.inspectZipmod(bytes,{Zip:DBMZip,hostSource:DBMHost.create.toString()})}));
const decodedDeliveryAssets=new Map();
async function inspectDeliveryAsset(asset){
 if(decodedDeliveryAssets.has(asset.hash))return;
 const url=bytesURL(asset.bytes,mime(asset.bytes));
 await new Promise((resolve,reject)=>{const image=new Image(),timer=setTimeout(()=>reject(Error('图片解码超时：'+asset.path)),15000);image.onload=()=>{clearTimeout(timer);resolve();};image.onerror=()=>{clearTimeout(timer);reject(Error('浏览器无法解码图片：'+asset.path));};image.src=url;});decodedDeliveryAssets.set(asset.hash,true);
}
async function verifyWorkspaceDelivery(items,{signal}={}){
 const canvasHash=image=>{const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const ctx=c.getContext('2d');ctx.drawImage(image,0,0);return sha(new Uint8Array(ctx.getImageData(0,0,c.width,c.height).data)).then(rgbaHash=>({width:c.width,height:c.height,rgbaHash}));};
 const reference=asset=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>{canvasHash(image).then(resolve,reject);};image.onerror=()=>reject(Error('原图独立解码失败：'+asset.path));image.src=bytesURL(asset.bytes);});
 const load=asset=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('实际图片读取超时：'+asset.path)),15000),model=Renderer.CanvasModels.main;Renderer.ImageLoader.loadImage(asset.path,{model,scale:false},(_src,_layer,image)=>{clearTimeout(timer);canvasHash(image).then(resolve,reject);},(_src,_layer,error)=>{clearTimeout(timer);reject(Error('实际图片读取失败：'+asset.path+':'+String(error)));});});
 const controls=await workspaceAdmission().verifyDelivery(items,{signal,reference,load});record('workspace-delivery-verified',{controls});return controls;
}
async function verifyStoredSelection(state,items){
 for(let i=0;i<items.length;i++)if(items[i].hash!==state.assets[i].hash)throw Error('保存结果哈希不匹配');
 if(await sha(JSON.stringify(items.map(x=>[x.path,x.hash]).sort()))!==state.outputHash)throw Error('保存组合摘要不匹配');
 if(state.metadata?.kind==='library'){
  const {data}=await api.workspace().library();
  if(state.metadata.keys.some(k=>data.trash.some(t=>t.key===k)))throw Error('组合中有已删除的项目');
 }
 if(state.metadata?.kind==='workspace-results'){
  const ids=state.metadata.selection?.map(r=>r.id),review=await workspaceResults().inspect(ids,state.metadata.composition||{});
  if(review.status!=='allowed'||review.outputHash!==state.outputHash||review.context.fingerprint!==state.fingerprint)throw Error('保存的组合与当前交付清单不一致，请重新检查并应用');
 }
}
let resultSelection;
let admission;
function workspaceAdmission(){return admission||(admission=DBMApplicationPolicy.create({policies:DBMConfig.applicationPolicies||[],implementationHashes:DBMConfig.applicationImplementationHashes||{},features:DBMConfig.features,catalogs:DBMConfig.versionChains||[],inspect:bytes=>DBMVersionContracts.inspectPNG(bytes,DBMEngine.pngCodec(DBMPNG.PNG)),environment:{Renderer,CanvasModel,document}}));}
function exportStem(rows){
 const label=[...new Set(rows.map(row=>row.source.name))].join('+').replace(/[^\p{L}\p{N} ._()+-]/gu,'_').trim();
 return 'DBAExport-'+(Array.from(label).slice(0,55).join('')||'img')+'-'+Array.from(crypto.getRandomValues(new Uint8Array(6)),x=>x.toString(16).padStart(2,'0')).join('');
}
async function deliver(plan,rows,options){
 const stem=exportStem(rows),settings={...options,Zip:DBMZip,workerSource:DBMConfig.zipWorkerSource};
 if(plan.format==='img'){
  const out=await DBMResultExport.img(plan,{...settings,stem});
  return {...out,name:stem+'.zip'};
 }
 const tables=rows.flatMap(row=>row.revision.metadata?.wardrobe||[]);
 if(tables.length){
  // Never copy source scripts or arbitrary loader declarations into a generated mod.
  const clothes=[],entries=[],seen=new Set();
  for(const table of tables){
   if(!/^[a-z_]+$/.test(table.key)||!Array.isArray(table.data))throw Error('服装定义无效');
   for(const item of table.data){
    const key=JSON.stringify([table.key,item.name]);
    if(seen.has(key))throw Error('同名服装定义冲突，请分包导出：'+item.name);
    seen.add(key);
   }
   const filePath='clothes/'+table.key+'-'+clothes.length+'.json';
   clothes.push({key:table.key,filePath});entries.push([filePath,new TextEncoder().encode(JSON.stringify(table.data))]);
  }
  const boot={name:stem,version:'1.0.0',styleFileList:[],scriptFileList:[],tweeFileList:[],
   imgFileList:plan.assets.map(a=>a.path).filter(DBMDeliveryPlan.imagePath),
   additionFile:plan.assets.map(a=>a.path).filter(p=>!DBMDeliveryPlan.imagePath(p)),
   addonPlugin:[{modName:'ModdedClothesAddon',addonName:'ModdedClothesAddon',modVersion:'^1.1.0',params:{clothes}},
    {modName:'ModLoader DoL ImageLoaderHook',addonName:'ImageLoaderAddon',modVersion:'^2.3.0',params:[]}],
   dependenceInfo:[{modName:'ModdedClothesAddon',version:'^1.1.0'},{modName:'ModLoader DoL ImageLoaderHook',version:'^2.3.0'}]};
  entries.push(['boot.json',new TextEncoder().encode(JSON.stringify(boot))]);
  for(const a of plan.assets)entries.push([a.path,a.bytes]);
  const bytes=await DBMArchive.generate(entries,settings);
  await options.guard?.();checkCancelled(options.signal);
  return {bytes,name:stem+'.mod.zip',mime:'application/zip',delivery:'zipmod',status:'exported',format:'zipmod',clothing:true};
 }
 const state={assets:plan.assets,metadata:{kind:'workspace-results',selection:plan.selected,composition:plan.composition,usagePolicy:'warn-and-deliver-v1',scope:'selected images including unconverted originals',unprocessed:plan.report.unprocessed,items:plan.report.items,warnings:plan.report.warnings,compatibility:plan.report.compatibility,targetVersion:plan.context.targetVersion},outputHash:plan.outputHash,fingerprint:plan.context.fingerprint};
 return {status:'exported',format:'zipmod',delivery:'zipmod',bytes:await exportMod(state,{...options,stem}),name:stem+'.mod.zip',mime:'application/zip'};
}
api.exportSources=(ids,options={})=>exclusive(async()=>{
 if(!ids.length)throw Error('请选择原件');
 const rows=[],files=new Map(),dirs=new Set(),fp=await fingerprint();
 for(const id of ids){
  checkCancelled(options.signal);
  const row=await api.workspace().readSource(id);
  if(row.source.container)throw Error('请勾选具体来源');
  rows.push(row);
  for(const dir of row.tree.dirs)if(dir)dirs.add(dir);
  for(const [path,bytes] of row.tree.files){
   DBMEngine.path(path);
   if(!path.startsWith('img/'))throw Error('图片路径错误');
   const hash=await sha(bytes);
   if(files.has(path)&&files.get(path).hash!==hash)throw Error('原件路径冲突，请分包导出：'+path);
   files.set(path,{path,bytes,hash});
  }
 }
 const assets=[...files.values()],outputHash=await sha(JSON.stringify(assets.map(a=>[a.path,a.hash]).sort()));
 const plan={assets,outputHash,dirs:[...dirs],format:options.format||'zipmod',context:{fingerprint:fp},selected:ids,report:{items:[],unprocessed:[],warnings:[]}};
 return deliver(plan,rows,options);
});
function workspaceResults(){return resultSelection||(resultSelection=DBMResultSelection.create({
 workspace:api.workspace(),getContext:async()=>{const targetVersion=await DBMProfiles.usageTargetVersion(),profile=await DBMProfiles.match(),fp=await fingerprint();let protocolHash;try{protocolHash=(await DBMApplicationPolicy.observe({Renderer,CanvasModel})).hash;}catch{protocolHash=await sha('unverified-protocol:'+fp);}return {targetVersion,targetProfileHash:profile.rendererProfileHash||await sha(JSON.stringify(profile)),fingerprint:fp,protocolHash};},
 inspectAsset:async(asset,options)=>{checkCancelled(options.signal);await inspectDeliveryAsset(asset);checkCancelled(options.signal);},
 // Compiled policies contribute evidence; unknown compatibility remains usable.
 authorize:input=>workspaceAdmission().review(input),
 apply:(assets,metadata,options)=>api.apply(assets,metadata,options),restore:restoreWorkspacePrevious,
 exporter:async(plan,options)=>deliver(plan,await Promise.all(plan.selected.map(r=>api.workspace().readSource(r.sourceId,{revisionId:r.sourceRevision}))),options)
}));}
api.workspaceListing=options=>workspaceResults().listing(options);
api.inspectWorkspaceSelection=(ids,options)=>workspaceResults().inspect(ids,options);
api.applyWorkspaceResults=(ids,options)=>workspaceResults().applySelected(ids,options);
api.exportWorkspaceResults=(ids,options)=>workspaceResults().exportSelected(ids,options);
api.undoWorkspaceResults=options=>workspaceResults().restorePrevious(options);
function guarded(fn){
 return (...args)=>{try{return fn(...args);}catch(err){console.error('[DoLBeautyManager]',err);}};
}
const panel=guarded(()=>{api.openCount++;DBMUI.open(api);});
let scheduled=false,observed,observer;
const bound=new WeakSet();
const mount=guarded(()=>{
 scheduled=false;
 const start=document.getElementById('startCaption'),overlay=document.getElementById('overlayButtons');
 const parent=start?.getClientRects().length?start:overlay||start;
 const bar=document.getElementById('ui-bar')||parent;
 if(bar&&observed!==bar){
  observer?.disconnect();
  observer=new MutationObserver(guarded(()=>{
   if(!scheduled){scheduled=true;requestAnimationFrame(mount);}
  }));
  observer.observe(bar,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
  observed=bar;
 }
 if(!parent)return;
 let keep;
 for(const e of document.querySelectorAll('[data-dol-beauty-owner="'+OWNER+'"]')){
  if(e.parentElement===parent&&!keep)keep=e;else e.remove();
 }
 if(!keep){
  keep=document.createElement('button');keep.type='button';keep.textContent='美化适配管理器';
  keep.dataset.dolBeautyOwner=OWNER;keep.id='dol-beauty-entry';
  keep.style.cssText='display:block;width:100%!important;max-width:none!important;box-sizing:border-box;margin:0;grid-column:1/-1;flex-basis:100%;order:999';
 }
 if(parent.lastElementChild!==keep)parent.append(keep);
 if(!bound.has(keep)){bound.add(keep);keep.addEventListener('click',panel);}
});
api.mount=mount;api.open=panel;
async function init(){
 api.library=DBMLibrary.create(api,()=>committed,options=>workspaceResults().plan(options.ids,options));
 try{api.migration=await api.workspace().migrate();}catch(e){api.migration=[String(e)];record('migration-error',{error:String(e)});}
 backend=DBMHost.create(OWNER,TYPE);bsa=backend.state;own=backend.own;
 api.hostContext=()=>({modUtils,bsa:window.addonBeautySelectorAddon,hook:backend.hook,backendState:bsa,managedOwner:OWNER});
 api.readUpstream=async path=>{
  const hook=backend.hook;const direct=hook?.imgLookupTable.get(path)?.filter(x=>x.modName!==OWNER)[0];
  if(direct)try{const u=await direct.imgData.getter.getBase64Image();if(u)return DBMSources.fromURL(u);}catch{}
  const fromBSA=async()=>{for(const t of bsa.typeOrderUsed||[]){if(t===own)continue;const img=t.imgListRef.get(path);if(img){const u=await img.getter.getBase64Image();if(u)return DBMSources.fromURL(u);}}};
  if(hook){for(const h of hook.sideHooker||[]){try{const b=h.hookName==='BeautySelectorAddonImageSideHook'?await fromBSA():DBMSources.fromURL(await h.imageGetter(path));if(b)return b;}catch{}}}else return fromBSA();
 };
 api.isManaged=()=>!!committed;
 api.storageInfo=async()=>({database:'DoLBeautyManagerSession-v3',committedAssets:committed?.assets.length||0,committedBytes:committed?.assets.reduce((n,a)=>n+a.bytes.length,0)||0,originEstimate:await navigator.storage?.estimate?.()});
 bsa.typeOrderUsed=(bsa.typeOrderUsed||[]).filter(t=>t!==own);api.status='ready';
 try{const saved=await store('get');if(saved){
  if(saved.schema!==1||saved.fingerprint!==await fingerprint()){api.status='saved-result-stale';record('restore-refused',{reason:'fingerprint-or-schema'});}
  else{const items=await prepare(saved.assets);await verifyStoredSelection(saved,items);const previousOrder=[...bsa.typeOrderUsed];
   try{before=saved.before;install(items);await refresh(items.map(x=>x.path));if(saved.metadata?.kind==='workspace-results')await verifyWorkspaceDelivery(items);await verifyStoredSelection(saved,items);if(saved.fingerprint!==await fingerprint())throw Error('恢复期间上游组合已变化');committed=saved;api.status='restored';record('restore',{outputHash:saved.outputHash});}
   catch(e){own.imgListRef.clear();bsa.typeOrderUsed=previousOrder;before=null;committed=null;try{await refresh(items.map(x=>x.path));}catch(cleanup){record('restore-cleanup-failed',{error:String(cleanup)});}throw e;}
  }
 }}catch(e){record('restore-failed',{error:String(e)});api.status='saved-result-refused';}
 try{const imports=await store('get',null,'imports');api.importedSources=[];for(const source of imports||[]){const assets=new Map();for(const a of source.assets){if(a.bytes&&await sha(a.bytes)!==a.sha256)throw Error('导入源缓存摘要不匹配');assets.set(a.logicalPath,{...a,read:async()=>{if(!a.bytes)throw Error(a.error||'缓存资源不可读');return new Uint8Array(a.bytes);}});}api.importedSources.push({...source,assets});}}catch(e){api.importedSources=[];record('input-cache-unavailable',{error:String(e)});}
 guarded(()=>window.jQuery?.(document).on(':storyready :passagedisplay :passageend',mount))();
 mount();
 record('ready');return api.inspect();
}
api.ready=new Promise((resolve,reject)=>{let attempts=0;const run=()=>{if(window.SugarCube?.Story&&document.querySelector('#passages')){init().then(resolve,e=>{api.status='failed';record('init-failed',{error:String(e)});reject(e);});}else if(++attempts<2400)setTimeout(run,50);else reject(Error('宿主初始化超时'));};run();});
api.ready.catch(e=>console.error('[DoLBeautyManager]',e));
})();
