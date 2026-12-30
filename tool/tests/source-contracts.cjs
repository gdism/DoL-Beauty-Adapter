'use strict';
const assert=require('assert/strict'),fs=require('fs'),path=require('path');
const S=require('../tools/source-contracts.cjs'),{compile,hostsFor}=require('../tools/certify-source.cjs');
const VC=require('../src/version-contracts.js'),E=require('../src/engine.js'),PNG=require('../vendor/pngjs/browser.js').PNG,codec=E.pngCodec(PNG);
const V=require('../src/version-chain.js');
const root=path.join(__dirname,'../reports/source-contract-tests-'+Date.now());fs.mkdirSync(root,{recursive:true});
let count=0;const test=async(name,fn)=>{await fn();console.log('PASS '+name);count++;};
const source=(folder='old',condition='options.enabled',extra='')=>`Renderer.CanvasModels.main={width:8,height:8,frames:2,scale:false,layers:{base:{showfn(options){return ${condition};},srcfn(options){if(!options.enabled)return '';return \`img/${folder}/\${options.kind}.png\`;}${extra}}}};`;
const row=text=>S.analyze(text).consumers[0];
function fixture(sources=[source(),source('new')],overrides={}){
 const out=path.join(root,'case-'+fs.readdirSync(root).length);fs.mkdirSync(out);
 const versions=[],auditVersions=[],features={};
 for(let i=0;i<sources.length;i++){
  const id='v'+i,text=sources[i];fs.writeFileSync(path.join(out,id+'.js'),text);
  const archiveSha256=S.hash('archive'+i),assetPath=overrides.paths?.[i]||'img/'+(i?'new':'old')+'/soft.png',assetSha=S.hash('asset'+i);
  features[assetSha]={status:'decoded',format:'PNG',frames:1,width:16,height:8,...overrides.feature,...overrides.features?.[i]};
  const manifest={inventoryComplete:true,archiveSha256,files:overrides.noTarget&&i===1?[]:[{path:assetPath,sha256:assetSha}]};
  const bytes=JSON.stringify(manifest);fs.writeFileSync(path.join(out,id+'.manifest.json'),bytes);
  auditVersions.push({id,manifestSha256:S.hash(manifest.files.map(r=>[r.path,r.sha256]))});
  const modules=[{file:id+'.js',sourcePath:'model.js',sha256:S.hash(text)}];
  if(!overrides.noRenderer){const renderer=overrides.rendererSources?.[i]||'const fixtureRasterSemantics=1;',file=id+'.renderer.js';fs.writeFileSync(path.join(out,file),renderer);modules.push({file,sourcePath:'game/renderer.js',sha256:S.hash(renderer),length:renderer.length});}
  versions.push({id,archiveSha256,userScriptSha256:S.hash(text),userScriptLength:text.length,modules});
 }
 fs.writeFileSync(path.join(out,'index.json'),JSON.stringify({versions}));fs.writeFileSync(path.join(out,'chain.json'),JSON.stringify({status:'complete-file-inventory',versions:auditVersions}));fs.writeFileSync(path.join(out,'image-features.json'),JSON.stringify({features}));
 return {sourceIndex:path.join(out,'index.json'),auditChain:path.join(out,'chain.json'),out};
}
(async()=>{
 await test('path-only change matches; branch and filter changes do not',()=>{
  assert(S.matchConsumers(row(source()),row(source('new'))).compatible);
  assert(!S.matchConsumers(row(source()),row(source('new','!options.enabled'))).compatible);
  assert(!S.matchConsumers(row(source()),row(source('new','options.enabled',',alpha:0.5'))).compatible);
 });
 await test('path string in a condition is not normalized as an output',()=>{
  const a=source().replace('if(!options.enabled)',"if(options.kind==='img/guard-a.png')"),b=a.replaceAll('old/','new/').replace('guard-a','guard-b');
  assert(!S.matchConsumers(row(a),row(b)).compatible);assert.equal(row(a).patterns.length,1);
 });
 await test('capture consistency, case sensitivity and binding traversal rejection',()=>{
  const p=row(source()).patterns[0],values=S.matchPattern(p,'img/old/Soft.png');assert(values);
  assert.equal(S.renderPattern(p,values),'img/old/Soft.png');assert.equal(S.matchPattern(p,'img/OLD/Soft.png'),null);
  assert.throws(()=>S.renderPattern(p,{[p.parameters[0].key]:'a/b'}),/invalid-pattern-binding/);
  const twice={quasis:['img/','/','.png'],parameters:[p.parameters[0],p.parameters[0]]};
  assert(S.matchPattern(twice,'img/soft/soft.png'));assert.equal(S.matchPattern(twice,'img/soft/hard.png'),null);
  const digits={...twice,quasis:['img/','/','2.png']};assert(S.matchPattern(digits,'img/soft/soft2.png'));assert.equal(S.matchPattern(digits,'img/soft/hard2.png'),null);
 });
 await test('effectful and global consumers remain unverified; factories stay explicit',()=>{
  assert(!row(source().replace('options.kind','V.kind')).sourceReviewEligible);
  assert(!row(source().replace('return `img/','options.enabled=false;return `img/')).sourceReviewEligible);
  assert(!row(source().replace('return `img/','delete options.foo;return `img/')).sourceReviewEligible);
  const report=S.analyze('Renderer.CanvasModels.main=makeModel();');assert.equal(report.consumers.length,0);assert.equal(report.unsupported[0].reason,'dynamic-model-definition');
 });
 await test('witness hints include switch enums, optional booleans and numeric visibility ranges',()=>{
  const r=row(source().replace('return options.enabled;','return options.visible && options.level>1;').replace("if(!options.enabled)return '';", "switch(options.kind){case 'soft':break;case 'hard':break;default:return '';};"));
  assert(r.witnessHints['options.visible'].includes(true));assert(r.witnessHints['options.level'].includes(2));assert(r.witnessHints['options.kind'].includes('hard'));
 });
 await test('compiler emits source-reviewed frame-aligned mapping without artist fingerprints',()=>{
  const result=compile(fixture());assert.equal(result.catalog.edges.length,1);assert.equal(result.catalog.edges[0].status,'source-reviewed');
  const slot=result.catalog.components[0].contracts.v1.slots.asset;assert.equal(slot.path,'img/new/soft.png');assert.equal(slot.frameWidth,8);assert.equal(slot.format,'PNG');assert.equal(slot.animated,false);assert(!('sha256' in slot));
 });
 await test('missing target, animation, sub-frame strip and semantic drift do not certify',()=>{
  for(const f of [fixture(undefined,{noTarget:true}),fixture(undefined,{feature:{frames:2}}),fixture(undefined,{feature:{width:7}}),fixture([source(),source('new','!options.enabled')])]){
   const result=compile(f);assert.equal(result.catalog.edges.length,0);assert(result.pending.length);
  }
 });
 await test('module and inventory tampering abort compilation',()=>{
  let f=fixture();fs.appendFileSync(path.join(f.out,'v0.js'),' ');assert.throws(()=>compile(f),/module-integrity/);
  f=fixture();const file=path.join(f.out,'v1.manifest.json'),manifest=JSON.parse(fs.readFileSync(file));manifest.files[0].sha256='0'.repeat(64);fs.writeFileSync(file,JSON.stringify(manifest));assert.throws(()=>compile(f),/manifest-integrity/);
 });
 await test('host source scope includes renderer core and consumers, without claiming translated text identity',()=>{
  const modules=['game/renderer.js','game/canvasmodel.js','game/canvasmodel-editor.js','game/story.js','game/my-model.js'].map(sourcePath=>({sourcePath,length:10,sha256:S.hash(sourcePath)}));
  const h=hostsFor({versions:[{id:'v',modules}]},[{version:'v',source:'game/my-model.js'}]).v;
  assert.deepEqual(h.modules.map(m=>m.sourcePath),['game/renderer.js','game/canvasmodel.js','game/my-model.js']);
  assert.equal(h.sourceScope,'rendering-core-and-catalogued-consumers');assert.equal(h.originalModuleCount,5);
 });
 const fn=function srcfn(options){return `img/test/${options.kind}.png`;},text='original game 😀',role={id:'main.base.srcfn',model:'main',layer:'base',geometry:{width:8,height:8,frames:2,scale:false},layerGeometry:{width:8,height:8,frames:2,scale:false},functionHashes:{srcfn:S.hash(String(fn))},helpers:{}};
 const catalog={hosts:{v:{userScriptSha256:S.hash(text),userScriptLength:text.length}},components:[{id:'body',contracts:{v:{roles:[role]}}}]};
 const environment={document:{getElementById:()=>({textContent:text+'\n/* appended mod */'})},Renderer:{CanvasModels:{main:{width:8,height:8,frames:2,scale:false,layers:{base:{srcfn:fn}}}}}};
 await test('runtime gate recognizes original script prefix despite appended mods',async()=>{
  const receipt=await VC.verify({catalog,version:'v',environment});assert(receipt.ok);assert.equal(receipt.checkedFunctions,1);assert.equal(receipt.catalogHash,await E.hash(JSON.stringify(catalog)));
 });
 await test('live consumer/geometry and original script mutations reject host contract',async()=>{
  const model=environment.Renderer.CanvasModels.main;model.layers.base.srcfn=()=>'';assert(!(await VC.verify({catalog,version:'v',environment})).ok);model.layers.base.srcfn=fn;
  model.width=9;assert(!(await VC.verify({catalog,version:'v',environment})).ok);model.width=8;
  environment.document.getElementById=()=>({textContent:'changed'+text});assert(!(await VC.verify({catalog,version:'v',environment})).ok);
 });
 await test('module boundaries tolerate loader blank lines while preserving content and uniqueness',async()=>{
  const c=structuredClone(catalog);c.hosts.v.modules=[{sourcePath:'game/a.js',sha256:S.hash('const a=1;'),length:10,allowAppend:false},{sourcePath:'game/b.js',sha256:S.hash('const b=2;'),length:10,allowAppend:true}];
  const script='/* twine-user-script #1: "game/a.js" */\r\nconst a=1;\r\n\r\n\r\n/* twine-user-script #2: "game/b.js" */\nconst b=2;\n/* appended mod */';
  environment.document.getElementById=()=>({textContent:script});assert((await VC.verify({catalog:c,version:'v',environment})).ok);
  for(const changed of [script.replace('a=1','a=9'),script+'\n/* twine-user-script #3: "game/a.js" */const a=1;',script.replace('const a=1;','const a=1;extra();')]){
   environment.document.getElementById=()=>({textContent:changed});assert(!(await VC.verify({catalog:c,version:'v',environment})).ok);
  }
 });
 await test('PNG inspection decodes bytes and exposes animation for contract rejection',()=>{
  const bytes=codec.encode({width:16,height:8,data:new Uint8Array(16*8*4).fill(255)});assert.deepEqual(VC.inspectPNG(bytes,codec),{width:16,height:8,format:'PNG',animated:false});
  assert.throws(()=>VC.inspectPNG(new Uint8Array([71,73,70]),codec),/static-png/);
  assert.throws(()=>VC.inspectPNG(bytes.slice(0,-1),codec),/truncated|incomplete/);
  assert.throws(()=>VC.inspectPNG(new Uint8Array([...bytes,1]),codec),/trailing/);
 });
 await test('a valid APNG control chunk cannot pass a static PNG schema',async()=>{
  const bytes=Buffer.from(codec.encode({width:16,height:8,data:new Uint8Array(16*8*4).fill(255)}));
  const body=Buffer.alloc(12);body.write('acTL');body.writeUInt32BE(2,4);body.writeUInt32BE(0,8);
  let crc=0xffffffff;for(const b of body){crc^=b;for(let i=0;i<8;i++)crc=crc&1?(crc>>>1)^0xedb88320:crc>>>1;}
  const chunk=Buffer.alloc(20);chunk.writeUInt32BE(8);body.copy(chunk,4);chunk.writeUInt32BE((crc^0xffffffff)>>>0,16);
  const apng=Buffer.concat([bytes.subarray(0,33),chunk,bytes.subarray(33)]);assert.equal(VC.inspectPNG(apng,codec).animated,true);
  const graph=V.create(compile(fixture()).catalog),input=new E.Tree([['img/old/soft.png',apng]]);
  await assert.rejects(()=>graph.convert(input,{from:'v0',to:'v1',inspect:b=>VC.inspectPNG(b,codec)}),/component-version-unresolved/);
  await assert.rejects(()=>graph.convert(new E.Tree([['img/old/soft.png',bytes]]),{from:'v0',to:'v1',inspect:b=>codec.decode(b)}),/component-version-unresolved/);
 });
 await test('different proof metadata does not invent asset-schema ambiguity',async()=>{
  const c=compile(fixture()).catalog,component=c.components[0];c.versions.splice(1,0,'v0b');
  component.contracts.v0b=structuredClone(component.contracts.v0);component.contracts.v0b.roles[0].functionSourceHash='f'.repeat(64);component.contracts.v0b.slots.asset=Object.fromEntries(Object.entries(component.contracts.v0b.slots.asset).reverse());
  c.edges.push({...c.edges[0],id:'same-layout-proof',from:'v0b',to:'v1'});
  const bytes=codec.encode({width:16,height:8,data:new Uint8Array(16*8*4).fill(193)}),input=new E.Tree([['img/old/soft.png',bytes]]);
  const result=await V.create(c).convert(input,{to:'v1',inspect:b=>VC.inspectPNG(b,codec)});
  assert.equal(result.report.plans[0].candidates.length,2);assert.equal(result.report.readyToApply,false);assert.deepEqual(result.tree.files.get('img/new/soft.png'),bytes);
  c.edges.pop();await assert.rejects(()=>V.create(c).convert(input,{to:'v1',inspect:b=>VC.inspectPNG(b,codec)}),/ambiguous-source-route-unavailable/);
 });
 await test('model-height schemas accept unseen authors at different resolutions without changing bytes',async()=>{
  const c=compile(fixture([source().replace('scale:false','scale:true'),source('new').replace('scale:false','scale:true')])).catalog,graph=V.create(c);
  assert.equal(c.components[0].contracts.v0.slots.asset.scaling,'model-height');
  for(const [width,height,seed]of [[16,8,31],[32,16,77],[48,24,203]]){
   const data=new Uint8Array(width*height*4);for(let i=0;i<data.length;i++)data[i]=(i*seed+31)%256;
   const bytes=codec.encode({width,height,data}),input=new E.Tree([['img/old/soft.png',bytes]]),result=await graph.convert(input,{to:'v1',inspect:b=>VC.inspectPNG(b,codec)});
   assert.deepEqual(result.tree.files.get('img/new/soft.png'),bytes);assert.equal(await E.treeHash(await V.restoreBackup(result.backup)),await E.treeHash(input));
  }
  const wrong=codec.encode({width:33,height:16,data:new Uint8Array(33*16*4)});
  await assert.rejects(()=>graph.convert(new E.Tree([['img/old/soft.png',wrong]]),{to:'v1',inspect:b=>VC.inspectPNG(b,codec)}),/component-version-unresolved/);
 });
 await test('a shared fixed-scale consumer keeps every artist on the exact layout contract',async()=>{
  const a=source().replace('scale:false','scale:true'),b=source('new').replace('scale:false','scale:true');
  const fixed=s=>s.replace('CanvasModels.main','CanvasModels.fixed').replace('scale:true','scale:false');
  const c=compile(fixture([a+fixed(a),b+fixed(b)])).catalog,slot=c.components[0].contracts.v0.slots.asset;assert.equal(slot.scaling,undefined);assert.equal(c.components[0].contracts.v0.roles.length,2);
  const bytes=codec.encode({width:32,height:16,data:new Uint8Array(32*16*4)});
  await assert.rejects(()=>V.create(c).convert(new E.Tree([['img/old/soft.png',bytes]]),{to:'v1',inspect:b=>VC.inspectPNG(b,codec)}),/component-version-unresolved/);
 });
 await test('live preprocessing mutations reject the model contract',async()=>{
  const fn=function preprocess(options){return options;},r=structuredClone(role);r.modelFunctionHashes={preprocess:S.hash(String(fn))};
  const c={hosts:catalog.hosts,components:[{id:'body',contracts:{v:{roles:[r]}}}]};
  environment.document.getElementById=()=>({textContent:text});environment.Renderer.CanvasModels.main.preprocess=fn;
  assert((await VC.verify({catalog:c,version:'v',environment})).ok);environment.Renderer.CanvasModels.main.preprocess=()=>{};
  assert((await VC.verify({catalog:c,version:'v',environment})).issues.includes('runtime-model-function-mismatch:main.preprocess'));
 });
 await test('scaled inputs cannot pass through a route into a fixed-layout destination',async()=>{
  const c=compile(fixture([source().replace('scale:false','scale:true'),source('new').replace('scale:false','scale:true')])).catalog;
  delete c.components[0].contracts.v1.slots.asset.scaling;
  const bytes=codec.encode({width:32,height:16,data:new Uint8Array(32*16*4).fill(177)}),input=new E.Tree([['img/old/soft.png',bytes]]),hash=await E.treeHash(input);
  await assert.rejects(()=>V.create(c).convert(input,{from:'v0',to:'v1',inspect:b=>VC.inspectPNG(b,codec)}),/target-layout-needs-explicit-converter/);assert.equal(await E.treeHash(input),hash);
 });
 await test('nominal resolution changes compile into byte-preserving proportional contracts',async()=>{
  const src=folder=>source(folder).replace('scale:false','scale:true'),f=fixture([src('old'),src('new')],{features:[{width:16,height:8},{width:32,height:16}]});
  const c=compile(f).catalog,component=c.components[0];assert.equal(c.edges.length,1);assert.equal(component.contracts.v0.slots.asset.width,16);assert.equal(component.contracts.v1.slots.asset.width,32);assert.equal(component.contracts.v1.slots.asset.frameWidth,16);assert.equal(component.contracts.v0.slots.asset.scaling,'model-height');
  for(const [width,height,seed]of [[8,4,17],[16,8,73],[48,24,191]]){const bytes=codec.encode({width,height,data:new Uint8Array(width*height*4).map((_,i)=>(i*seed)%256)}),input=new E.Tree([['img/old/soft.png',bytes]]),forward=await V.create(c).convert(input,{to:'v1',inspect:b=>VC.inspectPNG(b,codec)}),backward=await V.create(c).convert(forward.tree,{to:'v0',inspect:b=>VC.inspectPNG(b,codec)});assert.deepEqual(forward.tree.files.get('img/new/soft.png'),bytes);assert.equal(await E.treeHash(backward.tree),await E.treeHash(input));assert.equal(forward.report.readyToApply,false);}
 });
 await test('different nominal resolutions retain equivalent origin candidates and compose A B C',async()=>{
  const src=folder=>source(folder).replace('scale:false','scale:true'),f=fixture([src('old'),src('old'),src('new')],{paths:['img/old/soft.png','img/old/soft.png','img/new/soft.png'],features:[{width:16,height:8},{width:32,height:16},{width:48,height:24}]}),c=compile(f).catalog,graph=V.create(c);
  assert.equal(c.edges.length,2);const bytes=codec.encode({width:64,height:32,data:new Uint8Array(64*32*4).fill(149)}),input=new E.Tree([['img/old/soft.png',bytes]]),auto=await graph.convert(input,{to:'v2',inspect:b=>VC.inspectPNG(b,codec)});assert.deepEqual(auto.report.plans[0].candidates,['v0','v1']);assert.equal(auto.report.plans[0].sourceExplicit,false);
  const direct=await graph.convert(input,{from:'v0',to:'v2',inspect:b=>VC.inspectPNG(b,codec)}),first=await graph.convert(input,{from:'v0',to:'v1',inspect:b=>VC.inspectPNG(b,codec)}),second=await graph.convert(first.tree,{from:'v1',to:'v2',inspect:b=>VC.inspectPNG(b,codec)});assert.equal(direct.report.journal.length,2);assert.equal(await E.treeHash(direct.tree),await E.treeHash(second.tree));assert.deepEqual(direct.tree.files.get('img/new/soft.png'),bytes);
 });
 await test('fixed and unsupported shared consumers block a nominal-resolution relaxation',()=>{
  const src=folder=>source(folder).replace('scale:false','scale:true'),a=src('old'),b=src('new');
  for(const extra of [s=>s.replace('CanvasModels.main','CanvasModels.fixed').replace('scale:true','scale:false'),s=>s.replace('CanvasModels.main','CanvasModels.unknown').replace('options.kind','V.kind')]){
   const c=compile(fixture([a+extra(a),b+extra(b)],{features:[{width:16,height:8},{width:32,height:16}]}));assert.equal(c.catalog.edges.length,0);assert.ok(c.pending.some(p=>p.reason==='layout-or-animation-needs-converter'));
  }
 });
 await test('frame-count, frame ordering and invalid strip metadata never pass preserve-layout',()=>{
  const src=folder=>source(folder).replace('scale:false','scale:true'),f=fixture([src('old'),src('new')],{features:[{width:8,height:8},{width:32,height:16}]});assert.equal(compile(f).catalog.edges.length,0);
  const base=compile(fixture()).catalog;let c=structuredClone(base),slot=c.components[0].contracts.v1.slots.asset;slot.nativeFrames=1;slot.frameWidth=16;assert.throws(()=>V.create(c),/layout-change-needs-explicit-converter/);
  c=structuredClone(base);c.components[0].contracts.v0.slots.asset.frameOrder=[0,1];c.components[0].contracts.v1.slots.asset.frameOrder=[1,0];assert.throws(()=>V.create(c),/layout-change-needs-explicit-converter/);
  c=structuredClone(base);c.components[0].contracts.v1.slots.asset.frameWidth=0;assert.throws(()=>V.create(c),/invalid-frame-layout/);
  c=structuredClone(base);c.components[0].contracts.v1.slots.asset.nativeFrames=3;assert.throws(()=>V.create(c),/invalid-frame-layout/);
 });
 await test('changed, missing or ambiguous renderer semantics cannot prove a resolution edge',()=>{
  const src=folder=>source(folder).replace('scale:false','scale:true');
  for(const overrides of [{noRenderer:true},{rendererSources:['const raster=1;','const raster=2;']}]){const c=compile(fixture([src('old'),src('new')],{...overrides,features:[{width:16,height:8},{width:32,height:16}]}));assert.equal(c.catalog.edges.length,0);assert.ok(c.pending.some(p=>p.reason==='renderer-semantics-unverified'));}
  const duplicate=fixture([src('old'),src('new')],{features:[{width:16,height:8},{width:32,height:16}]}),index=JSON.parse(fs.readFileSync(duplicate.sourceIndex));for(const v of index.versions)v.modules.push({...v.modules[1],sourcePath:'game/duplicate/renderer.js'});fs.writeFileSync(duplicate.sourceIndex,JSON.stringify(index));const blocked=compile(duplicate);assert.equal(blocked.catalog.edges.length,0);assert.ok(blocked.pending.some(p=>p.reason==='renderer-semantics-unverified'));
  assert.equal(S.analyze('const raster=1;',{sourcePath:'game/renderer.js'}).rendererSemanticsHash,S.analyze('// whitespace\n const raster = 1 ;',{sourcePath:'game/renderer.js'}).rendererSemanticsHash);
 });
 await test('source strips may contain more frames than the output canvas',async()=>{
  const src=folder=>source(folder).replace('scale:false','scale:true'),f=fixture([src('old'),src('mid'),src('new')],{paths:['img/old/soft.png','img/mid/soft.png','img/new/soft.png'],feature:{width:40,height:8}}),c=compile(f).catalog,graph=V.create(c);
  assert.equal(c.edges.length,2);assert.equal(c.components[0].contracts.v0.slots.asset.nativeFrames,5);
  for(const seed of [13,199])for(const scale of [0.5,1,2]){const width=40*scale,height=8*scale,bytes=codec.encode({width,height,data:new Uint8Array(width*height*4).map((_,i)=>(i*seed+31)%256)}),input=new E.Tree([['img/old/soft.png',bytes]]),direct=await graph.convert(input,{from:'v0',to:'v2',inspect:b=>VC.inspectPNG(b,codec)}),first=await graph.convert(input,{from:'v0',to:'v1',inspect:b=>VC.inspectPNG(b,codec)}),second=await graph.convert(first.tree,{from:'v1',to:'v2',inspect:b=>VC.inspectPNG(b,codec)}),back=await graph.convert(direct.tree,{from:'v2',to:'v0',inspect:b=>VC.inspectPNG(b,codec)});assert.equal(await E.treeHash(direct.tree),await E.treeHash(second.tree));assert.equal(await E.treeHash(back.tree),await E.treeHash(input));assert.deepEqual(direct.tree.files.get('img/new/soft.png'),bytes);assert.equal(direct.report.readyToApply,false);}
 });
 await test('partial strips preserve opaque tail pixels, backups and inverse bytes',async()=>{
  const c=compile(fixture(undefined,{feature:{width:18,height:8}})).catalog,graph=V.create(c),slot=c.components[0].contracts.v0.slots.asset;
  assert.equal(slot.nativeFrames,2);assert.equal(slot.trailingWidth,2);assert.equal(slot.scaling,undefined);
  for(const seed of [7,83]){const data=new Uint8Array(18*8*4).map((_,i)=>(i*seed)%256);for(let i=3;i<data.length;i+=4)data[i]=255;const bytes=codec.encode({width:18,height:8,data}),input=new E.Tree([['img/old/soft.png',bytes]]),result=await graph.convert(input,{from:'v0',to:'v1',inspect:b=>VC.inspectPNG(b,codec)}),back=await graph.convert(result.tree,{from:'v1',to:'v0',inspect:b=>VC.inspectPNG(b,codec)});assert.deepEqual(result.tree.files.get('img/new/soft.png'),bytes);assert.equal(await E.treeHash(back.tree),await E.treeHash(input));assert.equal(await E.treeHash(await V.restoreBackup(result.backup)),await E.treeHash(input));}
  const doubled=codec.encode({width:36,height:16,data:new Uint8Array(36*16*4)});await assert.rejects(()=>graph.convert(new E.Tree([['img/old/soft.png',doubled]]),{to:'v1',inspect:b=>VC.inspectPNG(b,codec)}),/component-version-unresolved/);
 });
 await test('extended strips reject changed cores, missing frames and inconsistent shared uses',()=>{
  for(const width of [18,40])for(const overrides of [{noRenderer:true},{rendererSources:['const core=1;','const core=2;']}]){const result=compile(fixture(undefined,{...overrides,feature:{width,height:8}}));assert.equal(result.catalog.edges.length,0);assert(result.pending.some(p=>p.reason==='renderer-semantics-unverified'));}
  assert.equal(compile(fixture(undefined,{features:[{width:18,height:8},{width:24,height:8}]})).catalog.edges.length,0);
  const a=source(),b=source('new'),extra=s=>s.replace('CanvasModels.main','CanvasModels.other').replace('width:8','width:9');const result=compile(fixture([a+extra(a),b+extra(b)],{feature:{width:40,height:8}}));assert.equal(result.catalog.edges.length,0);assert(result.pending.some(p=>p.reason==='shared-strip-layout-unverified'));
 });
 await test('tail metadata cannot imply cropping, arbitrary scaling or extra full frames',()=>{
  const base=compile(fixture(undefined,{feature:{width:18,height:8}})).catalog;
  for(const value of [0,-1,1.5,8]){const c=structuredClone(base);c.components[0].contracts.v0.slots.asset.trailingWidth=value;assert.throws(()=>V.create(c),/invalid-frame-tail/);}
  let c=structuredClone(base);c.components[0].contracts.v0.slots.asset.scaling='model-height';assert.throws(()=>V.create(c),/invalid-frame-tail/);
  c=structuredClone(base);delete c.components[0].contracts.v0.slots.asset.trailingWidth;assert.throws(()=>V.create(c),/invalid-frame-layout/);
  c=structuredClone(base);c.components[0].contracts.v1.slots.asset.nativeFrames=1;c.components[0].contracts.v1.slots.asset.frameWidth=16;assert.throws(()=>V.create(c),/layout-change-needs-explicit-converter/);
 });
 await test('boolean preprocessing state hints stay separate from source eligibility',()=>{
  const a=source().replace('layers:', 'preprocess(options){options.enabled=T.demo;options.extra=T.demo&&V.options.feature;options.kind=external();},layers:');
  const r=row(a);assert.deepEqual(r.environmentHints,{'T.demo':[false,true]});assert.equal(r.sourceReviewEligible,true);
  const b=source().replace('layers:', 'preprocess(options){options.enabled=T.demo&&V.options.feature;},layers:');assert.deepEqual(row(b).environmentHints,{'T.demo':[false,true],'V.options.feature':[false,true]});
  for(const expr of ['readState()','T.demo+1','T[options.kind]','T.constructor.demo'])assert.deepEqual(row(source().replace('layers:',`preprocess(options){options.enabled=${expr};},layers:`)).environmentHints,{});
  const compiled=compile(fixture([a,a.replace('img/old/','img/new/')])).catalog;assert.deepEqual(compiled.components[0].contracts.v0.roles[0].environmentHints,{'T.demo':[false,true]});assert.equal(compiled.edges[0].status,'source-reviewed');
 });
 await test('unrelated finite unsupported paths no longer block fixed tails or proportional strips',()=>{
  const extra=source().replace('CanvasModels.main','CanvasModels.unknown').replace("if(!options.enabled)return '';return `img/old/${options.kind}.png`;", "const folder=options.kind.includes('x')?'unrelated':'other';return `img/${folder}/${options.kind}.png`;");
  for(const width of [18,40]){const a=source().replace('scale:false','scale:true'),b=source('new').replace('scale:false','scale:true'),r=compile(fixture([a+extra,b+extra],{feature:{width,height:8}}));assert.equal(r.catalog.edges.length,1);assert(r.pending.some(p=>p.consumer==='unknown.base.srcfn'&&p.reason==='unsupported-consumer'));assert(r.unsupportedPathAudit.every(p=>p.excluded===1&&p.possibleMatches===0));assert.equal(r.catalog.components[0].contracts.v0.slots.asset.scaling,width===18?undefined:'model-height');}
 });
 await test('reachable or mutable unknown directory expressions still block strip relaxation',()=>{
  const a=source(),b=source('new');
  for(const body of ["const folder=options.kind.includes('x')?'old':'new';return `img/${folder}/${options.kind}.png`;", "let folder=options.kind?'other':'unrelated';folder=options.target;return `img/${folder}/${options.kind}.png`;"]){const extra=source().replace('CanvasModels.main','CanvasModels.unknown').replace("if(!options.enabled)return '';return `img/old/${options.kind}.png`;",body),r=compile(fixture([a+extra,b+extra],{feature:{width:18,height:8}}));assert.equal(r.catalog.edges.length,0);assert(r.unsupportedPathAudit.some(p=>p.possibleMatches===1));assert(r.pending.some(p=>p.reason==='shared-strip-layout-unverified'));}
 });
 await test('finite envelope exclusions preserve unseen art and compose across three nominal resolutions',async()=>{
  const extra=source().replace('CanvasModels.main','CanvasModels.unknown').replace("if(!options.enabled)return '';return `img/old/${options.kind}.png`;", "const folder=options.kind.includes('x')?'unrelated':'other';return `img/${folder}/${options.kind}.png`;"),src=folder=>source(folder).replace('scale:false','scale:true')+extra;
  const r=compile(fixture([src('old'),src('mid'),src('new')],{paths:['img/old/soft.png','img/mid/soft.png','img/new/soft.png'],features:[{width:16,height:8},{width:32,height:16},{width:48,height:24}]})),c=r.catalog,graph=V.create(c);assert.equal(c.edges.length,2);assert.equal(r.pending.filter(p=>p.version&&p.reason==='unsupported-consumer').length,3);
  for(const seed of [11,193])for(const scale of [0.5,1,2]){const width=16*scale,height=8*scale,bytes=codec.encode({width,height,data:new Uint8Array(width*height*4).map((_,i)=>(i*seed+53)%256)}),input=new E.Tree([['img/old/soft.png',bytes]]),direct=await graph.convert(input,{from:'v0',to:'v2',inspect:b=>VC.inspectPNG(b,codec)}),first=await graph.convert(input,{from:'v0',to:'v1',inspect:b=>VC.inspectPNG(b,codec)}),second=await graph.convert(first.tree,{from:'v1',to:'v2',inspect:b=>VC.inspectPNG(b,codec)}),back=await graph.convert(direct.tree,{from:'v2',to:'v0',inspect:b=>VC.inspectPNG(b,codec)});assert.equal(direct.report.journal.length,2);assert.equal(await E.treeHash(direct.tree),await E.treeHash(second.tree));assert.equal(await E.treeHash(back.tree),await E.treeHash(input));assert.deepEqual(direct.tree.files.get('img/new/soft.png'),bytes);assert.equal(direct.report.readyToApply,false);}
 });
 await test('literal animation diagnostics never authorize changed trailing columns',()=>{
  const src=folder=>source(folder).replace('showfn(options)', 'animation:"idle",showfn(options)')+'Renderer.Animations.idle={frames:2,duration:1000};';
  const result=compile(fixture([src('old'),src('new')],{noRenderer:true,features:[{width:16,height:8},{width:18,height:8}]}));
  assert.equal(result.catalog.edges.length,0);assert(result.pending.some(p=>p.reason==='renderer-semantics-unverified'));
  assert.equal(result.layoutAudit.length,1);const item=result.layoutAudit[0];assert.equal(item.change,'trailing-columns-change');assert.equal(item.ruleEligible,false);
  assert.deepEqual(item.target.consumers[0].declaration.frameIndices,[0,1]);assert.equal(item.target.runtimeDomainProven,false);assert(result.frameAudit.every(v=>v.runtimeDomainProven===false));
 });
 await test('animation diagnostic failures cannot suppress catalogued consumers',()=>{
  const F=require('../tools/frame-contracts.cjs'),input=fixture(),before=compile(input),analyze=F.analyze;
  let after;try{F.analyze=()=>{throw Error('injected-frame-diagnostic-failure');};after=compile(input);}finally{F.analyze=analyze;}
  for(const name of ['catalog','pending','sourceReports','consumerAudit','unsupportedPathAudit','summary'])assert.deepEqual(after[name],before[name]);
  assert(after.frameAudit.every(v=>v.parseErrors.length===2&&v.parseErrors.every(e=>e.error.includes('injected-frame-diagnostic-failure'))));
 });
 await test('indirect-reference analysis failures cannot alter existing graph or frame evidence',()=>{
  const R=require('../tools/consumer-references.cjs'),input=fixture(),before=compile(input),analyze=R.analyze;let after;
  try{R.analyze=()=>{throw Error('injected-reference-failure');};after=compile(input);}finally{R.analyze=analyze;}
  for(const name of ['catalog','pending','sourceReports','consumerAudit','unsupportedPathAudit','frameAudit','layoutAudit','summary'])assert.deepEqual(after[name],before[name]);
  assert(after.referenceAudit.every(v=>!v.runtimeDomainProven&&v.parseErrors.length===2));
 });
 await test('return-shape audit failures cannot alter graph or other source evidence',()=>{
  const K=require('../tools/return-shapes.cjs'),input=fixture(),before=compile(input),analyze=K.analyze;let after;
  try{K.analyze=()=>{throw Error('injected-return-shape-failure');};after=compile(input);}finally{K.analyze=analyze;}
  for(const name of ['catalog','pending','sourceReports','consumerAudit','unsupportedPathAudit','frameAudit','layoutAudit','referenceAudit','summary'])assert.deepEqual(after[name],before[name]);
  assert(after.returnShapeAudit.every(v=>!v.runtimeDomainProven&&v.parseErrors.length===2));
 });
 await test('factory projection audit failures cannot alter previous graph or evidence',()=>{
  const G=require('../tools/factory-contracts.cjs'),input=fixture(),before=compile(input),analyze=G.analyze;let after;
  try{G.analyze=()=>{throw Error('injected-factory-audit-failure');};after=compile(input);}finally{G.analyze=analyze;}
  for(const name of ['catalog','pending','sourceReports','consumerAudit','unsupportedPathAudit','frameAudit','layoutAudit','referenceAudit','returnShapeAudit','summary'])assert.deepEqual(after[name],before[name]);
  assert(after.factoryAudit.every(v=>!v.runtimeDomainProven&&v.parseErrors.length===2));
 });
 await test('finite native tail families retain original widths across nominal layouts',async()=>{
  const result=compile(fixture(undefined,{features:[{width:16,height:8},{width:18,height:8}]})),c=result.catalog;
  assert.equal(c.edges.length,1);assert.equal(c.edges[0].operation,'preserve-layout');
  for(const v of ['v0','v1']){assert.deepEqual(c.components[0].contracts[v].slots.asset.tailWidths,[0,2]);assert.equal(c.components[0].contracts[v].slots.asset.scaling,undefined);}
  for(const width of [16,18]){const bytes=codec.encode({width,height:8,data:new Uint8Array(width*8*4).fill(173)}),r=await V.create(c).convert(new E.Tree([['img/old/soft.png',bytes]]),{to:'v1',inspect:b=>VC.inspectPNG(b,codec)});assert.deepEqual(r.tree.files.get('img/new/soft.png'),bytes);assert(!r.report.journal[0].transforms);}
  const d=compile(fixture(undefined,{features:[{width:18,height:8},{width:19,height:8}]})).catalog;assert.deepEqual(d.components[0].contracts.v0.slots.asset.tailWidths,[2,3]);V.validate(d);
 });
 await test('families stop at changed cores and retain pending boundary evidence',()=>{
  const a=source(),b=source('new'),c=source('last'),r=compile(fixture([a,b,c],{paths:['img/old/soft.png','img/new/soft.png','img/last/soft.png'],features:[{width:18,height:8},{width:16,height:8},{width:16,height:8}],rendererSources:['const r=1;','const r=1;','const r=2;']}));
  assert.equal(r.catalog.edges.length,1);assert(r.pending.some(p=>p.reason==='tail-family-region-or-boundary-unverified'));V.validate(r.catalog);
 });
 await test('unknown shared paths block a finite family despite matching nominal frame geometry',()=>{
  const other=source().replace('CanvasModels.main','CanvasModels.unknown').replace('return `img/old/${options.kind}.png`;','return `img/${unknown}/${options.kind}.png`;');
  const r=compile(fixture([source()+other,source('new')+other],{features:[{width:16,height:8},{width:18,height:8}]}));assert.equal(r.catalog.edges.length,0);assert(r.pending.some(p=>p.reason==='shared-strip-layout-unverified'));
 });
 await test('renderer protocol audit failures retain the previous strict graph',()=>{
  const P=require('../tools/renderer-protocol.cjs'),input=fixture(),before=compile(input),analyze=P.analyze;let after;
  try{P.analyze=()=>{throw Error('injected-renderer-protocol-failure');};after=compile(input);}finally{P.analyze=analyze;}
  for(const name of ['catalog','pending','sourceReports','consumerAudit','unsupportedPathAudit','frameAudit','layoutAudit','referenceAudit','returnShapeAudit','factoryAudit','summary'])assert.deepEqual(after[name],before[name]);
  assert(after.rendererProtocolAudit.every(v=>v.parseErrors.length===1&&!v.pixelSemanticsEquivalent&&!v.runtimeDomainProven));
 });
 await test('a reviewed protocol bridge preserves only the actual layout intersection',async()=>{
  const P=require('../tools/renderer-protocol.cjs'),analyze=P.analyze;let c;
  try{P.analyze=()=>({eligible:true,protocolHash:'e'.repeat(64),pixelSemanticsEquivalent:false,runtimeDomainProven:false});c=compile(fixture([source('old'),source('mid'),source('new')],{paths:['img/old/soft.png','img/mid/soft.png','img/new/soft.png'],features:[{width:16,height:8},{width:18,height:8},{width:16,height:8}],rendererSources:['const raster=1;','const raster=1;','const raster=2;']})).catalog;}finally{P.analyze=analyze;}
  assert.equal(c.edges.length,2);assert.equal(c.edges[1].operation,'preserve-matching-layout');assert.equal(c.edges[1].renderingTransition.pixelSemanticsEquivalent,false);
  const graph=V.create(c),input=new E.Tree([['img/old/soft.png',codec.encode({width:16,height:8,data:new Uint8Array(512).fill(177)})]]),r=await graph.convert(input,{from:'v0',to:'v2',inspect:b=>VC.inspectPNG(b,codec)});assert.deepEqual(r.tree.files.get('img/new/soft.png'),input.files.get('img/old/soft.png'));
  await assert.rejects(graph.convert(new E.Tree([['img/old/soft.png',codec.encode({width:18,height:8,data:new Uint8Array(576)})]]),{from:'v0',to:'v2',inspect:b=>VC.inspectPNG(b,codec)}),/target-layout-needs-explicit-converter/);
 });
 await test('a protocol profile cannot compensate for an unavailable full renderer extraction',()=>{
  const P=require('../tools/renderer-protocol.cjs'),analyze=P.analyze,old=S.analyze;let r;
  try{P.analyze=()=>({eligible:true,protocolHash:'e'.repeat(64)});S.analyze=(text,meta)=>meta?.sourcePath.endsWith('/renderer.js')?{consumers:[],helpers:[],models:[],unsupported:[]}:old(text,meta);r=compile(fixture(undefined,{features:[{width:18,height:8},{width:18,height:8}],rendererSources:['const r=1;','const r=2;']}));}finally{P.analyze=analyze;S.analyze=old;}
  assert.equal(r.catalog.edges.length,0);assert(r.pending.some(p=>p.reason==='renderer-semantics-unverified'));
 });
 console.log('PASS '+count+' source contract groups; outputs '+path.basename(root));
})().catch(error=>{console.error(error);process.exitCode=1;});
