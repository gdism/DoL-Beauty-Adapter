/* Export images without applying them. Directory failures retain an explicit partial receipt. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./engine.js'):root.DBMEngine,typeof module==='object'&&module.exports?require('./archive.js'):root.DBMArchive);if(typeof module==='object'&&module.exports)module.exports=api;else root.DBMResultExport=api;})(globalThis,(E,A)=>{
'use strict';
const abort=signal=>{if(signal?.aborted)throw new DOMException('取消','AbortError');};
function scripts(name,hostSource){
 if(!/^(?:DoLBeautyAdapterExport|DBAExport-[\p{L}\p{N} ._()+-]{1,55})-[0-9a-f]{12}$/u.test(name)||typeof hostSource!=='string'||!hostSource)throw Error('invalid-export-wrapper-input');
 return {
  bootstrap:`(()=>{const name=${JSON.stringify(name)};modUtils.getAddonPluginManager().registerAddonPlugin(name,'ExportBootstrap',{afterInjectEarlyLoad:async()=>{if(window.modImgLoaderHooker){const m=modUtils.getMod(name);m.bootJson.addonPlugin.push({modName:'ImageLoaderHook',addonName:'ImageLoaderAddon',modVersion:'^2.22.0'});}}});})();`,
  runtime:`(()=>{const name=${JSON.stringify(name)};function run(){if(!window.Renderer||!document.body){setTimeout(run,50);return;}if(window.modImgLoaderHooker)return;const host=(${hostSource})(name,name+'/export');const mod=modUtils.getMod(name);for(const img of mod.imgs)host.own.imgListRef.set(img.path,{...img,realPath:img.path});host.state.typeOrderUsed.unshift(host.own);host.publish();window.DoLBeautyAdapterExport={name,backend:host.kind};}run();})();`
 };
}
const canonical=value=>JSON.stringify(value===null||typeof value!=='object'?value:Array.isArray(value)?value.map(v=>JSON.parse(canonical(v))):Object.fromEntries(Object.keys(value).sort().map(k=>[k,JSON.parse(canonical(value[k]))])));
async function inspectZipmod(bytes,{Zip,hostSource,maxAssetBytes=32*1024*1024,maxTotalBytes=512*1024*1024}={}){
 // This recognizes two exact wrappers, not an author signature or executable code permission.
 try{
  const zip=await Zip.loadAsync(bytes),read=async(name,limit)=>{const f=zip.file(name);if(!f||f._data?.uncompressedSize>limit)throw Error('wrapper-file-missing-or-large');const b=await f.async('uint8array');if(b.length>limit)throw Error('wrapper-file-large');return new TextDecoder('utf-8',{fatal:true}).decode(b);};
  const boot=JSON.parse(await read('boot.json',1024*1024)),paths=boot.imgFileList;
  if(!/^(?:DoLBeautyAdapterExport|DBAExport-[\p{L}\p{N} ._()+-]{1,55})-[0-9a-f]{12}$/u.test(boot.name)||!Array.isArray(paths)||new Set(paths).size!==paths.length)throw Error('not-known-img-export');
  for(const p of paths){E.path(p);if(!p.startsWith('img/'))throw Error('export-path-outside-img');}
  const additions=boot.additionFile;
  if(!Array.isArray(additions)||additions[0]!=='beauty-report.json'||new Set(additions).size!==additions.length)throw Error('export-additions-invalid');
  for(const p of additions.slice(1)){E.path(p);if(!p.startsWith('img/')||paths.includes(p))throw Error('invalid-retained-export-path');}
  const allPaths=[...paths,...additions.slice(1)];
  const expected={name:boot.name,version:'1.0.0',styleFileList:[],scriptFileList_inject_early:['export-bootstrap.js'],scriptFileList:['export-runtime.js'],tweeFileList:[],imgFileList:paths,additionFile:additions,addonPlugin:[],dependenceInfo:[{modName:'ModLoader',version:'>=2.100.0'}]};
  if(canonical(boot)!==canonical(expected))throw Error('unknown-export-boot');
  const fixed=scripts(boot.name,hostSource);
  if(await read('export-bootstrap.js',new TextEncoder().encode(fixed.bootstrap).length)!==fixed.bootstrap||await read('export-runtime.js',new TextEncoder().encode(fixed.runtime).length)!==fixed.runtime)throw Error('unknown-export-wrapper');
  const allowed=new Set([...allPaths,'boot.json','export-bootstrap.js','export-runtime.js','beauty-report.json']);
  for(const f of Object.values(zip.files)){if(!f.dir&&!allowed.has(f.name))throw Error('undeclared-export-file');if(f.dir){E.path(f.name.replace(/\/$/,''));}}
  const report=JSON.parse(await read('beauty-report.json',16*1024*1024));if(report.schema!==1||!Array.isArray(report.assets)||report.assets.length!==allPaths.length)throw Error('export-manifest-invalid');
  const declared=new Map(report.assets.map(a=>[a.path,a.hash]));if(declared.size!==allPaths.length)throw Error('export-manifest-duplicate');
  const actual=[];let total=0;for(const p of allPaths){const f=zip.file(p);if(!f||f._data?.uncompressedSize>maxAssetBytes)throw Error('export-asset-limit');const b=await f.async('uint8array');total+=b.length;if(b.length>maxAssetBytes||total>maxTotalBytes)throw Error('export-byte-limit');const hash=await E.hash(b);if(declared.get(p)!==hash)throw Error('export-asset-mismatch');actual.push([p,hash]);}
  const outputHash=await E.hash(JSON.stringify(actual.sort()));if(outputHash!==report.outputHash||(!boot.name.startsWith('DBAExport-')&&boot.name!=='DoLBeautyAdapterExport-'+outputHash.slice(0,12)))throw Error('export-combination-mismatch');
  return {status:'recognized-image-wrapper',name:boot.name,outputHash,wrapperPaths:['export-bootstrap.js','export-runtime.js'],scope:'exact current loader wrappers; image bytes still require ordinary version/repair admission'};
 }catch(error){return {status:'unrecognized',reason:String(error)};}
}
async function img({assets,dirs=[],outputHash,report},{directoryHandle,stem,Zip,workerSource,signal,onProgress=()=>{},guard=async()=>{}}={}){
 const entries=[],seen=new Set();for(const a of assets){E.path(a.path);if(!a.path.startsWith('img/')||seen.has(a.path))throw Error('invalid-img-export-entry');seen.add(a.path);entries.push([a.path,new Uint8Array(a.bytes)]);}
 for(const dir of dirs){E.path(dir);if(dir!=='img'&&!dir.startsWith('img/'))throw Error('invalid-img-export-directory');}
 entries.push(['beauty-report.json',new TextEncoder().encode(JSON.stringify(report,null,2))]);abort(signal);await guard();
 if(!directoryHandle){const bytes=await A.generate([...dirs.map(d=>[d+'/',new Uint8Array()]),...entries],{Zip,workerSource,signal,onProgress});await guard();abort(signal);return {status:'exported',format:'img',delivery:'zip-containing-img-directory',name:'DoLBeautyAdapter-img-'+outputHash.slice(0,12)+'.zip',mime:'application/zip',bytes,files:assets.length};}
 if(directoryHandle.kind!=='directory')throw Error('directory-handle-required');
 const name=stem||'DoLBeautyAdapter-img-'+outputHash.slice(0,12)+'-'+crypto.randomUUID().slice(0,8),written=[];let created=false;
 try{
  try{await directoryHandle.getDirectoryHandle(name);throw Error('export-directory-already-exists');}catch(e){if(e.name!=='NotFoundError')throw e;}
  abort(signal);await guard();const root=await directoryHandle.getDirectoryHandle(name,{create:true});created=true;
  const descend=async parts=>{let current=root;for(const part of parts){abort(signal);current=await current.getDirectoryHandle(part,{create:true});}return current;};
  for(const dir of dirs)await descend(dir.split('/'));
  for(const [path,bytes]of entries){abort(signal);const parts=path.split('/'),file=parts.pop(),parent=await descend(parts),handle=await parent.getFileHandle(file,{create:true});let stream;
   try{stream=await handle.createWritable();await stream.write(bytes);abort(signal);await stream.close();}catch(e){try{await stream?.abort();}catch{}throw e;}
   written.push(path);await onProgress({phase:'export',path,done:written.length});
  }
  await guard();abort(signal);return {status:'exported',format:'img',delivery:'directory',directory:name,files:assets.length};
 }catch(e){if(created)e.receipt={status:'partial-directory-export',directory:name,filesWritten:written,reason:String(e)};throw e;}
}
return {img,scripts,inspectZipmod};
});
