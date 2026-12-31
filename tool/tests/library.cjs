'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const E=require('../src/engine.js'),S=require('../src/sources.js'),W=require('../src/workspace.js');
const Zip=require('../vendor/jszip/jszip.min.js');
async function run(){
 let envelope=null;
 const blobs=new Map(),store={read:async()=>structuredClone(envelope),getBlob:async key=>blobs.get(key),
  commit:async(rev,data,items)=>{assert.equal(rev,envelope?.revision||0);envelope=structuredClone(data);for(const [k,v]of items)blobs.set(k,v);}};
 const ws=W.create({store}),archive=new Uint8Array([3,1,4]),tree=new E.Tree([['img/a.png',new Uint8Array([1,2])]]);
 const src=await ws.captureSource({tree,name:'A',kind:'import-directory',id:'a'},{archive});
 const lib=await ws.library();
 assert.equal(lib.revision,1);assert.deepEqual(await ws.blob(lib.data.packages[0].hash),archive);
 assert.equal(lib.data.packages[0].revision,src.revision.id);
 let enabled=['A','B','C'],disabled=[],injected=false,applied=null;
 const controller={listModIndexDB:async()=>enabled,loadHiddenModList:async()=>disabled,
  overwriteModIndexDBModList:async a=>{enabled=a;},overwriteModIndexDBHiddenModList:async a=>{if(injected){injected=false;throw Error('injected');}disabled=a;}};
 const bytes=await new Zip().file('boot.json',JSON.stringify({name:'B',imgFileList:['img/a.png']})).file('img/a.png',new Uint8Array([1,2])).generateAsync({type:'uint8array'});
 controller.checkModZipFileIndexDB=async()=>({name:'B'});
 let writes=0;controller.addModIndexDB=async()=>{writes++;};
 const request=result=>{const r={result};queueMicrotask(()=>r.onsuccess());return r;};
 const indexedDB={open:()=>request({transaction:()=>({objectStore:()=>({get:()=>request(bytes)})}),close(){}})};
 const host={getModLoadController:()=>controller,getModLoader:()=>({modIndexDBLoader:{}}),getModListNameNoAlias:()=>['A','B','C'],getModListName:()=>['A','B','C']};
 const window={dispatchEvent(){}};
 const context={globalThis:window,window,DBMZip:Zip,DBMJSON5:JSON,crypto,DBMSources:S,modUtils:host,indexedDB,Blob,Uint8Array,CustomEvent:class{}};
 vm.compileFunction(fs.readFileSync(path.join(__dirname,'../src/library.js'),'utf8'),Object.keys(context))(...Object.values(context));
 const api={workspace:()=>ws,apply:async(assets,metadata)=>{applied={assets,metadata};return {persisted:true};},undo:async()=>{applied=null;return 'undone';}};
 const m=window.DBMLibrary.create(api,()=>applied);
 await ws.captureSource({tree,name:'B',kind:'sideload',id:'b',metadata:{modName:'B'}});
 await ws.captureSource({tree,name:'C',kind:'import-directory',id:'c'});
 await m.change('enable',['s:c']);assert.equal(applied.assets.length,1);
 await m.change('disable',['s:c']);assert.equal(applied,null);
 injected=true;
 await assert.rejects(m.change('disable',['s:b']),/injected/);
 assert.deepEqual([...enabled],['A','B','C']);assert.deepEqual([...disabled],[]);
 await m.change('disable',['s:b']);assert.deepEqual([...enabled],['A','C']);assert.deepEqual([...disabled],['B']);
 await m.change('enable',['s:b']);assert.deepEqual([...enabled],['A','B','C']);assert.deepEqual([...disabled],[]);
 await m.change('disable',['s:b']);await m.change('enable',['s:b']);assert.equal(writes,1);
 await m.change('delete',['s:b']);assert.deepEqual([...disabled],['B']);
 assert((await m.inventory(await ws.list())).hidden.has('s:b'));
 await m.restore('s:b');assert.deepEqual([...disabled],['B']);
 assert.equal((await ws.library()).data.trash.length,0);
 await assert.rejects(ws.update(lib),/工作区已变化/);
 console.log('PASS library atomic import, image toggles, dual-list rollback, order, soft delete, disabled restore and stale write rejection');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
