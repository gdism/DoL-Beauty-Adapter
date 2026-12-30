const assert=require('assert/strict'),E=require('../src/engine.js'),W=require('../src/workspace.js'),F=require('../src/workflow.js'),S=require('../src/sources.js'),C=require('../src/version-contracts.js');
const catalog=require('../versions/schema-chain/body-core.json'),Zip=require('../vendor/jszip/jszip.min.js'),PNG=require('../vendor/pngjs/browser.js').PNG,codec=E.pngCodec(PNG);
const image=seed=>{const data=new Uint8Array(512*256*4);for(let i=0;i<data.length;i+=4)data.set([seed,i%255,91,255],i);return codec.encode({width:512,height:256,data});};
const inspect=b=>C.inspectPNG(b,codec),old='img/body/basehead.png',current='img/body/base-head.png';
function memory(){let root=null;const blobs=new Map();return {read:async()=>structuredClone(root),getBlob:async key=>structuredClone(blobs.get(key)),commit:async(expected,next,add,{signal}={})=>{if(signal?.aborted)throw new DOMException('cancel','AbortError');if((root?.revision||0)!==expected)throw Error('workspace-conflict');for(const [h,b]of add)blobs.set(h,new Uint8Array(b));root=structuredClone(next);}};}
function setup(extra={}){const workspace=W.create({store:memory(),catalogs:[catalog],inspect});return {workspace,flow:F.create({workspace,catalogs:[catalog],inspect,Zip,...extra})};}
const inventory=(id='pack',entries=[[old,image(23)]],extra={})=>({sourceId:id,name:id,kind:'synthetic',issues:[],assets:new Map(entries.map(([path,bytes])=>[path,{logicalPath:path,declared:true,read:async()=>bytes}])),...extra});
const file=(path,bytes)=>({name:path.split('/').at(-1),webkitRelativePath:path,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
const request=ids=>({sourceIds:ids,catalogId:catalog.id,to:catalog.versions.at(-1)});
const cases=[];async function test(name,fn){await fn();cases.push(name);}
(async()=>{
 await test('directory retains all img files, including unknown suffix and zero-byte files, without changing source',async()=>{
  const {workspace,flow}=setup(),art=image(31),misc=new Uint8Array([71,1,2]);const receipt=await flow.importDirectory([file('package/img/body/basehead.png',art),file('package/img/nested/material.xcf',misc),file('package/img/empty.dat',new Uint8Array())],{name:'Unseen artist'});assert.equal(receipt.status,'captured');
  const id=receipt.captured[0].sourceId,original=await workspace.readSource(id);assert.equal(original.tree.files.size,3);assert.deepEqual(original.tree.files.get('img/nested/material.xcf'),misc);assert.equal(original.tree.files.get('img/empty.dat').length,0);
  const versions=await flow.identify(id,{catalogId:catalog.id});assert.equal(versions.status,'partially-identified');assert.deepEqual(versions.candidates,[catalog.versions[0]]);assert.equal(versions.hostVersionInferred,false);
  const repaired=await flow.prepareSelected(request([id]));assert.equal(repaired.status,'partial');assert.equal(repaired.readyToApply,false);const r=await workspace.readResult(repaired.results[0].id);assert.ok(r.tree.files.has(current));assert.equal(r.tree.files.size,3);assert.deepEqual(r.tree.files.get(current),art);assert.equal(await E.treeHash(await workspace.restoreBackup(r.result.id)),await E.treeHash(original.tree));
 });
 await test('raw ZIP uses the same version chain and keeps all nested files',async()=>{
  const z=new Zip();z.file(old,image(52));z.file('img/misc/notes.txt','metadata');z.file('README.txt','outside img');const {workspace,flow}=setup(),r=await flow.importZip(await z.generateAsync({type:'uint8array'}),{name:'Artwork ZIP'});const source=await workspace.readSource(r.captured[0].sourceId);assert.equal(source.tree.files.size,2);assert.equal(new TextDecoder().decode(source.tree.files.get('img/misc/notes.txt')),'metadata');assert.deepEqual((await flow.identify(source.source.id,{catalogId:catalog.id})).candidates,[catalog.versions[0]]);
 });
 await test('BSA imported child links use remapped IDs and parent selection prepares child only',async()=>{
  const z=new Zip();z.file('boot.json',JSON.stringify({name:'Artist',imgFileList:[],addonPlugin:[{modName:'BeautySelectorAddon',addonName:'BeautySelectorAddon',params:{types:[{type:'theme',imgFileListFile:'theme/list.json'}]}}]}));z.file('theme/list.json',JSON.stringify([old]));z.file('theme/'+old,image(12));
  const {workspace,flow}=setup(),r=await flow.importZip(await z.generateAsync({type:'uint8array'}),{name:'BSA package'});assert.equal(r.status,'captured');const list=await workspace.list(),parent=list.sources.find(s=>s.container),child=list.sources.find(s=>!s.container);assert.equal(child.parentId,parent.id);assert.ok(parent.id.startsWith('["import"'));
  const result=await flow.prepareSelected(request([parent.id]));assert.equal(result.status,'prepared-catalogued-scope');assert.equal(result.results.length,1);assert.equal(result.results[0].sourceId,child.id);assert.deepEqual(result.containers,[parent.id]);assert.equal((await workspace.list()).sources.length,2);await assert.rejects(()=>workspace.prepareResult({sourceId:parent.id,catalogId:catalog.id,to:catalog.versions.at(-1)}),/container-not-convertible/);
 });
 await test('BSA unique namespaces retain unlisted nested bytes and empty files through conversion',async()=>{
  const z=new Zip(),boot={name:'Unseen artist',imgFileList:[],addonPlugin:[{modName:'BeautySelectorAddon',addonName:'BeautySelectorAddon',params:{types:['a','b'].map(type=>({type,imgFileListFile:type+'/list.json'}))}}]};z.file('boot.json',JSON.stringify(boot));
  for(const type of ['a','b']){z.file(type+'/list.json',JSON.stringify([old]));z.file(type+'/'+old,image(type==='a'?41:97));}z.file('a/img/deep/notes.xcf',new Uint8Array([11,3,8]));z.file('a/img/empty.dat',new Uint8Array());
  const {workspace,flow}=setup(),r=await flow.importZip(await z.generateAsync({type:'uint8array'}));assert.equal(r.status,'captured');const list=await workspace.list(),a=list.sources.find(s=>s.revision.metadata.type==='a'),b=list.sources.find(s=>s.revision.metadata.type==='b');assert.equal(a.revision.manifest.length,3);assert.equal(b.revision.manifest.length,1);
  const result=await flow.prepareSelected(request([a.id,b.id]));assert.equal(result.results.length,2);const converted=await workspace.readResult(result.results.find(x=>x.sourceId===a.id).id);assert.equal(converted.result.report.status,'partial');assert.deepEqual(converted.tree.files.get('img/deep/notes.xcf'),new Uint8Array([11,3,8]));assert.equal(converted.tree.files.get('img/empty.dat').length,0);
  const live=await S.host({completeImg:true,hierarchy:true,modUtils:{getModListNameNoAlias:()=>[boot.name],getMod:()=>({bootJson:boot}),getModZip:()=>({zip:z})}});assert(live.find(s=>s.type==='a').assets.has('img/deep/notes.xcf'));assert(!live.find(s=>s.type==='b').assets.has('img/deep/notes.xcf'));
 });
 await test('BSA shared namespaces require explicit ownership for every unlisted img file',async()=>{
  const z=new Zip();z.file('boot.json',JSON.stringify({name:'Shared artist',imgFileList:[],addonPlugin:[{modName:'BeautySelectorAddon',addonName:'BeautySelectorAddon',params:{types:['a','b'].map(type=>({type,imgFileListFile:type+'.json'}))}}]}));for(const type of ['a','b'])z.file(type+'.json',JSON.stringify([old]));z.file(old,image(13));
  const {workspace,flow}=setup();assert.equal((await flow.importZip(await z.generateAsync({type:'uint8array'}))).status,'captured');const before=await workspace.list();z.file('img/unknown.dat',new Uint8Array([7]));
  const bytes=await z.generateAsync({type:'uint8array'});await assert.rejects(()=>flow.importZip(bytes),/ambiguous-BSA-archive-owner/);assert.deepEqual(await workspace.list(),before);
  const legacy=await S.importZip(bytes,{Zip});assert.equal(legacy.filter(s=>s.type).length,2);
 });
 await test('live inventory captures all img bytes, real parent relations and excludes manager output',async()=>{
  const z=new Zip();z.file(old,image(44));z.file('img/misc/info.json','{}');const boot={imgFileList:[old]},context={modUtils:{getModListNameNoAlias:()=>['Artist','DoLBeautyManager'],getMod:()=>({bootJson:boot}),getModZip:()=>({zip:z})}};
  const {workspace,flow}=setup({getFingerprint:async()=>'live-host',getHostContext:()=>context}),r=await flow.captureLoaded();assert.equal(r.status,'captured');assert.equal(r.captured.length,1);const source=await workspace.readSource(r.captured[0].sourceId);assert.equal(source.revision.fingerprint,'live-host');assert.ok(source.tree.files.has('img/misc/info.json'));assert.equal(source.revision.metadata.modName,'Artist');
 });
 await test('bad reads block the entire source, while independent good sources have explicit receipts',async()=>{
  const bad=inventory('bad',[[old,image(4)],['img/missing.png',new Uint8Array([1])]]);bad.assets.get('img/missing.png').read=async()=>{throw Error('unreadable')};const {workspace,flow}=setup(),r=await flow.captureInventory([bad,inventory('good')]);assert.equal(r.status,'partial');assert.deepEqual(r.captured.map(s=>s.sourceId),['good']);assert.equal(r.failures[0].sourceId,'bad');assert.equal((await workspace.list()).sources.length,1);await assert.rejects(()=>workspace.readSource('bad'),/source-not-found/);
 });
 await test('code dependencies survive snapshot and no longer block image result preparation',async()=>{const {workspace,flow}=setup();await flow.captureInventory([inventory('pack',undefined,{nonImageDependencies:[{field:'scriptFileList',path:'main.js'}]})]);const r=await flow.prepareSelected(request(['pack']));assert.equal(r.results.length,1);assert.deepEqual((await workspace.readSource('pack')).revision.metadata.nonImageDependencies,[{field:'scriptFileList',path:'main.js'}]);});
 await test('runtime/archive mismatch stays recorded while retaining archive originals',async()=>{const {workspace,flow}=setup(),src=inventory();src.assets.get(old).runtimeRead=async()=>image(9);await flow.captureInventory([src]);const r=await flow.prepareSelected(request(['pack']));assert.equal(r.results.length,1);assert.equal((await workspace.readSource('pack')).revision.metadata.issues[0].code,'runtime-archive-mismatch');});
 await test('host mutation during read publishes no apparently current source',async()=>{
  let fp='before';const art=image(2),archive={file:()=>({async:async()=>{fp='after';return art;}}),forEach:fn=>fn(old,{dir:false})};const {workspace,flow}=setup({getFingerprint:async()=>fp,getHostContext:()=>({modUtils:{getModListNameNoAlias:()=>['Artist'],getMod:()=>({bootJson:{imgFileList:[old]}}),getModZip:()=>({zip:archive})}})});
  await assert.rejects(()=>flow.captureLoaded(),/upstream-changed-during-read/);assert.equal((await workspace.list()).sources.length,0);
 });
 await test('unknown origins and failed decoding retain original paths and bytes without forced conversion',async()=>{const {workspace,flow}=setup();await flow.captureInventory([inventory('unknown',[['img/old/custom.png',image(3)]]),inventory('invalid',[[old,new Uint8Array([1,2])]])]);const r=await flow.prepareSelected(request(['unknown','invalid']));assert.equal(r.results.length,2);for(const result of r.results){const {tree}=await workspace.readResult(result.id),original=await workspace.readSource(result.sourceId);assert.equal(await E.treeHash(tree),await E.treeHash(original.tree));assert.equal(result.report.items[0].processing,'unconverted');}});
 await test('case aliases remain recorded; duplicate exact logical paths cannot overwrite originals',async()=>{const {workspace,flow}=setup();await flow.captureInventory([inventory('case',[[old,image(1)],['img/body/BASEHEAD.png',image(2)]])]);const r=await flow.prepareSelected(request(['case']));assert.equal(r.results.length,1);assert((await workspace.readSource('case')).revision.metadata.issues.some(i=>i.code==='case-collision'));const dup=inventory('duplicate');dup.assets.set('alias',{logicalPath:old,declared:true,read:async()=>image(4)});assert.equal((await flow.captureInventory([dup])).status,'blocked');});
 await test('invalid inventory parent graph, cancellation and size limits publish nothing',async()=>{
  const {workspace,flow}=setup();await assert.rejects(()=>flow.captureInventory([inventory('child',undefined,{parentSourceId:'missing'})]),/invalid-inventory-parent/);const ac=new AbortController();await assert.rejects(()=>flow.captureInventory([inventory()],{signal:ac.signal,onProgress:()=>ac.abort()}),e=>e.name==='AbortError');assert.equal((await workspace.list()).sources.length,0);
  const limited=setup({maxTotalBytes:1});await assert.rejects(()=>limited.flow.captureInventory([inventory()]),/total-byte-limit/);assert.equal((await limited.workspace.list()).sources.length,0);
 });
 await test('legacy image-only import remains unchanged unless complete img inventory is requested',async()=>{
  const files=[file(old,image(8)),file('img/other.dat',new Uint8Array([1]))];assert.equal((await S.importDirectory(files))[0].assets.size,1);assert.equal((await S.importDirectory(files,{completeImg:true}))[0].assets.size,2);
 });
 await test('oversized header is not decoded and original bytes remain available for export',async()=>{const bytes=new Uint8Array(image(3)),view=new DataView(bytes.buffer);view.setUint32(16,100000);view.setUint32(20,100000);let called=false;assert.throws(()=>C.inspectPNG(bytes,{decode:()=>{called=true;throw Error('decoder called');}}),/decoded-pixel-limit/);assert.equal(called,false);const {workspace,flow}=setup();await flow.captureInventory([inventory('large',[[old,bytes]])]);const r=await flow.prepareSelected(request(['large']));assert.equal(r.results.length,1);assert.deepEqual((await workspace.readResult(r.results[0].id)).tree.files.get(old),bytes);});
 await test('verified host target is used only as destination and never as source-version evidence',async()=>{
  const {workspace,flow}=setup({getTargetVersion:async()=>catalog.versions.at(-1)});await flow.captureInventory([inventory()]);const r=await flow.prepareSelected({sourceIds:['pack'],catalogId:catalog.id});assert.equal(r.results[0].targetVersion,catalog.versions.at(-1));assert.deepEqual((await flow.identify('pack',{catalogId:catalog.id})).candidates,[catalog.versions[0]]);
  const unknown=setup({getTargetVersion:async()=>undefined});await unknown.flow.captureInventory([inventory()]);await assert.rejects(()=>unknown.flow.prepareSelected({sourceIds:['pack'],catalogId:catalog.id}),/unknown-target-version/);assert.equal((await unknown.workspace.list()).results.length,0);
 });
 await test('unchanged rescan reuses source revision and does not stale saved results',async()=>{
  const {workspace,flow}=setup();const a=await flow.captureInventory([inventory()]);await flow.prepareSelected(request(['pack']));const before=await workspace.list(),b=await flow.captureInventory([inventory()]);assert.equal(a.captured[0].revisionId,b.captured[0].revisionId);assert.equal((await workspace.list()).revision,before.revision);assert.equal((await workspace.list()).results[0].stale,false);
  await flow.captureInventory([inventory('pack',[[old,image(89)]])]);assert.equal((await workspace.list()).results[0].stale,true);
 });
 await test('file votes keep mixed layouts and count each image once',async()=>{
  const features={versions:['old','new'],rows:{[old]:{'512x256':1},[current]:{'256x128':2}}};
  const {flow}=setup({features});
  await flow.captureInventory([inventory('mixed',[[old,image(1)],[current,image(2)],['img/free.png',image(3)],['img/art.pdn',image(4)]])]);
  const report=await flow.identify('mixed',{catalogId:catalog.id});
  assert.equal(report.status,'mixed');assert.equal(report.files.total,3);
  assert.deepEqual(report.files.buckets.map(b=>b.count),[1,1,1]);
 });
 await test('scan filters script variants, patches, Twee and empty sources; CSS alone stays',async()=>{
  const fields=['scriptFileList_extra','tweeFileList','replacePatchList','styleFileList','empty'];
  const context={modUtils:{getModListNameNoAlias:()=>fields,getMod:name=>({bootJson:{[name]:['sample'],imgFileList:name==='empty'?[]:[old]}}),
   getModZip:name=>({zip:name==='empty'?new Zip():new Zip().file(old,image(1))})}};
  const {flow}=setup({getFingerprint:async()=>'host',getHostContext:()=>context});
  assert.equal((await flow.captureLoaded()).captured.length,1);
  assert.equal((await flow.captureLoaded({includeScripts:true})).captured.length,4);
 });
 await test('single and multiple converted source labels',async()=>{
  const read=async types=>S.host({hierarchy:true,modUtils:{getModListNameNoAlias:()=>['Deadwood-Reblooms'],getMod:()=>({bootJson:{addonPlugin:types.map(type=>({modName:'BeautySelectorAddon',addonName:'BeautySelectorAddon',params:{type,imgFileList:[old]}}))}})}});
  const one=await read(['converted-deadwoodreblooms']);
  assert.equal(one[1].name,'Deadwood-Reblooms');
  const multi=await read(['Deadwood-Reblooms-Images','Deadwood-Reblooms-Hair']);
  assert.deepEqual(multi.slice(1).map(s=>s.name),['Images','Hair']);
 });
 console.log('PASS workflow',cases.length,'groups');
})().catch(e=>{console.error(e);process.exitCode=1;});
