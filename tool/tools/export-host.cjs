/* Optional independent exported-mod verification. No manager, workspace, or admission injection. */
'use strict';
const fs=require('fs'),path=require('path'),http=require('http'),crypto=require('crypto'),assert=require('assert/strict'),H=require('./native-host.cjs'),Zip=require('../vendor/jszip/jszip.min.js'),E=require('../src/engine.js');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
async function inspect(bytes,{expectedSHA256,maxControls=8,controlPaths,hostSource}={}){
 if(!/^[0-9a-f]{64}$/.test(expectedSHA256)||hash(bytes)!==expectedSHA256)throw Error('export-archive-mismatch');
 const zip=await Zip.loadAsync(bytes),boot=JSON.parse(await zip.file('boot.json')?.async('string'));
 if(!/^DoLBeautyAdapterExport-[0-9a-f]{12}$/.test(boot.name)||!Array.isArray(boot.imgFileList)||!boot.imgFileList.length||(!controlPaths&&boot.imgFileList.length>maxControls)||new Set(boot.imgFileList).size!==boot.imgFileList.length)throw Error('export-control-scope');
 let paths=boot.imgFileList,manifest;
 if(controlPaths!==undefined){
  if(!Number.isSafeInteger(maxControls)||maxControls<1||maxControls>32||!Array.isArray(controlPaths)||!controlPaths.length||controlPaths.length>maxControls||new Set(controlPaths).size!==controlPaths.length||controlPaths.some(p=>!paths.includes(p)))throw Error('export-control-selection');
  const recognized=await require('../src/result-export.js').inspectZipmod(bytes,{Zip,hostSource});
  if(recognized.status!=='recognized-image-wrapper')throw Error('export-full-manifest:'+recognized.reason);
  const report=JSON.parse(await zip.file('beauty-report.json').async('string'));
  manifest={status:'all-declared-file-bytes-verified',outputHash:recognized.outputHash,images:paths.length,attachments:boot.additionFile.length-1,files:report.assets.length,assets:report.assets.map(a=>({path:a.path,hash:a.hash}))};
  paths=controlPaths;
 }
 const codec=E.pngCodec(require('../vendor/pngjs/browser.js').PNG),controls=[];
 for(const p of paths){E.path(p);if(!p.startsWith('img/'))throw Error('export-control-path');const entry=zip.file(p);if(!entry||entry._data?.uncompressedSize>32*1024*1024)throw Error('export-control-size');const data=await entry.async('uint8array'),dimensions=require('../src/version-contracts.js').inspectPNG(data,codec),image=codec.decode(data);controls.push({path:p,width:dimensions.width,height:dimensions.height,rgbaSHA256:hash(image.data)});}
 return {name:boot.name,controls,...(manifest?{manifest}:{})};
}
async function verify({archive,archiveSha256,htmlSha256,exportFile,exportSHA256,playwright,channel='chrome',controlPaths},output){
 if(fs.existsSync(output))throw Error('export-output-already-exists');if(!['chrome','msedge'].includes(channel))throw Error('export-channel-unsupported');
 const original=await H.original(archive,{archiveSha256,htmlSha256}),bytes=fs.readFileSync(exportFile),expected=await inspect(bytes,{expectedSHA256:exportSHA256,controlPaths,hostSource:currentHostSource()}),html=H.inject(original.bytes.toString('utf8'),bytes);
 fs.mkdirSync(output,{recursive:false});const receipt={status:'running',scope:'exported image mod in an independent original game; manager absent; complete manifest when explicit controls are selected, original loader plus Canvas full RGBA comparison only for selected controls; not full beauty appearance/character-state or Android acceptance',archiveSha256,htmlSha256,exportSHA256,toolSHA256:hash(fs.readFileSync(__filename)),expected,observations:[],pageErrors:[],consoleMessages:[]};let server,browser;
 try{
  server=http.createServer(async(req,res)=>{try{const name=decodeURIComponent(new URL(req.url,'http://localhost').pathname).slice(1);if(name===original.name){res.setHeader('Content-Type','text/html;charset=utf-8');res.end(html);return;}const f=original.zip.file(name);if(!f){res.writeHead(404);res.end();return;}res.end(await f.async('nodebuffer'));}catch(e){res.writeHead(500);res.end();}});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
  const {chromium}=require(path.resolve(playwright)),profile=path.join(output,'b');fs.mkdirSync(profile);browser=await chromium.launchPersistentContext(profile,{channel,headless:true,serviceWorkers:'block',env:{...process.env,TMP:profile,TEMP:profile}});
  await browser.route('**/*',r=>{const url=new URL(r.request().url());return url.origin===origin?r.continue():r.abort();});const page=await browser.newPage();page.on('pageerror',e=>receipt.pageErrors.push(String(e)));page.on('console',e=>{if(receipt.consoleMessages.length<200&&['error','warning'].includes(e.type()))receipt.consoleMessages.push({type:e.type(),text:e.text().slice(0,2000)});});
  await page.goto(origin+'/'+encodeURI(original.name),{timeout:120000});await page.waitForFunction(()=>window.SugarCube?.State?.passage&&window.Renderer?.CanvasModels?.main,{},{timeout:120000});
  const absent=await page.evaluate(()=>({manager:typeof window.DoLBeautyAdapter,workspace:typeof window.DBMWorkspace,bridge:typeof window.DBMResultSelection,hostAdapter:typeof window.DBMHost,mods:modUtils.getModListNameNoAlias()}));
  for(const name of ['manager','workspace','bridge','hostAdapter'])assert.equal(absent[name],'undefined',name+' must be absent');assert(!absent.mods.includes('DoLBeautyAdapter'));assert(absent.mods.includes(expected.name));receipt.absence=absent;
  const exported=await Zip.loadAsync(bytes);
  for(const control of expected.controls){
   // Canvas premultiplication can discard hidden RGB and round partial alpha.
   // Decode the actual exported PNG independently, bypassing the game loader.
   const png=await exported.file(control.path).async('base64');
   const reference=await page.evaluate(async png=>{const image=new Image();await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src='data:image/png;base64,'+png;});const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);const rgbaSHA256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',ctx.getImageData(0,0,canvas.width,canvas.height).data))].map(x=>x.toString(16).padStart(2,'0')).join('');return {width:canvas.width,height:canvas.height,rgbaSHA256};},png);
   const actual=await page.evaluate(async control=>{const model=Renderer.CanvasModels.main;return new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('export-loader-timeout')),15000);
    Renderer.ImageLoader.loadImage(control.path,{model,scale:false},async(_src,_layer,image)=>{clearTimeout(timeout);try{const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);const data=ctx.getImageData(0,0,canvas.width,canvas.height).data,rgbaSHA256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',data))].map(x=>x.toString(16).padStart(2,'0')).join('');resolve({path:control.path,width:canvas.width,height:canvas.height,rgbaSHA256,providers:window.modImgLoaderHooker?.imgLookupTable.get(control.path)?.map(p=>p.modName)||[]});}catch(e){reject(e);}},(_src,_layer,error)=>{clearTimeout(timeout);reject(Error(String(error)));});
   });},control);
   assert.equal(actual.path,control.path);for(const key of ['width','height','rgbaSHA256'])assert.equal(actual[key],reference[key],control.path+':'+key);receipt.observations.push({...actual,reference,referenceBypassedLoader:true,nodeDecodedRGBAHash:control.rgbaSHA256});
  }
  assert.equal(receipt.pageErrors.length,0);assert.equal(hash(fs.readFileSync(exportFile)),exportSHA256);assert.equal(hash(fs.readFileSync(archive)),archiveSha256);receipt.status='passed-independent-export-host';return receipt;
 }catch(e){receipt.status='failed';receipt.error=String(e.stack||e);throw e;}
 finally{try{await browser?.close();}finally{if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}fs.writeFileSync(path.join(output,'export-host.json'),JSON.stringify(receipt,null,2));}
  if(receipt.status==='passed-independent-export-host') fs.rmSync(path.join(output,'b'),{recursive:true,maxRetries:5});
 }
}
function currentHostSource(){
 // Execute only this tool's tracked host module, never any code from the input ZIP.
 const context={window:{}};require('vm').runInNewContext(fs.readFileSync(path.join(__dirname,'../src/host.js'),'utf8'),context,{timeout:1000});
 return context.window.DBMHost.create.toString();
}
module.exports={inspect,verify};
