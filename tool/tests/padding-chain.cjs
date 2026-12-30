/* Synthetic schemas only; these fixtures do not certify a game asset mapping. */
'use strict';
const assert=require('assert/strict'),E=require('../src/engine.js'),V=require('../src/version-chain.js'),W=require('../src/workspace.js'),VC=require('../src/version-contracts.js');
const codec=E.pngCodec(require('../vendor/pngjs/browser.js').PNG),inspect=b=>VC.inspectPNG(b,codec);
const slot=(path,width)=>({path,width,height:4,format:'PNG',animated:false,frameWidth:4,frameHeight:4,nativeFrames:2,...(width>8?{trailingWidth:width-8}:{})});
function catalog(){return {schemaVersion:1,id:'synthetic-padding',versions:['a','b','c','d'],components:[{id:'art',contracts:Object.fromEntries(['a','b','c','d'].map((v,i)=>[v,{slots:{art:slot('img/'+v+'.png',i<2?8:10)}}]))}],evidence:[{id:'synthetic',source:'self-contained test fixture',sourceSha256:'a'.repeat(64),scope:'test only; no game certification'}],edges:[{id:'a-b',component:'art',from:'a',to:'b',operation:'preserve-layout',status:'source-reviewed',evidence:['synthetic']},{id:'b-c',component:'art',from:'b',to:'c',operation:'pad-right-zero',status:'source-reviewed',evidence:['synthetic']},{id:'c-d',component:'art',from:'c',to:'d',operation:'preserve-layout',status:'source-reviewed',evidence:['synthetic']}]};}
function art(seed=1,width=8,height=4,tail=0){
 const data=new Uint8Array(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width-tail;x++){const i=(y*width+x)*4;data.set([(x*seed+31)%256,(y*seed+57)%256,seed,(x+y)%3?255:0],i);}return codec.encode({width,height,data});
}
const run=(graph,tree,to,extra={})=>graph.convert(tree,{to,inspect,codec,...extra});
const chunk=(type,body)=>{const b=Buffer.concat([Buffer.from(type),Buffer.from(body)]);let crc=0xffffffff;for(const v of b){crc^=v;for(let i=0;i<8;i++)crc=crc&1?(crc>>>1)^0xedb88320:crc>>>1;}const out=Buffer.alloc(b.length+8);out.writeUInt32BE(body.length);b.copy(out,4);out.writeUInt32BE((crc^0xffffffff)>>>0,out.length-4);return out;};
function ancillary(bytes){return new Uint8Array(Buffer.concat([Buffer.from(bytes.subarray(0,33)),chunk('tEXt',Buffer.from('test\0original metadata')),Buffer.from(bytes.subarray(33))]));}
const cases=[];async function test(name,fn){await fn();cases.push(name);console.log('PASS '+name);}
(async()=>{
 await test('unseen artists retain every original RGBA value and gain only zero columns',async()=>{
  const graph=V.create(catalog());
  for(const seed of [3,79,211]){
   const original=art(seed),input=new E.Tree([['img/a.png',original]]),before=await E.treeHash(input),r=await run(graph,input,'d');
   const a=codec.decode(original),b=codec.decode(r.tree.files.get('img/d.png'));assert.equal(b.width,10);
   for(let y=0;y<4;y++){assert.deepEqual(b.data.subarray(y*40,y*40+32),a.data.subarray(y*32,y*32+32));assert(b.data.subarray(y*40+32,y*40+40).every(v=>v===0));}
   assert.equal(await E.treeHash(input),before);assert.equal(r.report.readyToApply,false);assert.equal(r.report.journal.length,3);
   const receipt=r.report.journal[1].transforms[0];assert.equal(receipt.columns,2);assert.equal(receipt.operation,'append-zero-columns');assert.equal(receipt.metadataPreserved,false);
  }
 });
 await test('mixed rename padding and rename chains equal sequential execution',async()=>{
  const graph=V.create(catalog()),input=new E.Tree([['img/a.png',art(37)]]),direct=await run(graph,input,'d');let step=input;
  for(const to of ['b','c','d'])step=(await run(graph,step,to)).tree;
  assert.equal(await E.treeHash(step),await E.treeHash(direct.tree));
  const back=await run(graph,direct.tree,'a');assert.deepEqual(codec.decode(back.tree.files.get('img/a.png')).data,codec.decode(input.files.get('img/a.png')).data);assert.equal(back.report.journal[1].transforms[0].operation,'remove-zero-columns');
 });
 await test('exact original bytes including ancillary metadata are recovered from the backup',async()=>{
  const graph=V.create(catalog()),original=ancillary(art(47)),input=new E.Tree([['img/a.png',original]]),r=await run(graph,input,'d'),inverse=await run(graph,r.tree,'a');
  assert.deepEqual(codec.decode(inverse.tree.files.get('img/a.png')).data,codec.decode(original).data);
  assert.notDeepEqual(inverse.tree.files.get('img/a.png'),original);
  assert.deepEqual((await V.restoreBackup(r.backup)).files.get('img/a.png'),original);
  r.backup.tree.files.get('img/a.png')[0]^=1;await assert.rejects(()=>V.restoreBackup(r.backup),/backup-integrity/);
 });
 await test('inverse refuses visible pixels and hidden RGB values in the removed tail',async()=>{
  const graph=V.create(catalog());
  for(const component of [0,1,2,3]){
   const image=codec.decode(art(43,10,4,2));image.data[(3*10+9)*4+component]=component===3?1:123;
   const input=new E.Tree([['img/d.png',codec.encode(image)]]),hash=await E.treeHash(input);let progress=0;
   await assert.rejects(()=>run(graph,input,'a',{onProgress:()=>{progress++;}}),/inverse-would-discard-data/);assert.equal(progress,1);assert.equal(await E.treeHash(input),hash);
  }
 });
 await test('existing all-zero tail can shrink, but a pre-existing retained tail is preserved',async()=>{
  const c=catalog();for(const v of ['a','b'])c.components[0].contracts[v].slots.art=slot('img/'+v+'.png',9);
  const input=new E.Tree([['img/a.png',art(13,9)]]),r=await run(V.create(c),input,'d'),back=await run(V.create(c),r.tree,'a');
  assert.deepEqual(codec.decode(back.tree.files.get('img/a.png')).data,codec.decode(input.files.get('img/a.png')).data);
 });
 await test('padding edge cannot change scaling frames height format ordering or other schema fields',()=>{
  for(const mutate of [s=>s.scaling='model-height',s=>s.animated=true,s=>s.format='GIF',s=>s.frameOrder=[1,0],s=>{s.height=8;s.frameHeight=8;},s=>{s.width=12;s.nativeFrames=3;delete s.trailingWidth;},s=>{s.width=7;s.nativeFrames=1;s.trailingWidth=3;}]){
   const c=catalog();mutate(c.components[0].contracts.c.slots.art);assert.throws(()=>V.create(c),/invalid-padding-edge|layout-change-needs-explicit-converter|invalid-frame/);
  }
  const c=catalog();c.edges[0].operation='pad-right-zero';assert.throws(()=>V.create(c),/invalid-padding-edge/);
 });
 await test('codec is required only when a selected route actually transforms pixels',async()=>{
  const graph=V.create(catalog()),input=new E.Tree([['img/a.png',art()]]);
  await assert.rejects(()=>run(graph,input,'d',{codec:undefined}),/padding-codec-required/);
  const r=await graph.convert(input,{to:'b',inspect});assert.deepEqual(r.tree.files.get('img/b.png'),input.files.get('img/a.png'));
 });
 await test('wrong artwork dimensions cannot borrow a padding edge or proportional qualification',async()=>{
  const graph=V.create(catalog());for(const dims of [[16,8],[9,4],[8,8]])await assert.rejects(()=>run(graph,new E.Tree([['img/a.png',art(7,...dims)]]),'d'),/component-version-unresolved/);
 });
 await test('output pixels and dimensions are re-decoded and checked before the step is committed',async()=>{
  const graph=V.create(catalog()),input=new E.Tree([['img/a.png',art(29)]]),hash=await E.treeHash(input);
  for(const bad of [{...codec,encode:({width,height})=>art(1,width,height)},{...codec,encode:()=>art(1)},{...codec,encode:()=>{throw Error('injected-encoder-failure');}}])await assert.rejects(()=>run(graph,input,'d',{codec:bad}),/pixel-mismatch|injected-encoder-failure/);
  assert.equal(await E.treeHash(input),hash);
 });
 await test('animation and malformed PNG framing cannot be hidden by an advisory inspector',async()=>{
  const graph=V.create(catalog()),bytes=art(11),body=Buffer.alloc(8);body.writeUInt32BE(2);const apng=new Uint8Array(Buffer.concat([Buffer.from(bytes.subarray(0,33)),chunk('acTL',body),Buffer.from(bytes.subarray(33))]));
  const loose=()=>({width:8,height:4,format:'PNG',animated:false});
  await assert.rejects(()=>run(graph,new E.Tree([['img/b.png',apng]]),'c',{inspect:loose}),/animated-png-unsupported/);
  await assert.rejects(()=>run(graph,new E.Tree([['img/b.png',new Uint8Array([...bytes,0])]]),'c',{inspect:loose}),/invalid-png-end/);
 });
 await test('PNG dimensions are budgeted before calling the conversion decoder',async()=>{
  const bytes=new Uint8Array(art(19));bytes.set([127,255,255,255],16);let decoded=false;
  await assert.rejects(()=>run(V.create(catalog()),new E.Tree([['img/b.png',bytes]]),'c',{inspect:()=>({width:8,height:4,format:'PNG',animated:false}),codec:{...codec,decode:()=>{decoded=true;throw Error('decoder-called');}}}),/image-budget-exceeded/);assert.equal(decoded,false);
 });
 await test('16-bit precision and color or unknown metadata require an explicit preservation policy',async()=>{
  const graph=V.create(catalog()),png=art(41);
  for(const type of ['gAMA','sRGB','iCCP','cHRM','sBIT','pHYs','vpAg']){
   const bytes=new Uint8Array(Buffer.concat([Buffer.from(png.subarray(0,33)),chunk(type,Buffer.alloc(4)),Buffer.from(png.subarray(33))]));
   await assert.rejects(()=>run(graph,new E.Tree([['img/b.png',bytes]]),'c',{inspect:()=>({width:8,height:4,format:'PNG',animated:false})}),/metadata-needs-policy/);
  }
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(8);ihdr.writeUInt32BE(4,4);ihdr[8]=16;ihdr[9]=6;
  const bytes=new Uint8Array(Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',require('zlib').deflateSync(Buffer.alloc((8*8+1)*4))),chunk('IEND',Buffer.alloc(0))]));
  assert.equal(codec.decode(bytes).width,8);await assert.rejects(()=>run(graph,new E.Tree([['img/b.png',bytes]]),'c'),/unsupported-png-sample-format/);
 });
 await test('one rejected slot rolls back the entire multi-slot edge without publishing transforms',async()=>{
  const c=catalog();for(const [v,contract]of Object.entries(c.components[0].contracts))contract.slots.second={...contract.slots.art,path:'img/'+v+'2.png'};
  const bad=codec.decode(art(19,10,4,2));bad.data[9*4]=77;const input=new E.Tree([['img/c.png',art(7,10,4,2)],['img/c2.png',codec.encode(bad)]]),hash=await E.treeHash(input);let progress=0;
  await assert.rejects(()=>run(V.create(c),input,'b',{onProgress:()=>{progress++;}}),/inverse-would-discard-data/);assert.equal(progress,0);assert.equal(await E.treeHash(input),hash);
 });
 await test('cancellation after padding and input buffer mutation by a codec cannot corrupt the original',async()=>{
  const graph=V.create(catalog()),input=new E.Tree([['img/b.png',art(59)]]),hash=await E.treeHash(input),ac=new AbortController();
  await assert.rejects(()=>run(graph,input,'d',{signal:ac.signal,onProgress:()=>ac.abort()}),e=>e.name==='AbortError');assert.equal(await E.treeHash(input),hash);
  await assert.rejects(()=>run(graph,input,'d',{codec:{...codec,decode:bytes=>{bytes[0]^=1;throw Error('injected-decoder-mutation');}}}),/injected-decoder-mutation/);assert.equal(await E.treeHash(input),hash);
 });
 await test('workspace codec bridge persists a separate result and exact source backup',async()=>{
  let root=null;const blobs=new Map(),store={read:async()=>structuredClone(root),getBlob:async k=>new Uint8Array(blobs.get(k)),commit:async(expected,next,add)=>{assert.equal(root?.revision||0,expected);for(const[k,v]of add)blobs.set(k,new Uint8Array(v));root=structuredClone(next);}};
  const c=catalog(),workspace=W.create({store,catalogs:[c],codec,inspect}),original=ancillary(art(23)),tree=new E.Tree([['img/a.png',original],['img/custom.txt',new Uint8Array([9,7])]]);
  await workspace.captureSource({id:'pack',name:'Independent synthetic art',kind:'directory',tree});const r=await workspace.prepareResult({sourceId:'pack',catalogId:c.id,to:'d'}),saved=await workspace.readResult(r.id);
  assert.equal(saved.result.report.status,'partial');assert.equal(saved.result.report.readyToApply,false);assert.equal(codec.decode(saved.tree.files.get('img/d.png')).width,10);assert.deepEqual(saved.tree.files.get('img/custom.txt'),new Uint8Array([9,7]));assert.deepEqual((await workspace.restoreBackup(r.id)).files.get('img/a.png'),original);
  const failing=W.create({store,catalogs:[c],inspect}),before=await workspace.list();await assert.rejects(()=>failing.prepareResult({sourceId:'pack',catalogId:c.id,to:'d'}),/padding-codec-required/);assert.deepEqual(await workspace.list(),before);
 });
 console.log(JSON.stringify({status:'passed',groups:cases.length,scope:'synthetic padding contracts only; no game mapping certified'}));
})().catch(e=>{console.error(e);process.exitCode=1;});
