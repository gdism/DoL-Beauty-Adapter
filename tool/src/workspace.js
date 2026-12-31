/* Independent, append-only beauty sources and conversion results. No host writes. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./engine.js'):root.DBMEngine,typeof module==='object'&&module.exports?require('./version-chain.js'):root.DBMVersionChain,typeof module==='object'&&module.exports?require('./delivery-catalogs.js'):root.DBMDeliveryCatalogs);if(typeof module==='object'&&module.exports)module.exports=api;else root.DBMWorkspace=api;})(globalThis,(E,V,D)=>{
'use strict';
const copy=value=>structuredClone(value),empty=()=>({schemaVersion:1,sources:[],revisions:[],results:[]});
const abort=signal=>{if(signal?.aborted)throw new DOMException('取消','AbortError');};
const text=(value,label)=>{if(typeof value!=='string'||!value||value.length>4096)throw Error('invalid-'+label);return value;};
const sha=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
function json(value){
 const visit=v=>{if(v===null||typeof v==='string'||typeof v==='boolean')return;if(typeof v==='number'&&Number.isFinite(v))return;if(Array.isArray(v)){v.forEach(visit);return;}if(v&&Object.getPrototypeOf(v)===Object.prototype){Object.values(v).forEach(visit);return;}throw Error('metadata-must-be-json');};
 // Reject functions, undefined, cyclic objects and non-finite numbers instead of silently dropping them.
 const seen=new Set();const walk=v=>{if(v&&typeof v==='object'){if(seen.has(v))throw Error('cyclic-metadata');seen.add(v);for(const x of Object.values(v))walk(x);seen.delete(v);}};walk(value);visit(value);return JSON.parse(JSON.stringify(value));
}
function ownedTree(tree){if(!(tree instanceof E.Tree))throw Error('asset-tree-required');return new E.Tree([...tree.files].map(([p,b])=>[p,new Uint8Array(b)]),[...tree.dirs].filter(Boolean));}
function validateState(s){
 if(s?.schemaVersion!==1||!['sources','revisions','results'].every(k=>Array.isArray(s[k])))throw Error('workspace-schema');
 const unique=rows=>{const m=new Map();for(const row of rows){text(row.id,'record-id');if(m.has(row.id))throw Error('duplicate-record-id');m.set(row.id,row);}return m;};
 const sources=unique(s.sources),revisions=unique(s.revisions);unique(s.results);
 for(const r of s.revisions){
  if(!sources.has(r.sourceId)||!Array.isArray(r.manifest)||!Array.isArray(r.dirs)||!sha(r.treeHash))throw Error('invalid-source-revision');
  const paths=new Set();for(const a of r.manifest){E.path(a.path);if(paths.has(a.path)||!sha(a.hash)||!Number.isSafeInteger(a.bytes)||a.bytes<0)throw Error('invalid-asset-manifest');paths.add(a.path);}r.dirs.forEach(E.path);
 }
 for(const source of s.sources){
  text(source.name,'source-name');text(source.kind,'source-kind');if(revisions.get(source.currentRevision)?.sourceId!==source.id)throw Error('source-revision-link');
  const seen=new Set([source.id]);let parent=source.parentId;while(parent!==null){if(!sources.has(parent)||seen.has(parent))throw Error('invalid-source-parent');seen.add(parent);parent=sources.get(parent).parentId;}
 }
 for(const r of s.results){
  const revision=revisions.get(r.sourceRevision);if(!revision||revision.sourceId!==r.sourceId||r.backupHash!==revision.treeHash||!sha(r.outputHash)||!sha(r.catalogHash)||!Array.isArray(r.manifest)||!Array.isArray(r.dirs)||r.report?.readyToApply!==false)throw Error('invalid-result-record');
  const paths=new Set();for(const a of r.manifest){E.path(a.path);if(paths.has(a.path)||!sha(a.hash)||!Number.isSafeInteger(a.bytes)||a.bytes<0)throw Error('invalid-result-manifest');paths.add(a.path);}r.dirs.forEach(E.path);
  if(r.report.inputHash!==r.backupHash||r.report.outputHash!==r.outputHash||r.report.catalogHash!==r.catalogHash||r.report.targetVersion!==r.targetVersion)throw Error('result-report-mismatch');
 }
 return s;
}
/** Adapter contract: read/getBlob return detached values; commit uses one CAS transaction. */
function indexedDBStore({indexedDB=globalThis.indexedDB,name='DoLBeautyManagerLibrary-v3'}={}){
 if(!indexedDB)throw Error('indexeddb-unavailable');text(name,'database-name');
 function run(mode,action,{signal}={}){return new Promise((resolve,reject)=>{
  try{abort(signal);}catch(e){reject(e);return;}
  let settled=false,db,tx,result,failure;const finish=(error)=>{if(settled)return;settled=true;signal?.removeEventListener('abort',cancel);db?.close();error?reject(error):resolve(result);};
  const cancel=()=>{failure=new DOMException('取消','AbortError');try{tx?.abort();}catch{}if(!tx)finish(failure);};
  signal?.addEventListener('abort',cancel,{once:true});let request;
  try{request=indexedDB.open(name,1);}catch(e){finish(e);return;}
  request.onupgradeneeded=()=>{const d=request.result;for(const store of ['root','blobs'])if(!d.objectStoreNames.contains(store))d.createObjectStore(store);};
  request.onerror=()=>finish(request.error||Error('workspace-open-failed'));
  request.onblocked=()=>finish(Error('workspace-open-blocked'));
  request.onsuccess=()=>{
   db=request.result;if(settled){db.close();return;}
   try{abort(signal);tx=db.transaction(['root','blobs'],mode);tx.oncomplete=()=>finish();tx.onabort=()=>finish(failure||tx.error||Error('workspace-transaction-aborted'));tx.onerror=()=>{};
    action(tx,value=>{result=value;},error=>{failure=failure||error;try{tx.abort();}catch{}});
   }catch(e){failure=e;if(tx)try{tx.abort();}catch{finish(e);}else finish(e);}
  };
 });}
 return {
  clear:()=>run('readwrite',tx=>{
   tx.objectStore('root').clear();
   tx.objectStore('blobs').clear();
  }),
  read:()=>run('readonly',(tx,set)=>{const r=tx.objectStore('root').get('current');r.onsuccess=()=>set(r.result||null);}),
  getBlob:hash=>run('readonly',(tx,set)=>{const r=tx.objectStore('blobs').get(hash);r.onsuccess=()=>set(r.result);}),
  getBlobs:hashes=>run('readonly',(tx,set)=>{const rows=new Map();set(rows);for(const hash of new Set(hashes)){const r=tx.objectStore('blobs').get(hash);r.onsuccess=()=>rows.set(hash,r.result);}}),
  commit:(expected,envelope,blobs,options)=>run('readwrite',(tx,set,fail)=>{
   const root=tx.objectStore('root'),r=root.get('current');r.onsuccess=()=>{try{
    abort(options?.signal);if((r.result?.revision||0)!==expected)throw Error('workspace-conflict');
    if(envelope.revision!==expected+1)throw Error('workspace-revision');
    for(const [hash,bytes]of blobs){abort(options?.signal);tx.objectStore('blobs').put(bytes,hash);}abort(options?.signal);root.put(envelope,'current');set(envelope.revision);
   }catch(e){fail(e);}};
  },options)
 };
}
function create({store=indexedDBStore(),catalogs=[],deliveryRegistry,inspect,codec}={}){
 const delivery=D.create(deliveryRegistry);
 const chains=new Map();for(const catalog of catalogs){text(catalog.id,'catalog-id');if(chains.has(catalog.id))throw Error('duplicate-catalog');chains.set(catalog.id,V.create(catalog));}
 const id=()=>globalThis.crypto.randomUUID();
 async function read(){const envelope=await store.read();if(!envelope)return {revision:0,state:empty()};if(!Number.isSafeInteger(envelope.revision)||envelope.revision<1||!sha(envelope.hash)||await E.hash(JSON.stringify(envelope.state))!==envelope.hash)throw Error('workspace-integrity');return {revision:envelope.revision,state:validateState(copy(envelope.state))};}
 async function pack(tree){const manifest=[],blobs=new Map();for(const [path,bytes]of [...tree.files].sort(([a],[b])=>a.localeCompare(b,'en'))){const hash=await E.hash(bytes);manifest.push({path,hash,bytes:bytes.length});blobs.set(hash,bytes);}return {manifest,dirs:[...tree.dirs].filter(Boolean).sort(),treeHash:await E.treeHash(tree),blobs};}
 async function unpack(record){const files=[],rows=store.getBlobs?await store.getBlobs(record.manifest.map(a=>a.hash)):new Map(await Promise.all([...new Set(record.manifest.map(a=>a.hash))].map(async hash=>[hash,await store.getBlob(hash)])));for(const a of record.manifest){const raw=rows.get(a.hash);if(!(raw instanceof Uint8Array)||raw.length!==a.bytes||await E.hash(raw)!==a.hash)throw Error('workspace-asset-integrity:'+a.path);files.push([a.path,new Uint8Array(raw)]);}const tree=new E.Tree(files,record.dirs);if(await E.treeHash(tree)!==(record.treeHash||record.outputHash))throw Error('workspace-tree-integrity');return tree;}
 async function commit(base,state,blobs,signal){validateState(state);abort(signal);const envelope={revision:base.revision+1,state,hash:await E.hash(JSON.stringify(state))};abort(signal);await store.commit(base.revision,envelope,blobs,{signal});return envelope.revision;}
 const revision=(state,key)=>{const row=state.revisions.find(r=>r.id===key);if(!row)throw Error('source-revision-not-found');return row;};
 async function captureSource(input,{signal,archive}={}){
  // Copy synchronously: caller buffers can change while hashing or reading IndexedDB.
  const tree=ownedTree(input.tree),metadata=json(input.metadata||{}),sourceId=input.id===undefined?id():text(input.id,'source-id');
  const name=text(input.name,'source-name'),kind=text(input.kind,'source-kind'),parentId=input.parentId===undefined?null:input.parentId;
  if(parentId!==null)text(parentId,'parent-id');const fingerprint=input.fingerprint===undefined?null:text(input.fingerprint,'fingerprint');
  abort(signal);const base=await read(),packed=await pack(tree);if(!packed.manifest.length&&input.container!==true)throw Error('empty-source');if(packed.manifest.length&&input.container===true)throw Error('container-has-assets');
  async function attach(revision){
   if(!archive)return false;
   const lib=base.state.library??={packages:[],trash:[],bindings:[],migrated:[]};
   if(lib.packages.some(p=>p.revision===revision))return false;
   const hash=await E.hash(archive);
   lib.packages.push({revision,hash,size:archive.length});packed.blobs.set(hash,archive);
   return true;
  }
  const existing=base.state.sources.find(s=>s.id===sourceId),previous=existing&&revision(base.state,existing.currentRevision);
  if(existing&&existing.name===name&&existing.kind===kind&&existing.parentId===parentId&&!!existing.container===(input.container===true)&&previous.fingerprint===fingerprint&&previous.treeHash===packed.treeHash&&JSON.stringify(previous.dirs)===JSON.stringify(packed.dirs)&&JSON.stringify(previous.metadata)===JSON.stringify(metadata)){
   await unpack(previous);abort(signal);if((await read()).revision!==base.revision)throw Error('workspace-conflict');if(await attach(previous.id))await commit(base,base.state,packed.blobs,signal);
   return copy({source:existing,revision:previous});
  }
  if(base.state.library?.trash.some(t=>t.key==='s:'+sourceId))throw Error('原件已在误删备份中，请先恢复');
  const source={id:sourceId,name,kind,parentId,container:input.container===true,currentRevision:id()},row={id:source.currentRevision,sourceId,manifest:packed.manifest,dirs:packed.dirs,treeHash:packed.treeHash,metadata,fingerprint};
  const state=base.state,at=state.sources.findIndex(s=>s.id===sourceId);if(at<0)state.sources.push(source);else state.sources[at]=source;state.revisions.push(row);await attach(row.id);
  await commit(base,state,packed.blobs,signal);return copy({source,revision:row});
 }
 async function list(){const {revision:version,state}=await read();return copy({revision:version,sources:state.sources.map(s=>({...s,revision:revisionFor(s)})),results:state.results.map(r=>view(r,state))});function revisionFor(s){return revision(state,s.currentRevision);}}
 function view(result,state,upstreamFingerprint){const reasons=[];if(state.sources.find(s=>s.id===result.sourceId)?.currentRevision!==result.sourceRevision)reasons.push('source-revised');if(upstreamFingerprint!==undefined&&result.upstreamFingerprint!==upstreamFingerprint)reasons.push('upstream-changed');return {...result,stale:reasons.length>0,staleReasons:reasons,readyToApply:false};}
 async function readSource(sourceId,{revisionId}={}){const {state}=await read(),source=state.sources.find(s=>s.id===sourceId);if(!source)throw Error('source-not-found');const row=revision(state,revisionId||source.currentRevision);if(row.sourceId!==sourceId)throw Error('source-revision-owner');return {source:copy(source),revision:copy(row),tree:await unpack(row)};}
 async function prepareResult(input,{signal,onProgress}={}){
  const request=copy(input),chain=chains.get(request.catalogId);if(!chain)throw Error('catalog-not-registered');if(typeof inspect!=='function')throw Error('decoder-required');abort(signal);
  const base=await read(),source=base.state.sources.find(s=>s.id===request.sourceId);if(!source)throw Error('source-not-found');if(source.container)throw Error('container-not-convertible');const row=revision(base.state,source.currentRevision),tree=await unpack(row);
  const convert=request.allowUnverified===true?(tree,options)=>delivery.prepare(chain,tree,options):chain.convert;
  const converted=await convert(tree,{to:request.to,from:request.from,targetBuilds:request.targetBuilds,components:request.components,inspect,codec,signal,onProgress});
  if(await E.treeHash(converted.backup.tree)!==row.treeHash||converted.backup.hash!==row.treeHash)throw Error('conversion-backup-mismatch');
  const packed=await pack(converted.tree),report=json(converted.report);if(report.readyToApply!==false||report.outputHash!==packed.treeHash)throw Error('conversion-report-invalid');
  const result={id:id(),sourceId:source.id,sourceRevision:row.id,backupHash:row.treeHash,manifest:packed.manifest,dirs:packed.dirs,outputHash:packed.treeHash,catalogId:request.catalogId,catalogHash:report.catalogHash,targetVersion:request.to,upstreamFingerprint:request.upstreamFingerprint===undefined?null:text(request.upstreamFingerprint,'fingerprint'),report};
  base.state.results.push(result);await commit(base,base.state,packed.blobs,signal);return copy(view(result,base.state));
 }
 async function readResult(resultId,{upstreamFingerprint}={}){const {state}=await read(),result=state.results.find(r=>r.id===resultId);if(!result)throw Error('result-not-found');return {result:copy(view(result,state,upstreamFingerprint)),tree:await unpack(result)};}
 async function restoreBackup(resultId){const {state}=await read(),result=state.results.find(r=>r.id===resultId);if(!result)throw Error('result-not-found');return unpack(revision(state,result.sourceRevision));}
 // Library records and immutable package blobs share the workspace CAS transaction.
 async function library(){const {state,revision}=await read();return {revision,data:state.library||{packages:[],trash:[],bindings:[],migrated:[]}};}
 async function update({revision,data},blobs=new Map()){
  const base=await read();if(base.revision!==revision)throw Error('工作区已变化，请刷新');
  base.state.library=json(data);return commit(base,base.state,blobs);
 }
 async function blob(hash){const bytes=await store.getBlob(hash);if(!(bytes instanceof Uint8Array)||await E.hash(bytes)!==hash)throw Error('原包校验失败');return bytes;}
 async function migrate(){
  const notes=[];
  const existing=globalThis.indexedDB.databases?await indexedDB.databases():null;
  for(const name of ['DoLBeautyAdapterWorkspace-v1','DoLBeautyWorkspace-v1']){
   const base=await read(),lib=base.state.library||(await library()).data;
   if(lib.migrated.includes(name)||existing&&!existing.some(d=>d.name===name))continue;
   try{
    const old=indexedDBStore({name}),env=await old.read();if(!env)continue;
    if(await E.hash(JSON.stringify(env.state))!==env.hash)throw Error('旧库摘要不符');
    const state=validateState(copy(env.state)),blobs=new Map();
    for(const row of [...state.revisions,...state.results]){
     const bytes=await old.getBlobs(row.manifest.map(a=>a.hash));
     for(const a of row.manifest){
      const b=bytes.get(a.hash);
      if(!(b instanceof Uint8Array)||b.length!==a.bytes||await E.hash(b)!==a.hash)throw Error('旧素材损坏 '+a.path);
      blobs.set(a.hash,b);
     }
     const tree=new E.Tree(row.manifest.map(a=>[a.path,bytes.get(a.hash)]),row.dirs);
     if(await E.treeHash(tree)!==(row.treeHash||row.outputHash))throw Error('旧记录内容不符');
    }
    const ids=new Map();
    for(const key of ['sources','revisions','results'])for(const row of state[key])
     ids.set(row.id,base.state[key].some(x=>x.id===row.id)?id():row.id);
    for(const key of ['sources','revisions','results'])for(const row of state[key]){
     for(const k of ['id','parentId','sourceId','currentRevision','sourceRevision'])if(row[k])row[k]=ids.get(row[k]);
     base.state[key].push(row);
    }
    lib.migrated.push(name);base.state.library=lib;await commit(base,base.state,blobs);
    notes.push(name+' 已迁入 '+state.sources.length+' 个来源、'+state.results.length+' 份结果');
   }catch(e){notes.push(name+' 未迁入：'+e.message);}
  }
  return notes;
 }
 return {library,update,blob,migrate,captureSource,list,readSource,prepareResult,readResult,restoreBackup};
}
return {create,indexedDBStore};
});
