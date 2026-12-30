/* Target-native isolated-layer observations. Never production admission. */
'use strict';
const crypto=require('crypto'),E=require('../src/engine.js'),V=require('../src/version-contracts.js'),PNG=require('../vendor/pngjs/browser.js').PNG;
const hash=b=>crypto.createHash('sha256').update(b).digest('hex'),tickets=new WeakMap();
function plain(value,depth=0,seen=new Set()){
 if(depth>8)throw Error('native-layer-options-depth');
 if(value===null||typeof value==='string'||typeof value==='boolean')return value;
 if(typeof value==='number'&&Number.isFinite(value))return value;
 if(!value||typeof value!=='object'||![Object.prototype,null,Array.prototype].includes(Object.getPrototypeOf(value))||seen.has(value))throw Error('native-layer-options-data');
 seen.add(value);const out=Array.isArray(value)?[]:{};
 for(const [key,d]of Object.entries(Object.getOwnPropertyDescriptors(value))){
  if(Array.isArray(value)&&key==='length')continue;
  if(['__proto__','prototype','constructor'].includes(key)||!Object.hasOwn(d,'value')||!d.enumerable)throw Error('native-layer-options-property');
  out[key]=plain(d.value,depth+1,seen);
 }
 seen.delete(value);return out;
}
function prepare({model,layer,options,path,bytes,sha256,protocolHash,output,frames}={}){
 if(!/^[A-Za-z_$][\w$]{0,127}$/.test(model||'')||!/^[A-Za-z_$][\w$]{0,127}$/.test(layer||'')||['__proto__','constructor','prototype'].includes(model)||['__proto__','constructor','prototype'].includes(layer))throw Error('native-layer-identity');
 if(typeof path!=='string'||!/^img\/[A-Za-z0-9 _./-]+\.png$/.test(path)||path.split('/').some(x=>!x||x==='.'||x==='..'))throw Error('native-layer-image-path');
 if(!/^[a-f0-9]{64}$/.test(protocolHash||''))throw Error('native-layer-protocol-hash');
 const copy=plain(options);if(!copy||Array.isArray(copy)||typeof copy!=='object'||JSON.stringify(copy).length>32768)throw Error('native-layer-options-object');
 if(!output||Object.keys(output).sort().join(',')!=='frames,height,width'||!['width','height','frames'].every(k=>Number.isSafeInteger(output[k])&&output[k]>0)||output.width>2048||output.height>2048||output.frames>8||output.width%output.frames||output.width*output.height>4*1024*1024)throw Error('native-layer-output');
 if(frames!==undefined&&(!Array.isArray(frames)||frames.length!==output.frames||frames.some(x=>!Number.isSafeInteger(x)||x<0||x>255)))throw Error('native-layer-frame-map');
 if(!(bytes instanceof Uint8Array)||bytes.length>8*1024*1024||hash(bytes)!==sha256)throw Error('native-layer-image-hash');
 const input=Buffer.from(bytes),dimensions=V.inspectPNG(input,E.pngCodec(PNG),{maxPixels:4*1024*1024});if(dimensions.animated)throw Error('native-layer-static-png');
 const data={model,layer,options:copy,path,bytes:input,sha256,protocolHash,output:{...output},...(frames===undefined?{}:{frames:[...frames]}),dimensions};
 const metadata={model,layer,path,inputSha256:sha256,protocolHash,output:{...output},dimensions,...(frames===undefined?{}:{frames:[...frames]})};
 const ticket=Object.freeze({metadata:JSON.parse(JSON.stringify(metadata))});tickets.set(ticket,data);return ticket;
}
function summarize(png,output){
 const decoded=PNG.sync.read(png);if(decoded.width!==output.width||decoded.height!==output.height)throw Error('native-layer-observed-geometry');
 const width=output.width/output.frames,frames=[];
 for(let f=0;f<output.frames;f++){const pixels=Buffer.alloc(width*output.height*4);let visible=0,partialAlpha=0;for(let y=0;y<output.height;y++){const row=decoded.data.subarray((y*output.width+f*width)*4,(y*output.width+(f+1)*width)*4);pixels.set(row,y*width*4);for(let x=3;x<row.length;x+=4){if(row[x])visible++;if(row[x]&&row[x]<255)partialAlpha++;}}frames.push({sha256:hash(pixels),visible,partialAlpha});}
 return {pixelsSha256:hash(decoded.data),pngSha256:hash(png),pixelBytes:decoded.data.length,frames};
}
async function observe(page,ticket){
 const input=tickets.get(ticket);if(!input)throw Error('native-layer-fresh-preparation-required');
 const {bytes,...args}=input;
 const result=await page.evaluate(async args=>{
  const api=DoLBeautyManager,before=await api.fingerprint(),protocol=await DBMApplicationPolicy.observe({Renderer,CanvasModel});
  if(protocol.hash!==args.protocolHash)throw Error('native-layer-host-protocol-mismatch');
  const model=CanvasModel.create(args.model),options=Object.assign(model.defaultOptions(),args.options),layers=model.compile(options),matches=layers.filter(l=>l.name===args.layer);
  if(matches.length!==1)throw Error('native-layer-compiled-layer-not-unique');const layer=matches[0];
  if(layer.src!==args.path||layer.show===false)throw Error('native-layer-compiled-path-or-visibility');
  if(args.frames)layer.frames=args.frames;
  if(layer.masksrc&&!(Array.isArray(layer.masksrc)&&layer.masksrc.length===0))throw Error('native-layer-external-mask-not-qualified');
  async function render(l,direct){
   Renderer.invalidateLayerCaches([l]);if(direct){l.image=direct;l.imageSrc=l.src;}
   const ctx=Renderer.createCanvas(args.output.width,args.output.height);
   await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('native-layer-render-timeout')),15000);Renderer.composeLayers(ctx,[l],args.output.frames,{renderingDone(){clearTimeout(timer);resolve();},error(error){clearTimeout(timer);reject(Error(String(error)));}});});
   return ctx.canvas.toDataURL('image/png').split(',')[1];
  }
  const img=new Image();await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('native-layer-reference-timeout')),15000);img.onload=()=>{clearTimeout(timer);resolve();};img.onerror=()=>{clearTimeout(timer);reject(Error('native-layer-reference-decode'));};img.src='data:image/png;base64,'+args.png;});
  if(img.naturalWidth!==args.dimensions.width||img.naturalHeight!==args.dimensions.height)throw Error('native-layer-reference-dimensions');
  const targetHeight=layer.scale?model.height:img.naturalHeight;if(!Number.isFinite(targetHeight)||targetHeight<1||targetHeight>2048||(layer.scale!==undefined&&typeof layer.scale!=='boolean'))throw Error('native-layer-reference-scale');const canvas=document.createElement('canvas');canvas.width=layer.scale?targetHeight*img.naturalWidth/img.naturalHeight:img.naturalWidth;canvas.height=targetHeight;if(canvas.width<1||canvas.width>4096||canvas.width*canvas.height>4*1024*1024)throw Error('native-layer-reference-scale-budget');const directContext=canvas.getContext('2d');directContext.imageSmoothingEnabled=false;directContext.drawImage(img,0,0,canvas.width,canvas.height);const referenceLoadGeometry={width:canvas.width,height:canvas.height,scale:!!layer.scale,modelHeight:model.height};
  const reference=await render({...layer,src:canvas},canvas),actual=await render({...layer});
  const after=await api.fingerprint(),end=await DBMApplicationPolicy.observe({Renderer,CanvasModel});if(before!==after||protocol.hash!==end.hash)throw Error('native-layer-host-changed');
  const selected=Object.fromEntries(['name','src','show','frames','animation','width','height','scale','alpha','blend','brightness','contrast','desaturate','z','dx','dy','filters'].filter(k=>layer[k]!==undefined).map(k=>[k,layer[k]]));
  return {reference,actual,referenceLoadGeometry,compiled:selected,optionsAfterCompile:JSON.parse(JSON.stringify(options)),fingerprint:before,protocolHash:protocol.hash,providers:window.modImgLoaderHooker?.imgLookupTable.get(args.path)?.map(p=>p.modName)||[]};
 },{...args,png:bytes.toString('base64')});
 for(const k of ['actual','reference'])if(typeof result[k]!=='string'||result[k].length>24*1024*1024)throw Error('native-layer-observation-budget');
 const actualPNG=Buffer.from(result.actual,'base64'),referencePNG=Buffer.from(result.reference,'base64'),actual=summarize(actualPNG,input.output),reference=summarize(referencePNG,input.output);
 return {status:'completed-target-native-isolated-layer-observation',template:'target-native-layer-image-v1',templateVersion:1,model:input.model,layer:input.layer,path:input.path,inputSha256:input.sha256,output:input.output,compiled:result.compiled,optionsAfterCompile:result.optionsAfterCompile,fingerprint:result.fingerprint,protocolHash:result.protocolHash,providers:result.providers,referenceLoadGeometry:result.referenceLoadGeometry,actual,reference,pixelsEqual:actual.pixelsSha256===reference.pixelsSha256,actualPNG,referencePNG,scope:'compiled target layer and explicit options/frame override; direct original-byte reference bypasses target image loader; not whole character, source-state migration, all consumers or production delivery/admission',readyToApply:false,newApplicationAdmissions:0};
}
module.exports={prepare,observe,summarize};
