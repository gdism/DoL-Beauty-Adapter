'use strict';
const assert=require('assert/strict'),crypto=require('crypto'),Zip=require('../vendor/jszip/jszip.min.js'),E=require('../src/engine.js'),X=require('../tools/export-host.cjs');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex'),codec=E.pngCodec(require('../vendor/pngjs/browser.js').PNG);
async function fixture(paths=['img/body/base-head.png']){const zip=new Zip(),data=new Uint8Array(512*256*4).fill(72),image=codec.encode({width:512,height:256,data});zip.file('boot.json',JSON.stringify({name:'DoLBeautyAdapterExport-123456abcdef',imgFileList:paths}));for(const p of paths)zip.file(p,image);return {zip,data};}
const packed=z=>z.generateAsync({type:'uint8array'}),cases=[];async function test(name,fn){await fn();cases.push(name);}
const R=require('../src/result-export.js'),hostSource='function create(owner,type){return {owner,type};}';
async function fullFixture({broken=false}={}){
 const f=await fixture(Array.from({length:10},(_,i)=>'img/'+i+'.png')),paths=Array.from({length:10},(_,i)=>'img/'+i+'.png');
 if(broken)f.zip.file('img/9.png',new Uint8Array([1,2]));f.zip.file('img/artwork.pdn','original attachment');
 const assets=[];for(const p of [...paths,'img/artwork.pdn'])assets.push({path:p,hash:hash(await f.zip.file(p).async('uint8array'))});
 const outputHash=hash(JSON.stringify(assets.map(a=>[a.path,a.hash]).sort())),name='DoLBeautyAdapterExport-'+outputHash.slice(0,12),scripts=R.scripts(name,hostSource);
 f.zip.file('boot.json',JSON.stringify({name,version:'1.0.0',styleFileList:[],scriptFileList_inject_early:['export-bootstrap.js'],scriptFileList:['export-runtime.js'],tweeFileList:[],imgFileList:paths,additionFile:['beauty-report.json','img/artwork.pdn'],addonPlugin:[],dependenceInfo:[{modName:'ModLoader',version:'>=2.100.0'}]}));
 f.zip.file('export-bootstrap.js',scripts.bootstrap);f.zip.file('export-runtime.js',scripts.runtime);f.zip.file('beauty-report.json',JSON.stringify({schema:1,assets,outputHash}));return f;
}
(async()=>{
 await test('independent expected RGBA comes from encoded PNG rather than a game loader',async()=>{const f=await fixture(),bytes=await packed(f.zip),r=await X.inspect(bytes,{expectedSHA256:hash(bytes)});assert.equal(r.controls[0].rgbaSHA256,hash(f.data));assert.equal(r.controls[0].width,512);});
 await test('wrong or missing exact export archive digest refuses before any browser',async()=>{const f=await fixture(),b=await packed(f.zip);await assert.rejects(()=>X.inspect(b),/export-archive-mismatch/);await assert.rejects(()=>X.inspect(b,{expectedSHA256:'a'.repeat(64)}),/export-archive-mismatch/);});
 await test('unknown boot, duplicate paths and oversized control scope refuse',async()=>{for(const paths of [[],['img/a.png','img/a.png'],Array.from({length:9},(_,i)=>'img/'+i+'.png')]){const f=await fixture(paths),b=await packed(f.zip);await assert.rejects(()=>X.inspect(b,{expectedSHA256:hash(b)}),/export-control-scope/);}const f=await fixture();f.zip.file('boot.json','{"name":"other","imgFileList":[]}');const b=await packed(f.zip);await assert.rejects(()=>X.inspect(b,{expectedSHA256:hash(b)}),/export-control-scope/);});
 await test('missing or malformed PNG controls and non-img paths are rejected',async()=>{for(const path of ['outside/a.png','img/a.png']){const f=await fixture([path]);f.zip.file(path,new Uint8Array([1,2]));const b=await packed(f.zip);await assert.rejects(()=>X.inspect(b,{expectedSHA256:hash(b)}));}const f=await fixture();f.zip.remove('img/body/base-head.png');const b=await packed(f.zip);await assert.rejects(()=>X.inspect(b,{expectedSHA256:hash(b)}),/export-control-size/);});
 await test('complete export verifies every declared byte while decoding only bounded explicit controls',async()=>{
  const f=await fullFixture(),bytes=await packed(f.zip),r=await X.inspect(bytes,{expectedSHA256:hash(bytes),controlPaths:['img/0.png'],hostSource});
  assert.equal(r.controls.length,1);assert.equal(r.manifest.images,10);assert.equal(r.manifest.attachments,1);assert.equal(r.manifest.files,11);assert.equal(r.manifest.status,'all-declared-file-bytes-verified');
  assert(r.manifest.assets.some(a=>a.path==='img/artwork.pdn'));assert.equal(r.controls[0].rgbaSHA256,hash(f.data));
 });
 await test('explicit controls must be unique, declared images and within the bounded limit',async()=>{
  const f=await fullFixture(),bytes=await packed(f.zip);
  for(const controls of [[],['img/0.png','img/0.png'],['img/missing.png'],['img/artwork.pdn'],Array.from({length:9},(_,i)=>'img/'+i+'.png')])await assert.rejects(()=>X.inspect(bytes,{expectedSHA256:hash(bytes),controlPaths:controls,hostSource}),/export-control-selection/);
  for(const maxControls of [0,33,1.5])await assert.rejects(()=>X.inspect(bytes,{expectedSHA256:hash(bytes),controlPaths:['img/0.png'],hostSource,maxControls}),/export-control-selection/);
 });
 await test('unselected original PNG bytes remain accounted without claiming they decoded',async()=>{
  const f=await fullFixture({broken:true}),bytes=await packed(f.zip),options={expectedSHA256:hash(bytes),hostSource};
  const r=await X.inspect(bytes,{...options,controlPaths:['img/0.png']});assert.equal(r.manifest.images,10);assert.equal(r.controls.length,1);
  await assert.rejects(()=>X.inspect(bytes,{...options,controlPaths:['img/9.png']}));
 });
 await test('changed unselected images, attachments, wrappers or undeclared files refuse before a browser',async()=>{
  for(const p of ['img/9.png','img/artwork.pdn','export-runtime.js','undeclared.js','beauty-report.json']){
   const f=await fullFixture();f.zip.file(p,'edited');const bytes=await packed(f.zip);
   await assert.rejects(()=>X.inspect(bytes,{expectedSHA256:hash(bytes),controlPaths:['img/0.png'],hostSource}),/export-full-manifest/);
  }
  const f=await fullFixture(),bytes=await packed(f.zip);
  await assert.rejects(()=>X.inspect(bytes,{expectedSHA256:hash(bytes),controlPaths:['img/0.png'],hostSource:hostSource+' '}),/export-full-manifest/);
 });
 console.log('PASS export-host',cases.length,'input/reference groups; no browser launched');
})().catch(e=>{console.error(e);process.exitCode=1;});
