const assert=require('assert/strict'),fs=require('fs'),path=require('path'),vm=require('vm');
const E=require('../src/engine.js'),V=require('../src/version-chain.js');
const PNG=require('../vendor/pngjs/browser.js').PNG,codec=E.pngCodec(PNG);
const catalog=require('../versions/schema-chain/body-core.json'),chain=V.create(catalog);
const versions=catalog.versions,component=catalog.components[0].id;
const old='img/body/basehead.png',current='img/body/base-head.png';
const image=(seed=1,width=512,height=256)=>{
 const data=new Uint8Array(width*height*4);
 for(let i=0;i<data.length;i+=4){data[i]=(i+seed)%256;data[i+1]=seed;data[i+2]=255-seed;data[i+3]=(i/4)%3?255:0;}
 return codec.encode({width,height,data});
};
const inspect=bytes=>{const {width,height}=codec.decode(bytes);return {width,height};};
const cases=[];
async function test(name,fn){await fn();cases.push(name);}
async function main(){
 await test('three adjacent edges compose A to D without direct rule',async()=>{
  assert.equal(chain.route(versions[0],versions[3],component).length,3);
  assert.equal(catalog.edges.some(e=>e.from===versions[0]&&e.to===versions[3]),false);
  const input=new E.Tree([[old,image()]]),before=await E.treeHash(input);
  const a=await chain.convert(input,{from:versions[0],to:versions[3],inspect});
  let step=input;
  for(let i=1;i<versions.length;i++)step=(await chain.convert(step,{from:versions[i-1],to:versions[i],inspect})).tree;
  assert.equal(await E.treeHash(a.tree),await E.treeHash(step));
  assert.equal(await E.treeHash(input),before);assert.equal(a.report.journal.length,3);
  assert.equal(a.report.readyToApply,false);assert.equal(a.report.status,'converted-catalogued-scope');
 });
 await test('inverse route restores arbitrary art byte for byte',async()=>{
  for(const seed of [5,97]){
   const input=new E.Tree([[old,image(seed)]]),forward=await chain.convert(input,{to:versions[3],inspect});
   const inverse=await chain.convert(forward.tree,{from:versions[3],to:versions[0],inspect});
   assert.equal(await E.treeHash(inverse.tree),await E.treeHash(input));
   assert.ok(inverse.report.journal.every(s=>s.reverse));
  }
 });
 await test('equal signatures report candidates instead of inventing exact version',async()=>{
  const result=chain.identify([{path:current,dimensions:{width:512,height:256}}]);
  assert.deepEqual(result.components[0].candidates,versions.slice(1));
  assert.equal(result.components[0].status,'compatible-candidates');assert.equal(result.hostVersionInferred,false);
  const converted=await chain.convert(new E.Tree([[current,image()]]),{to:versions[0],inspect});
  assert.deepEqual(converted.report.plans[0].candidates,versions.slice(1));
 });
 await test('older BJ names remain unknown rather than guessed as 5.8',async()=>{
  const id=chain.identify([{path:'img/body/basenoarms-m.png',dimensions:{width:512,height:256}}]);
  assert.equal(id.components[0].status,'unknown');assert.equal(id.uncovered.length,1);
  await assert.rejects(()=>chain.convert(new E.Tree([['img/body/basenoarms-m.png',image()]]),{to:versions[3],inspect}),/no-or-duplicate-selected-components/);
 });
 await test('mixed old and new component paths block atomically',async()=>{
  const tree=new E.Tree([[old,image()],[current,image(2)]]),hash=await E.treeHash(tree);
  await assert.rejects(()=>chain.convert(tree,{to:versions[3],inspect}),/mixed-or-unsupported/);
  assert.equal(await E.treeHash(tree),hash);
 });
 await test('uncovered assets are retained and result stays partial',async()=>{
  const unknown='img/clothes/custom.png',bytes=image(7),r=await chain.convert(new E.Tree([[old,image()],[unknown,bytes]]),{to:versions[3],inspect});
  assert.equal(r.report.status,'partial');assert.deepEqual(r.report.uncovered,[unknown]);
  assert.deepEqual(r.tree.files.get(unknown),bytes);assert.equal(r.report.readyToApply,false);
 });
 await test('actual decode, layout mismatch, wrong origin and unknown target refuse',async()=>{
  await assert.rejects(()=>chain.convert(new E.Tree([[old,image(1,516)]]),{to:versions[3],inspect}),/layout-unverified/);
  await assert.rejects(()=>chain.convert(new E.Tree([[old,new Uint8Array([1,2,3])]]),{to:versions[3],inspect}));
  await assert.rejects(()=>chain.convert(new E.Tree([[old,image()]]),{from:versions[1],to:versions[3],inspect}),/source-version-mismatch/);
  await assert.rejects(()=>chain.convert(new E.Tree([[old,image()]]),{to:'9.9',inspect}),/unknown-target-version/);
  await assert.rejects(()=>chain.convert(new E.Tree([[old,image()]]),{to:versions[3]}),/decoder-required/);
 });
 await test('cancel after first hop publishes no partial result or input mutation',async()=>{
  const tree=new E.Tree([[old,image()]]),before=await E.treeHash(tree),ac=new AbortController();let count=0;
  await assert.rejects(()=>chain.convert(tree,{to:versions[3],inspect,signal:ac.signal,onProgress:()=>{count++;ac.abort();}}),e=>e.name==='AbortError');
  assert.equal(count,1);assert.equal(await E.treeHash(tree),before);
 });
 await test('backup, output and original bytes have independent ownership',async()=>{
  const tree=new E.Tree([[old,image()]]),r=await chain.convert(tree,{to:versions[3],inspect});
  r.tree.files.get(current)[0]^=255;
  assert.equal(await E.treeHash(tree),r.report.inputHash);
  const restored=await V.restoreBackup(r.backup,{expectedHash:r.report.inputHash});
  restored.files.get(old)[0]^=255;
  assert.equal(await E.treeHash(r.backup.tree),r.report.inputHash);
  r.backup.tree.files.get(old)[0]^=255;
  await assert.rejects(()=>V.restoreBackup(r.backup),/integrity-mismatch/);
 });
 await test('component-specific route cannot invent coverage or silently drop selected scope',async()=>{
  await assert.rejects(()=>chain.convert(new E.Tree([[old,image()]]),{to:versions[3],inspect,components:[component,'missing']}),/component-input-missing/);
  const disconnected=structuredClone(catalog);disconnected.edges.pop();
  assert.throws(()=>V.create(disconnected).route(versions[0],versions[3],component),/no-version-route/);
  await assert.rejects(()=>V.create(disconnected).convert(new E.Tree([[old,image()]]),{to:versions[3],inspect}),/no-version-route/);
 });
 await test('catalog rejects unsupported loss, missing evidence and cross-component overlap',async()=>{
  const bad=structuredClone(catalog);bad.edges[0].operation='crop';assert.throws(()=>V.create(bad),/unsupported-edge/);
  bad.edges[0].operation='preserve-layout';bad.components[0].contracts[versions[1]].slots.head.width++;
  assert.throws(()=>V.create(bad),/layout-change-needs-explicit-converter/);
  const proof=structuredClone(catalog);proof.edges[0].evidence=['missing'];assert.throws(()=>V.create(proof),/evidence-missing/);
  const overlap=structuredClone(catalog);overlap.components.push({...overlap.components[0],id:'overlap'});assert.throws(()=>V.create(overlap),/overlapping-components/);
 });
 await test('colliding swaps use a simultaneous edge transaction',async()=>{
  const c=structuredClone(catalog),slots=c.components[0].contracts;
  for(const v of versions)slots[v].slots={a:{path:'img/a.png',width:512,height:256},b:{path:'img/b.png',width:512,height:256}};
  for(const v of versions.slice(1))[slots[v].slots.a.path,slots[v].slots.b.path]=[slots[v].slots.b.path,slots[v].slots.a.path];
  const x=image(1),y=image(2),input=new E.Tree([['img/a.png',x],['img/b.png',y]]);
  await assert.rejects(()=>V.create(c).convert(input,{to:versions[3],inspect}),/ambiguous-source/);
  const r=await V.create(c).convert(input,{from:versions[0],to:versions[3],inspect});
  assert.deepEqual(r.tree.files.get('img/a.png'),y);assert.deepEqual(r.tree.files.get('img/b.png'),x);
 });
 await test('three genuinely different path contracts compose and reverse',async()=>{
  const c=structuredClone(catalog);
  for(let i=0;i<versions.length;i++)c.components[0].contracts[versions[i]].slots={head:{path:`img/stage-${i}.png`,width:512,height:256}};
  const graph=V.create(c),input=new E.Tree([['img/stage-0.png',image(42)]]);
  const converted=await graph.convert(input,{to:versions[3],inspect});
  assert.deepEqual(converted.report.journal.map(s=>s.moves[0].dst),['img/stage-1.png','img/stage-2.png','img/stage-3.png']);
  const back=await graph.convert(converted.tree,{to:versions[0],inspect});
  assert.equal(await E.treeHash(back.tree),await E.treeHash(input));
 });
 await test('failure at a later hop cannot leak the earlier rename',async()=>{
  const c=structuredClone(catalog);
  for(let i=0;i<versions.length;i++)c.components[0].contracts[versions[i]].slots={head:{path:`img/stage-${i}.png`,width:512,height:256}};
  const graph=V.create(c),input=new E.Tree([['img/stage-0.png',image()],['img/stage-2.png/extra.png',image(9)]]),before=await E.treeHash(input);let count=0;
  await assert.rejects(()=>graph.convert(input,{to:versions[3],inspect,onProgress:()=>{count++;}}),/directory-collision/);
  assert.equal(count,1);assert.equal(await E.treeHash(input),before);
 });
 await test('unsafe and non-img paths are refused before a result is returned',async()=>{
  const input=new E.Tree([[old,image()],['boot.json',new Uint8Array([1])]]);
  await assert.rejects(()=>chain.convert(input,{to:versions[3],inspect}),/outside-img/);
  const c=structuredClone(catalog);c.components[0].contracts[versions[0]].slots.head.path='img/../secret.png';
  assert.throws(()=>V.create(c),/unsafe-path/);
 });
 await test('catalog cloned and browser build exposes same pure API',async()=>{
  const mutable=structuredClone(catalog),isolated=V.create(mutable);mutable.edges.length=0;
  assert.equal(isolated.route(versions[0],versions[3],component).length,3);
  const context={DBMEngine:E};vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/version-chain.js'),'utf8'),context);
  assert.equal(context.DBMVersionChain.create(catalog).route(versions[0],versions[3],component).length,3);
 });
 console.log('PASS version chain:',cases.length,'cases');
 fs.mkdirSync(path.join(__dirname,'../reports'),{recursive:true});
 fs.writeFileSync(path.join(__dirname,'../reports/version-chain-tests.json'),JSON.stringify({status:'passed',cases},null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
