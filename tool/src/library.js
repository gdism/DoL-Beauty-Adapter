/* Management of immutable workspace entries and ModLoader sideloads. */
(function(root){
'use strict';
const hash=b=>DBMSources.hash(b);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const image=p=>/^img\/.+\.(png|gif|webp|jpe?g)$/i.test(p);
const native=s=>['runtime','sideload','bsa'].includes(s.kind);
const session=crypto.randomUUID();
const fail=m=>{throw Error(m);};
async function original(name){
 const cls=modUtils.getModLoader().modIndexDBLoader.constructor;
 const db=await new Promise((ok,no)=>{
  const q=indexedDB.open(cls.dbName||'ModLoader_IndexDBLoader');
  q.onupgradeneeded=()=>q.transaction.abort();
  q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);
 });
 try{
  const b=await new Promise((ok,no)=>{
   const q=db.transaction(cls.storeName||'ModLoader_IndexDBLoader').objectStore(cls.storeName||'ModLoader_IndexDBLoader').get((cls.modDataIndexDBZipPrefix||'modDataIndexDBZip')+':'+name);
   q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);
  });
  if(!b)fail('找不到旁加载原包 '+name);
  return typeof b==='string'?Uint8Array.from(atob(b),c=>c.charCodeAt(0)):new Uint8Array(b instanceof Blob?await b.arrayBuffer():b);
 }finally{db.close();}
}
async function lists(c){
 const on=await c.listModIndexDB(),off=await c.loadHiddenModList();
 if(!Array.isArray(on)||!Array.isArray(off))fail('无法读取旁加载清单');
 return {on,off};
}
function create(api,current,plan){
 const ws=api.workspace(),c=modUtils.getModLoadController();
 let busy=false;
 async function lock(work){
  if(busy)fail('管理操作正在进行');
  busy=true;try{return await work();}finally{busy=false;}
 }
 async function inventory(listing){
  const lib=await ws.library(),{data}=lib,{on,off}=await lists(c),loaded=modUtils.getModListNameNoAlias();
  const active=current()?.metadata?.keys||[],rows=new Map(),hidden=new Set(data.trash.map(t=>t.key));
  function add(source,result){
   const key=result?'r:'+result.id:'s:'+source.id,name=source.revision.metadata.modName;
   const binding=data.bindings.find(x=>x.name===name);
   const linked=!!name&&(binding?binding.key===key:!result&&native(source));
   let status='未启用',enabled=active.includes(key);
   if(enabled)status='已启用 · 图片';
   else if(linked){
    enabled=on.includes(name);
    if(enabled)status=binding?.pending===session?'已启用 · 等待重启':loaded.includes(name)?'已启用 · 已加载':'加载失败';
    else if(off.includes(name))status=loaded.includes(name)?'已禁用 · 等待重启':'已禁用';
    else if(loaded.includes(name)){status='已加载 · 非旁加载';enabled=true;}
   }
   rows.set(key,{key,name,source,result,status,enabled,linked,binding});
  }
  for(const source of listing.sources)if(!source.container)add(source);
  for(const result of listing.results)add(listing.sources.find(x=>x.id===result.sourceId),result);
  return {rows,hidden,lib,on,off,loaded,active};
 }
 async function scan(options){
  const known=(await ws.library()).data.bindings;
  const skipNames=new Set(known.map(b=>b.name));
  const receipt=await api.workflow().captureLoaded({...options,skipNames}),{on,off}=await lists(c);
  for(const name of [...new Set([...off,...on.filter(n=>!modUtils.getModListNameNoAlias().includes(n))])]){
   options.signal?.throwIfAborted();
   if(known.some(b=>b.name===name)||['DoLBeautyManager','DoLBeautyAdapter'].includes(name))continue;
   try{
    const bytes=await original(name),boot=await c.checkModZipFileIndexDB(bytes);
    if(!boot||boot.name!==name||!boot.imgFileList?.length&&!boot.addonPlugin?.some(a=>a.addonName==='BeautySelectorAddon'))continue;
    if(!options.includeScripts&&scripted(boot))continue;
    const imported=await api.workflow().importZip(bytes,{...options,name});
    const row=imported.captured.find(x=>!x.container);
    if(row){
     const lib=await ws.library();
     lib.data.bindings.push({name,key:'s:'+row.sourceId,hash:await hash(bytes),order:on.indexOf(name)});
     await ws.update(lib);receipt.captured.push(...imported.captured);
    }
   }catch(e){receipt.failures.push({name,reason:e.message});}
  }
  return receipt;
 }
 function scripted(boot){
  return Object.keys(boot).some(k=>/^(scriptFileList|tweeFileList|replacePatchList|styleFileList)/i.test(k)&&boot[k]?.length);
 }
 async function packageFor(row,bytes,signal){
  const zip=await DBMZip.loadAsync(bytes),file=zip.file('boot.json');
  if(!file)return null;
  const boot=DBMJSON5.parse(await file.async('string'));
  if(boot.name!==row.name||!row.name||['DoLBeautyManager','DoLBeautyAdapter'].includes(row.name))fail('安装 ID 不合法');
  if(row.source.revision.metadata.recognizedImageExport)return null;
  const addons=boot.addonPlugin||[];
  if(scripted(boot)||addons.some(a=>!['ModdedClothesAddon','BeautySelectorAddon','ImageLoaderAddon'].includes(a.addonName)))
   fail('包含脚本、补丁或未知插件，请通过原版管理器审核安装');
  const clothes=addons.some(a=>a.addonName==='ModdedClothesAddon');
  if(!clothes&&!native(row.source)&&!addons.some(a=>a.addonName==='BeautySelectorAddon')&&!row.binding)return null;
  for(const d of [...(boot.dependenceInfo||[]),...addons])
   if(d.modName!=='ModLoader'&&!modUtils.getModListName().includes(d.modName))fail('缺少前置 '+d.modName);
  if(clothes){
   for(const a of addons.filter(a=>a.addonName==='ModdedClothesAddon')){
    for(const f of [...(a.params?.clothes||[]).map(x=>x.filePath),...(a.params?.patch||[])]){
     if(typeof f!=='string'||!zip.file(DBMSources.safe(f)))fail('缺少服装注册文件 '+f);
     DBMJSON5.parse(await zip.file(f).async('string'));
    }
   }
  }
  if(row.result||clothes){
   const files=row.result?(await plan({ids:[row.result.id],signal})).assets.map(a=>[a.path,a.bytes]):
    [...(await ws.readSource(row.source.id)).tree.files];
   const paths=new Set(boot.imgFileList||[]);
   for(const [p,b] of files){
    if(!image(p))continue;
    if(row.result)zip.file(p,b);
    paths.add(p);
    if(clothes&&p.startsWith('img/misc/icon/clothes/')){
     const alias='img/misc/icon/clothes/'+normaliseFileName(p.split('/').pop());
     if(!zip.file(alias)){zip.file(DBMSources.safe(alias),b);paths.add(alias);}
    }
   }
   boot.imgFileList=[...paths];zip.file('boot.json',JSON.stringify(boot));
   bytes=await zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
  }
  if((await c.checkModZipFileIndexDB(bytes))?.name!==row.name)fail('旁加载校验失败');
  return bytes;
 }
 async function compose(keys,options){
  const files=new Map(),ids=keys.filter(k=>k.startsWith('r:')).map(k=>k.slice(2));
  if(ids.length){
   const priority=[...new Set([...(options.priority||[]).filter(x=>ids.includes(x)),...ids])];
   const p=await plan({ids,signal:options.signal,...(options.priority?{priority,conflictPolicy:'prefer-priority'}:{})});
   for(const a of p.assets)files.set(a.path,a.bytes);
  }
  for(const key of keys)if(key.startsWith('s:')){
   const {tree}=await ws.readSource(key.slice(2));
   for(const [path,b] of tree.files)if(image(path)){
    if(files.has(path)&&await hash(files.get(path))!==await hash(b))fail('图片冲突，请先禁用另一份美化：'+path);
    files.set(path,b);
   }
  }
  if(keys.length&&!files.size)fail('没有可用图片');
  return [...files].map(([path,bytes])=>({path,bytes}));
 }

 async function change(action,keys,options={}){
  return lock(async()=>{
   if(!['enable','disable','delete'].includes(action)||!keys.length)fail('请选择美化');
   const inv=await inventory(await ws.list()),{lib,rows,on,off,hidden,active,loaded}=inv;
   const {data}=lib,enable=action==='enable',next={on:[...on],off:[...off]},wanted=new Set(active);
   const changes=[],blobs=new Map(),families=new Set(),signal=options.signal;
   for(const key of keys){
    signal?.throwIfAborted();
    const row=rows.get(key);
    if(!row||hidden.has(key))fail('项目已变化，请刷新');
    const {source,result,name,binding}=row;
    const revision=result?.sourceRevision||source.currentRevision;
    let pkg=data.packages.find(p=>p.revision===revision);
    if(enable){
     const family=name||source.id;
     if(families.has(family))fail('同一包只能启用一个版本，请取消重复勾选');
     families.add(family);
     for(const k of wanted)if(rows.get(k)?.source.id===source.id)wanted.delete(k);
    }else wanted.delete(key);
    const installed=name&&(on.includes(name)||off.includes(name));
    if(name&&loaded.includes(name)&&!installed&&(enable||row.linked))fail('内置或外部加载的包无法在这里切换，请先从原入口停用 '+name);
    if(name&&installed&&native(source)&&!pkg){
     const bytes=await original(name),digest=await hash(bytes);
     pkg={revision,hash:digest,size:bytes.length};data.packages.push(pkg);blobs.set(digest,bytes);
    }
    if(action==='delete'){
     if(result)await ws.readResult(result.id);else await ws.readSource(source.id);
     if(pkg&&!blobs.has(pkg.hash))await ws.blob(pkg.hash);
     data.trash.push({key,revision,name:source.name+(result?' · 已适配 '+result.targetVersion:' · 原件'),time:Date.now(),size:pkg?.size||(result||source.revision).manifest.reduce((n,x)=>n+x.bytes,0)});
    }
    if(!enable&&(!row.linked||!installed||!on.includes(name)))continue;
    let bytes;
    // A disabled installation still contains the exact, previously approved ZIP.
    // Re-enable it by restoring its order, without deriving assets against a different host.
    const reuse=installed&&binding?.key===key&&binding.managed===true;
    if(enable&&!reuse){
     if(pkg)bytes=await packageFor(row,blobs.get(pkg.hash)||await ws.blob(pkg.hash),signal);
     else if(name&&(source.revision.metadata.wardrobe?.length||native(source)||source.kind==='import-zip'&&(source.revision.metadata.clothingOnly||source.revision.metadata.nonImageDependencies?.length)&&!source.revision.metadata.recognizedImageExport))
      fail('缺少完整原包，请重新导入 ZIP：'+source.name);
     if(!bytes){
      if(installed&&row.name)fail('此美化已在旁加载列表，请从扫描项管理：'+name);
      wanted.add(key);continue;
     }
    }
    if(!name||changes.some(x=>x.name===name))fail('同名安装冲突');
    if(!installed&&c.listModLocalStorage&&(await c.listModLocalStorage()||[]).includes(name))fail('存在同名旧式安装，请先核对 '+name);
    const old=installed?await original(name):null,oldHash=old?await hash(old):null;
    if(!installed&&modUtils.getModListName().includes(name))fail('与宿主别名冲突：'+name);
    if(old&&binding&&binding.key!==key&&enable){
     const other=rows.get(binding.key);
     if(!other||other.source.id!==source.id)fail('另一个来源占用相同 ID：'+name);
    }
    if(old&&oldHash!==(binding?.hash||pkg?.hash))fail('同名包内容不同，已阻止覆盖：'+name);
    if(enable&&binding&&binding.key!==key&&on.includes(name)&&!options.switchVersion)fail('请确认切换版本');
    if(enable&&reuse){
     const boot=await c.checkModZipFileIndexDB(old);
     if(boot?.name!==name||scripted(boot))fail('安装记录异常，请核查 '+name);
     for(const d of [...(boot.dependenceInfo||[]),...(boot.addonPlugin||[])])
      if(d.modName!=='ModLoader'&&!modUtils.getModListName().includes(d.modName))fail('缺少前置 '+d.modName);
     if(result&&result.targetVersion!==await DBMProfiles.usageTargetVersion())fail('游戏版本已变化，请重新适配');
     if(on.includes(name))continue;
    }
    const order=on.includes(name)?on.indexOf(name):binding?.order;
    next.on=next.on.filter(n=>n!==name);next.off=next.off.filter(n=>n!==name);
    if(enable)next.on.splice(order>=0?order:next.on.length,0,name);else next.off.push(name);
    changes.push({name,bytes,old,oldHash});
    data.bindings=data.bindings.filter(b=>b.name!==name);
    data.bindings.push({key,name,managed:!!bytes||reuse,order:order??next.on.length-1,hash:bytes?await hash(bytes):oldHash,pending:session});
   }
   const changed=!same([...wanted],active),assets=changed?await compose([...wanted],options):[];
   signal?.throwIfAborted();
   if(!same(await lists(c),{on,off})||(await ws.library()).revision!==lib.revision)fail('列表已变化，请重试');
   const before=current(),written=[];
   let applied=false;
   const write=async state=>{
    await c.overwriteModIndexDBModList(state.on);
    await c.overwriteModIndexDBHiddenModList(state.off);
    if(!same(await lists(c),state))fail('旁加载列表回读失败');
   };
   try{
    for(const item of changes){
     signal?.throwIfAborted();
     written.push(item);
     if(item.bytes){
      await c.addModIndexDB(item.name,item.bytes);
      if(await hash(await original(item.name))!==await hash(item.bytes))fail('安装后原包摘要不符');
     }
    }
    if(changes.length)await write(next);
    if(changed){
     const r=assets.length?await api.apply(assets,{kind:'library',keys:[...wanted]},{signal}):await api.undo({signal});
     applied=true;if(r.persisted===false||r==='undone-storage-failed')fail('图片状态未保存');
    }
    signal?.throwIfAborted();await ws.update(lib,blobs);
   }catch(e){
    try{
     if(applied){if(before)await api.apply(before.assets,before.metadata);else await api.undo();}
     for(const item of written.reverse())if(item.bytes){
      if(item.old)await c.addModIndexDB(item.name,item.old);else await c.removeModIndexDB(item.name);
     }
     if(written.length)await write({on,off});
    }catch(err){fail(e.message+'，回滚未完成：'+err.message);}
    throw e;
   }
   const receipt={action,count:keys.length,restart:!!changes.length};
   window.dispatchEvent(new CustomEvent('DoLBeautyManager:change',{detail:receipt}));
   return receipt;
  });
 }
 async function restore(key){
  return lock(async()=>{
   const lib=await ws.library(),t=lib.data.trash.find(t=>t.key===key);
   if(!t)fail('没有备份');
   if(key.startsWith('r:'))await ws.readResult(key.slice(2));
   else{
    const row=await ws.readSource(key.slice(2),{revisionId:t.revision});
    if(row.source.currentRevision!==t.revision)fail('来源已更新，请先处理同名冲突');
   }
   const pkg=lib.data.packages.find(p=>p.revision===t.revision);
   if(pkg)await ws.blob(pkg.hash);
   lib.data.trash=lib.data.trash.filter(x=>x!==t);await ws.update(lib);
  });
 }
 return {inventory,scan,change,restore};
}
root.DBMLibrary={create};
})(globalThis);
