/* Bind source-reviewed paths to the actual renderer. No game code is evaluated. */
(function(root,factory){
 const api=factory(typeof module==='object'&&module.exports?require('./engine.js'):root.DBMEngine);
 if(typeof module==='object'&&module.exports)module.exports=api;else root.DBMVersionContracts=api;
})(globalThis,E=>{
'use strict';
const normalize=text=>text.replace(/\r\n?/g,'\n').trim();
async function verify({catalog,version,components,environment=globalThis}={}){
 const issues=[],host=catalog?.hosts?.[version],all=catalog?.components||[];
 const ids=components===undefined?all.filter(c=>c.contracts[version]).map(c=>c.id):components;
 if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)throw Error('invalid-runtime-component-selection');
 if(host?.modules?.length){
  const script=environment.document?.getElementById('twine-user-script')?.textContent;
  const headers=typeof script==='string'?[...script.matchAll(/\/\* twine-user-script #\d+: "(.*?)" \*\//g)]:[],segments=new Map(),duplicates=new Set();
  for(let i=0;i<headers.length;i++){
   const name=headers[i][1].replace(/\\+/g,'/');if(segments.has(name))duplicates.add(name);
   segments.set(name,normalize(script.slice(headers[i].index+headers[i][0].length,i+1<headers.length?headers[i+1].index:script.length)));
  }
  for(const m of host.modules){
   const source=segments.get(m.sourcePath);
   if(duplicates.has(m.sourcePath)||!Number.isSafeInteger(m.length)||m.length<1||source===undefined||(!m.allowAppend&&source.length!==m.length)||await E.hash(source.slice(0,m.length))!==m.sha256)issues.push('host-source-module-mismatch:'+m.sourcePath);
  }
 }else if(!host||!Number.isSafeInteger(host.userScriptLength)||host.userScriptLength<1)issues.push('host-source-contract-missing');
 else {
  const script=environment.document?.getElementById('twine-user-script')?.textContent;
  const prefix=typeof script==='string'?script.replace(/\r\n?/g,'\n').trimStart().slice(0,host.userScriptLength):'';
  if(prefix.length!==host.userScriptLength||await E.hash(prefix)!==host.userScriptSha256)issues.push('host-original-script-mismatch');
 }
 const checked=new Set();
 for(const id of ids){
  const contract=all.find(c=>c.id===id)?.contracts[version];
  if(!contract?.roles?.length){issues.push('runtime-roles-missing:'+id);continue;}
  for(const role of contract.roles){
   const model=environment.Renderer?.CanvasModels?.[role.model],layer=model?.layers?.[role.layer];
   for(const [key,value]of Object.entries(role.geometry||{}))if(model?.[key]!==value)issues.push('runtime-model-geometry:'+role.model+'.'+key);
   for(const [field,expected]of Object.entries(role.modelFunctionHashes||{})){
    const key=role.model+'.'+field;if(checked.has(key+'\0'+expected))continue;checked.add(key+'\0'+expected);
    if(typeof model?.[field]!=='function'||await E.hash(normalize(Function.prototype.toString.call(model[field])))!==expected)issues.push('runtime-model-function-mismatch:'+key);
   }
   if(!layer){issues.push('runtime-layer-missing:'+role.id);continue;}
   for(const [key,value]of Object.entries(role.layerGeometry||{}))if((Object.hasOwn(layer,key)?layer[key]:model?.[key])!==value)issues.push('runtime-layer-geometry:'+role.id+'.'+key);
   for(const [field,expected]of Object.entries(role.functionHashes||{})){
    const key=role.model+'.'+role.layer+'.'+field;if(checked.has(key+'\0'+expected))continue;
    checked.add(key+'\0'+expected);
    if(typeof layer[field]!=='function'||await E.hash(normalize(Function.prototype.toString.call(layer[field])))!==expected)issues.push('runtime-function-mismatch:'+key);
   }
   for(const [name,expected]of Object.entries(role.helpers||{})){
    if(typeof environment[name]!=='function'||await E.hash(normalize(Function.prototype.toString.call(environment[name])))!==expected)issues.push('runtime-helper-mismatch:'+name);
   }
  }
 }
 return {schemaVersion:1,ok:!issues.length,version,catalogHash:await E.hash(JSON.stringify(catalog)),components:[...ids],issues:[...new Set(issues)],checkedFunctions:checked.size,
  scope:'original modules and live consumer functions/geometry; separate render certification still required'};
}
function inspectPNG(bytes,codec,{maxPixels=32*1024*1024}={}){
 const data=new Uint8Array(bytes);let animated=false,offset=8;
 if(data.length<8||[137,80,78,71,13,10,26,10].some((v,i)=>data[i]!==v))throw Error('static-png-required');
 const view=new DataView(data.buffer,data.byteOffset,data.byteLength);let ended=false;
 while(offset+12<=data.length){
  const length=view.getUint32(offset),end=offset+12+length;if(end>data.length)throw Error('truncated-png-chunk');
  const type=String.fromCharCode(...data.subarray(offset+4,offset+8));
  if(['acTL','fcTL','fdAT'].includes(type))animated=true;
  offset=end;if(type==='IEND'){ended=true;break;}
 }
 if(!ended||offset!==data.length)throw Error('incomplete-or-trailing-png');
 if(!Number.isSafeInteger(maxPixels)||maxPixels<1)throw Error('invalid-png-pixel-limit');
 if(data.length<33||view.getUint32(8)!==13||String.fromCharCode(...data.subarray(12,16))!=='IHDR')throw Error('invalid-png-header');
 const width=view.getUint32(16),height=view.getUint32(20);if(!width||!height||width*height>maxPixels)throw Error('decoded-pixel-limit');
 const image=codec.decode(data);
 return {width:image.width,height:image.height,format:'PNG',animated};
}
return {verify,inspectPNG};
});
