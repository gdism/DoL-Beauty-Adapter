/* Bounded original-renderer component observations, never image admission. */
'use strict';
const crypto=require('crypto'),A=require('../vendor/acorn/acorn.js'),L=require('./lexical-bindings.cjs'),V=require('../src/version-contracts.js'),E=require('../src/engine.js'),PNG=require('../vendor/pngjs/browser.js').PNG;
const hash=b=>crypto.createHash('sha256').update(b).digest('hex'),codec=E.pngCodec(PNG),tickets=new WeakMap();
const frameMaps=Object.freeze([null,...[[0,1],[1,0],[0,0],[1,1]].map(Object.freeze)]);
function functionSources(source){
 const found=new Map(),ast=A.parse(source,{ecmaVersion:2025,sourceType:'script'});
 function walk(node,parent){
  if(!node||typeof node!=='object')return;
  if(['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(node.type)){
   const name=node.id?.name||(parent?.type==='VariableDeclarator'?parent.id?.name:null)||(parent?.type==='Property'?parent.key?.name:null);
   if(name){const start=parent?.type==='Property'&&parent.method?parent.start:node.start;found.set(name,found.has(name)?null:source.slice(start,node.end));}
  }
  for(const [key,value]of Object.entries(node))if(!['start','end','loc','raw'].includes(key)){
   if(Array.isArray(value))for(const child of value)walk(child,node);
   else if(value&&typeof value==='object')walk(value,node);
  }
 }
 walk(ast,null);return found;
}
function prepare({source,expectedSha256,sourcePath='renderer.js',assets,scale=false}={}){
 if(typeof source!=='string'||Buffer.byteLength(source)>2*1024*1024||typeof sourcePath!=='string'||!sourcePath||sourcePath.length>4096||typeof scale!=='boolean')throw Error('frame-sampler-source-domain');
 if(!/^[0-9a-f]{64}$/.test(expectedSha256)||hash(source)!==expectedSha256)throw Error('frame-sampler-source-hash');
 if(!Array.isArray(assets)||!assets.length||assets.length>64)throw Error('frame-sampler-asset-count');
 const functions=functionSources(source),names=['composeLayers','composeProcessedLayer','createCanvas','calcLayerRects','loadImage'];
 if(scale||functions.has('rescaleImageToCanvasHeight'))names.push('rescaleImageToCanvasHeight');
 for(const name of names)if(typeof functions.get(name)!=='string')throw Error('frame-sampler-function-missing-or-ambiguous:'+name);
 const ids=new Set(),inputs=[];let total=0;
 for(const asset of assets){
  if(typeof asset?.id!=='string'||!asset.id||asset.id.length>512||ids.has(asset.id)||!(asset.bytes instanceof Uint8Array)||asset.bytes.length>8*1024*1024)throw Error('frame-sampler-asset-domain');
  ids.add(asset.id);total+=asset.bytes.length;if(total>32*1024*1024)throw Error('frame-sampler-total-byte-budget');
  const bytes=Buffer.from(asset.bytes),sha256=hash(bytes);if(sha256!==asset.sha256)throw Error('frame-sampler-asset-hash');
  const dimensions=V.inspectPNG(bytes,codec,{maxPixels:1024*512});
  if(dimensions.animated||dimensions.width>1024||dimensions.height>512)throw Error('frame-sampler-static-png-domain');
  inputs.push({id:asset.id,bytes,sha256,width:dimensions.width,height:dimensions.height});
 }
 const metadata={template:'original-renderer-frame-component-v1',templateVersion:1,sourcePath,sourceSha256:expectedSha256,scale,outputGeometry:{width:512,height:256,frames:2},inputs:inputs.map(({bytes,...row})=>row),functionHashes:Object.fromEntries(names.map(name=>[name,hash(functions.get(name).replace(/\r\n?/g,'\n').trim())])),runtimeVerified:false,completeConsumerClosureProven:false,readyToApply:false};
 const ticket=Object.freeze({metadata:JSON.parse(JSON.stringify(metadata))});tickets.set(ticket,{source,metadata,inputs});return ticket;
}
function splitFrames(decoded){
 if(decoded.width!==512||decoded.height!==256||decoded.data.length!==512*256*4)throw Error('frame-sampler-output-geometry');
 return [0,1].map(frame=>{const pixels=Buffer.alloc(256*256*4);for(let y=0;y<256;y++)pixels.set(decoded.data.subarray((y*512+frame*256)*4,(y*512+frame*256+256)*4),y*256*4);return hash(pixels);});
}
async function observe(page,ticket){
 const prepared=tickets.get(ticket);if(!prepared)throw Error('frame-sampler-fresh-preparation-required');
 const {source,metadata,inputs}=prepared;
 // Use only a caller-owned empty, isolated page. The module executes in Chrome,
 // never through eval/Function or a VM in the Node process.
 if(!await page.evaluate(()=>typeof globalThis.Renderer==='undefined'))throw Error('frame-sampler-empty-page-required');
 const errors=[],onError=e=>errors.push(String(e));page.on('pageerror',onError);let cdp,lex;
 try{
  await page.addScriptTag({content:source});if(errors.length)throw Error('frame-sampler-module-load-error');
  cdp=await page.context().newCDPSession(page);lex=await L.open(cdp);
  const remote=async expression=>{const r=await cdp.send('Runtime.evaluate',{expression,returnByValue:false});if(r.exceptionDetails)throw Error('frame-sampler-function-unavailable');return r.result;};
  const identities=[];
  async function identity(name,fn,scope){const sha256=await lex.source(fn);if(sha256!==metadata.functionHashes[name])throw Error('frame-sampler-function-drift:'+name);identities.push({name,sha256,...(scope===undefined?{}:{scope})});}
  async function verify(){
   lex.reset();identities.length=0;
   for(const name of ['composeLayers','composeProcessedLayer','createCanvas'])await identity(name,await remote('Renderer.'+name));
   const compose=await remote('Renderer.composeLayers'),calc=await lex.resolve(compose,'calcLayerRects');await identity('calcLayerRects',calc.remote,calc.scope);
   const loader=await remote('Renderer.ImageLoader.loadImage');await identity('loadImage',loader);
   if(metadata.functionHashes.rescaleImageToCanvasHeight){const resize=await lex.resolve(loader,'rescaleImageToCanvasHeight');await identity('rescaleImageToCanvasHeight',resize.remote,resize.scope);const create=await lex.resolve(resize.remote,'createCanvas');await identity('createCanvas',create.remote,create.scope);}
   return calc.remote;
  }
  const calc=await verify(),installed=await cdp.send('Runtime.callFunctionOn',{objectId:calc.objectId,functionDeclaration:'function(){Object.defineProperty(globalThis,"__dbmComponentRects",{value:this,configurable:true});return true;}',returnByValue:true});
  if(installed.exceptionDetails||installed.result.value!==true)throw Error('frame-sampler-rect-helper-install');
  const observations=[];
  for(const asset of inputs)for(let mapIndex=0;mapIndex<frameMaps.length;mapIndex++){
   const frames=frameMaps[mapIndex];
   const native=await page.evaluate(async({png,frames,scale})=>{
    const layer={model:{height:256},...(scale?{scale:true}:{}),...(frames?{frames}:{}),alpha:1};
    const image=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('frame-sampler-image-timeout')),15000);Renderer.ImageLoader.loadImage('data:image/png;base64,'+png,layer,(_src,_layer,img)=>{clearTimeout(timer);resolve(img);},()=>{clearTimeout(timer);reject(Error('frame-sampler-image-load'));});});
    layer.cachedImage=image;const rects=globalThis.__dbmComponentRects(layer,image.width,512,256,2),ctx=Renderer.createCanvas(512,256);Renderer.composeProcessedLayer(layer,ctx,rects);
    return {loaded:{width:image.width,height:image.height,kind:image instanceof HTMLCanvasElement?'canvas':'image'},rects,png:ctx.canvas.toDataURL('image/png').split(',')[1]};
   },{png:asset.bytes.toString('base64'),frames,scale:metadata.scale});
   if(typeof native.png!=='string'||native.png.length>4*1024*1024)throw Error('frame-sampler-native-png-budget');
   const png=Buffer.from(native.png,'base64'),decoded=PNG.sync.read(png),framesSha256=splitFrames(decoded);
   observations.push({assetId:asset.id,inputSha256:asset.sha256,mapIndex,frames,loaded:native.loaded,rects:native.rects,pixelsSha256:hash(decoded.data),framesSha256,pngSha256:hash(png),png});
   if(errors.length)throw Error('frame-sampler-page-error');
  }
  const before=JSON.stringify(identities);await verify();if(before!==JSON.stringify(identities))throw Error('frame-sampler-function-identity-changed');
  return {status:'completed-original-renderer-component-observations',...metadata,identities:JSON.parse(JSON.stringify(identities)),observations,pageErrors:errors,componentRuntimeVerified:true,runtimeVerified:false,completeConsumerClosureProven:false,readyToApply:false,newRules:0,gradePromotions:0};
 }finally{
  try{if(lex)await lex.close();}finally{try{await cdp?.detach();}finally{page.off('pageerror',onError);}}
 }
}
module.exports={prepare,observe,splitFrames,frameMaps};
