const assert=require('assert/strict'),E=require('../src/engine.js'),W=require('../src/workspace.js');
const catalog=require('../versions/schema-chain/body-core.json'),PNG=require('../vendor/pngjs/browser.js').PNG,codec=E.pngCodec(PNG);
const image=(seed=1)=>{const data=new Uint8Array(512*256*4);for(let i=0;i<data.length;i+=4)data.set([seed,i%255,43,255],i);return codec.encode({width:512,height:256,data});};
const input=seed=>new E.Tree([['img/body/basehead.png',image(seed)],['img/custom/unknown.png',image(seed+1)]],['img/empty']);
const inspect=bytes=>{const {width,height}=codec.decode(bytes);return {width,height};};
function memory(){let root=null;const blobs=new Map();return {fail:false,beforeCommit:null,read:async()=>structuredClone(root),getBlob:async key=>structuredClone(blobs.get(key)),commit:async function(expected,next,add,{signal}={}){await this.beforeCommit?.();if(signal?.aborted)throw new DOMException('cancel','AbortError');if(this.fail)throw new DOMException('quota','QuotaExceededError');if((root?.revision||0)!==expected)throw Error('workspace-conflict');for(const [hash,bytes]of add)blobs.set(hash,new Uint8Array(bytes));root=structuredClone(next);},tamperBlob:key=>{blobs.get(key)[0]^=1;},tamperRoot:()=>{root.state.sources[0].name='corrupt';}};}
const service=store=>W.create({store,catalogs:[catalog],inspect});
const source=(tree=input(1),extra={})=>({id:'pack',name:'Synthetic beauty',kind:'directory',tree,...extra});
const request={sourceId:'pack',catalogId:catalog.id,to:catalog.versions.at(-1),upstreamFingerprint:'host-contract-a'};
const cases=[];async function test(name,fn){await fn();cases.push(name);}
(async()=>{
 await test('different artists, independent results, exact backup and partial report survive recreation',async()=>{
  const store=memory(),w=service(store),original=input(37),before=await E.treeHash(original);await w.captureSource(source(original));
  const a=await w.prepareResult(request),b=await w.prepareResult(request);assert.notEqual(a.id,b.id);const fresh=service(store),rows=await fresh.list();assert.equal(rows.results.length,2);
  const saved=await fresh.readResult(a.id);assert.equal(saved.result.report.status,'partial');assert.deepEqual(saved.result.report.uncovered,['img/custom/unknown.png']);assert.equal(saved.result.readyToApply,false);assert.equal(saved.result.report.readyToApply,false);
  assert.ok(saved.tree.files.has('img/body/base-head.png'));assert.ok(saved.tree.dirs.has('img/empty'));assert.deepEqual(saved.tree.files.get('img/custom/unknown.png'),original.files.get('img/custom/unknown.png'));
  assert.equal(await E.treeHash(await fresh.restoreBackup(a.id)),before);assert.equal(await E.treeHash((await fresh.readSource('pack')).tree),before);assert.equal(await E.treeHash(original),before);
 });
 await test('snapshots own input, output and metadata buffers',async()=>{
  const store=memory(),w=service(store),tree=input(93),before=await E.treeHash(tree),metadata={issues:['unresolved code dependency']};const pending=w.captureSource(source(tree,{metadata}));tree.files.values().next().value[0]^=1;metadata.issues[0]='modified';await pending;
  assert.equal(await E.treeHash((await w.readSource('pack')).tree),before);const a=await w.readSource('pack');a.tree.files.values().next().value[0]^=1;a.revision.metadata.issues.length=0;assert.deepEqual((await w.readSource('pack')).revision.metadata.issues,['unresolved code dependency']);
 });
 await test('source updates mark old results stale and preserve exact historical backup',async()=>{
  const store=memory(),w=service(store),old=input(12),before=await E.treeHash(old),captured=await w.captureSource(source(old));const r=await w.prepareResult(request);await w.captureSource(source(input(44)));
  const saved=await w.readResult(r.id,{upstreamFingerprint:'host-contract-b'});assert.deepEqual(saved.result.staleReasons,['source-revised','upstream-changed']);assert.equal(saved.result.readyToApply,false);assert.equal(await E.treeHash(await w.restoreBackup(r.id)),before);
  assert.equal(await E.treeHash((await w.readSource('pack',{revisionId:captured.revision.id})).tree),before);assert.notEqual(await E.treeHash((await w.readSource('pack')).tree),before);
 });
 await test('quota failure publishes neither result nor metadata revision',async()=>{
  const store=memory(),w=service(store);await w.captureSource(source());const before=await w.list();store.fail=true;await assert.rejects(()=>w.prepareResult(request),e=>e.name==='QuotaExceededError');assert.deepEqual(await w.list(),before);
  await assert.rejects(()=>w.captureSource(source(input(5))),e=>e.name==='QuotaExceededError');assert.deepEqual(await w.list(),before);
 });
 await test('two concurrent tabs cannot silently lose a saved result',async()=>{
  const store=memory(),a=service(store),b=service(store);await a.captureSource(source());let waiting=0,release;const gate=new Promise(r=>{release=r;});store.beforeCommit=async()=>{if(++waiting===2)release();await gate;};
  const settled=await Promise.allSettled([a.prepareResult(request),b.prepareResult(request)]);assert.equal(settled.filter(r=>r.status==='fulfilled').length,1);assert.match(settled.find(r=>r.status==='rejected').reason.message,/workspace-conflict/);assert.equal((await a.list()).results.length,1);
 });
 await test('source revision during conversion aborts result publication',async()=>{
  const store=memory(),a=service(store),b=service(store);await a.captureSource(source());let changed=false;
  await assert.rejects(()=>a.prepareResult(request,{onProgress:async()=>{if(!changed){changed=true;await b.captureSource(source(input(66)));}}}),/workspace-conflict/);assert.equal((await a.list()).results.length,0);
 });
 await test('cancellation during route and before store commit publishes nothing',async()=>{
  for(const late of [false,true]){const store=memory(),w=service(store);await w.captureSource(source());const before=await w.list(),ac=new AbortController();if(late)store.beforeCommit=()=>ac.abort();
   await assert.rejects(()=>w.prepareResult(request,{signal:ac.signal,onProgress:()=>{if(!late)ac.abort();}}),e=>e.name==='AbortError');assert.deepEqual(await w.list(),before);}
 });
 await test('tampered result or backup blobs and tampered metadata refuse recovery',async()=>{
  for(const target of ['output','backup','metadata']){const store=memory(),w=service(store);await w.captureSource(source());const r=await w.prepareResult(request);if(target==='metadata'){store.tamperRoot();await assert.rejects(()=>w.list(),/workspace-integrity/);}else{store.tamperBlob(target==='output'?r.manifest[0].hash:(await w.readSource('pack')).revision.manifest[0].hash);await assert.rejects(()=>target==='output'?w.readResult(r.id):w.restoreBackup(r.id),/workspace-asset-integrity/);}}
 });
 await test('parent-child hierarchy persists; cycles and cross-owner revision reads refuse atomically',async()=>{
  const store=memory(),w=service(store);const parent=await w.captureSource(source());await w.captureSource(source(input(7),{id:'child',parentId:'pack'}));const before=await w.list();assert.equal(before.sources[1].parentId,'pack');
  await assert.rejects(()=>w.captureSource(source(input(8),{parentId:'child'})),/invalid-source-parent/);await assert.rejects(()=>w.captureSource(source(input(8),{id:'orphan',parentId:'absent'})),/invalid-source-parent/);assert.deepEqual(await w.list(),before);
  await assert.rejects(()=>w.readSource('child',{revisionId:parent.revision.id}),/source-revision-owner/);
 });
 await test('unknown catalog, invalid paths, layout failure and decoder absence leave store unchanged',async()=>{
  const store=memory(),w=service(store);await w.captureSource(source());const before=await w.list();await assert.rejects(()=>w.prepareResult({...request,catalogId:'untrusted'}),/catalog-not-registered/);
  await assert.rejects(()=>W.create({store,catalogs:[catalog]}).prepareResult(request),/decoder-required/);const invalid=input(1);invalid.files.set('../outside',new Uint8Array([1]));await assert.rejects(()=>w.captureSource(source(invalid)),/unsafe-path/);assert.deepEqual(await w.list(),before);
  await w.captureSource(source(new E.Tree([['img/body/basehead.png',new Uint8Array([1])]])));const corrupt=await w.list();await assert.rejects(()=>w.prepareResult(request));assert.deepEqual(await w.list(),corrupt);
 });
 console.log('PASS workspace',cases.length,'groups');
})().catch(e=>{console.error(e);process.exitCode=1;});
