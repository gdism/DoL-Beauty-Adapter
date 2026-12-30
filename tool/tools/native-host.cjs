/* Optional isolated original-game host. No downloads and no persisted user profile. */
'use strict';
const fs=require('fs'),path=require('path'),http=require('http'),crypto=require('crypto'),Zip=require('../vendor/jszip/jszip.min.js');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
async function original(archive,{archiveSha256,htmlSha256}) {
 const bytes=fs.readFileSync(archive);if(hash(bytes)!==archiveSha256)throw Error('native-archive-mismatch');
 const zip=await Zip.loadAsync(bytes),matches=[];
 for(const f of Object.values(zip.files).filter(f=>!f.dir&&f.name.toLowerCase().endsWith('.html'))) {
  const b=await f.async('nodebuffer');if(hash(b)===htmlSha256)matches.push({name:f.name,bytes:b});
 }
 if(matches.length!==1)throw Error('native-html-not-unique');return {zip,...matches[0]};
}
function inject(text,build) {
 const matches=[...text.matchAll(/window\.modDataValueZipList\s*=\s*(\[.*?\])\s*;/sg)];
 if(matches.length!==1)throw Error('native-mod-list-not-unique');
 const m=matches[0],list=JSON.parse(m[1]);if(!Array.isArray(list)||list.some(x=>typeof x!=='string'))throw Error('native-mod-list-invalid');
 list.push(build.toString('base64'));return text.slice(0,m.index)+m[0].replace(m[1],JSON.stringify(list))+text.slice(m.index+m[0].length);
}
function additionalMods(inputs=[]) {
 if(!Array.isArray(inputs)||inputs.length>16)throw Error('native-additional-mods-domain');
 const seen=new Set();let total=0;
 return inputs.map(input=>{
  if(!input||Object.keys(input).sort().join(',')!=='file,sha256'||typeof input.file!=='string'||!path.isAbsolute(input.file)||!/^[a-f0-9]{64}$/.test(input.sha256||''))throw Error('native-additional-mod-binding');
  const file=fs.realpathSync(input.file);if(file!==path.resolve(input.file)||seen.has(file)||fs.lstatSync(file).isSymbolicLink())throw Error('native-additional-mod-path');seen.add(file);
  const stat=fs.statSync(file);if(!stat.isFile()||stat.size>32*1024*1024||(total+=stat.size)>64*1024*1024)throw Error('native-additional-mod-byte-budget');
  const bytes=fs.readFileSync(file);if(hash(bytes)!==input.sha256)throw Error('native-additional-mod-hash');return {file,sha256:input.sha256,bytes};
 });
}
async function withHost({archive,archiveSha256,htmlSha256,build,playwright,output,channel='chrome',additionalMods:extra=[]},fn) {
 if(fs.existsSync(output))throw Error('native-output-already-exists');
 if(!['chrome','msedge'].includes(channel))throw Error('native-channel-unsupported');
 const mods=additionalMods(extra),game=await original(archive,{archiveSha256,htmlSha256}),buildBytes=build===null?null:fs.readFileSync(build);
 if(!buildBytes&&mods.length)throw Error('clean-host-extra-mods');
 let html=buildBytes?inject(game.bytes.toString('utf8'),buildBytes):game.bytes.toString('utf8');
 for(const mod of mods)html=inject(html,mod.bytes);
 fs.mkdirSync(output,{recursive:false});let server,browser;const errors=[],consoleMessages=[],requests=[],origin={value:null};
 const receipt={status:'running',archiveSha256,htmlSha256,buildSha256:buildBytes&&hash(buildBytes),servedHtmlSha256:hash(html),hostToolSha256:hash(fs.readFileSync(__filename)),channel,errors,consoleMessages,requests};
 if(mods.length)receipt.additionalMods=mods.map(({file,sha256,bytes})=>({file,sha256,bytes:bytes.length}));
 try {
  server=http.createServer(async(req,res)=>{try{
   const name=decodeURIComponent(new URL(req.url,'http://localhost').pathname).slice(1);requests.push(name);
   if(name===game.name){res.setHeader('Content-Type','text/html;charset=utf-8');res.end(html);return;}
   const f=game.zip.file(name);if(!f){res.writeHead(404).end();return;}
   if(name.endsWith('.png'))res.setHeader('Content-Type','image/png');res.end(await f.async('nodebuffer'));
  }catch{res.writeHead(500).end();}});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});origin.value='http://127.0.0.1:'+server.address().port;
  const profile=path.join(output,'b');if(process.platform==='win32'&&(profile+'/Default/IndexedDB/http_127.0.0.1_65535.indexeddb.leveldb/MANIFEST-000001').length>=260)throw Error('native-profile-path-too-long');
  fs.mkdirSync(profile);const {chromium}=require(path.resolve(playwright));
  browser=await chromium.launchPersistentContext(profile,{channel,headless:true,serviceWorkers:'block',env:{...process.env,TMP:profile,TEMP:profile}});
  await browser.route('**/*',r=>{const u=r.request().url();return (u.startsWith(origin.value+'/')||/^(data:|blob:)/.test(u))?r.continue():r.abort();});
  const page=await browser.newPage();page.on('pageerror',e=>errors.push(String(e.stack||e)));page.on('console',m=>{if(['warning','error'].includes(m.type()))consoleMessages.push({type:m.type(),text:m.text()});});
  await page.goto(origin.value+'/'+encodeURI(game.name),{timeout:120000});
  if(buildBytes){await page.waitForFunction(()=>window.DoLBeautyManager,{},{timeout:120000});await page.evaluate(()=>DoLBeautyManager.ready);}
  const result=await fn(page,receipt);if(errors.length)throw Error('native-page-errors:'+errors.join(';'));
  if(hash(fs.readFileSync(archive))!==archiveSha256||buildBytes&&hash(fs.readFileSync(build))!==receipt.buildSha256)throw Error('native-input-changed');
  for(const mod of mods)if(hash(fs.readFileSync(mod.file))!==mod.sha256)throw Error('native-additional-mod-changed');
  receipt.status='completed-host-observation';return {receipt,result};
 }catch(error){receipt.status='failed';receipt.error=String(error.stack||error);throw error;
 }finally {
  try{await browser?.close();}finally{try{if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}}finally{fs.writeFileSync(path.join(output,'host.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});}}
  if(receipt.status==='completed-host-observation') fs.rmSync(path.join(output,'b'),{recursive:true,maxRetries:5});
 }
}
async function startGame(page,hasBanner){
 await page.waitForFunction(()=>window.SugarCube?.State.passage==='Start',{},{timeout:30000});
 if(hasBanner&&await page.evaluate(()=>!!document.getElementById('canvasBanner')))await page.waitForFunction(()=>document.querySelector('#canvasBanner img')?.naturalWidth>0,{},{timeout:30000});
 await page.evaluate(()=>SugarCube.Engine.play('Start2'));
 await page.waitForFunction(()=>typeof V.haircolour==='string',{},{timeout:20000});
 await page.waitForFunction(()=>{if(typeof Weather==='undefined')return true;const renderer=Weather.sidebar||Weather.sky;return !renderer||renderer.loaded?.value===true;},{},{timeout:30000});
 return page.evaluate(()=>{const renderer=typeof Weather!=='undefined'&&(Weather.sidebar||Weather.sky);return {passage:SugarCube.State.passage,weatherRenderer:typeof Weather==='undefined'?null:Weather.sidebar?'sidebar':Weather.sky?'sky':null,weatherLoaded:renderer?renderer.loaded.value:null};});
}
module.exports={original,inject,withHost,hash,startGame,additionalMods};
