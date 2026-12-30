/* Browser observation of an original migration fragment and native option producers. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DBMNativeAliasProbe=factory();})(globalThis,()=>{
'use strict';
const clone=v=>JSON.parse(JSON.stringify(v));
function nativeLayout(width,height,scale,modelHeight){if(typeof scale!=='boolean'||![width,height,modelHeight].every(n=>Number.isSafeInteger(n)&&n>0))throw Error('native-reference-layout-invalid');const h=scale?modelHeight:height,w=scale?width*h/height:width;if(!Number.isSafeInteger(w)||w*h>32*1024*1024)throw Error('native-reference-layout-outside-budget');return {width:w,height:h,imageSmoothingEnabled:false};}
function invoke(text,env=globalThis) {
 const messages=[],saved=['warn','error'].map(k=>({k,d:Object.getOwnPropertyDescriptor(env.console,k)}));
 for(const {d}of saved)if(!d||!Object.hasOwn(d,'value')||typeof d.value!=='function'||!d.configurable)throw Error('macro-console-not-interceptable');
 const output=env.document.createElement('div');
 try {
  for(const {k,d}of saved)Object.defineProperty(env.console,k,{...d,value:function(...args){messages.push({kind:k,text:args.map(x=>String(x?.stack||x)).join(' ')});return d.value.apply(this,args);}});
  new env.SugarCube.Wikifier(output,text);
  const errors=[...output.querySelectorAll('.error')].map(x=>x.textContent);
  if(errors.length||messages.length)throw Error('native-macro-diagnostic:'+JSON.stringify({errors,messages}));
  return {errors,messages};
 }finally{for(const {k,d}of saved)Object.defineProperty(env.console,k,d);}
}
async function withState(vars,temps,patch,fn) {
 const saved=Object.entries(patch).map(([k,value])=>({k,value:clone(value),d:Object.getOwnPropertyDescriptor(vars,k)})),temporary=Object.getOwnPropertyDescriptors(temps);
 for(const p of saved)if(['__proto__','prototype','constructor'].includes(p.k)||p.d&&(!Object.hasOwn(p.d,'value')||!p.d.writable)||!p.d&&(!Object.isExtensible(vars)||p.k in vars))throw Error('unsafe-native-state-patch');
 if(Reflect.ownKeys(temporary).some(k=>!temporary[k].configurable))throw Error('native-temporary-not-restorable');
 try {for(const p of saved)vars[p.k]=p.value;return await fn();}
 finally {
  for(const p of saved.reverse())if(p.d)Object.defineProperty(vars,p.k,p.d);else delete vars[p.k];
  for(const k of Reflect.ownKeys(temps))if(!Object.hasOwn(temporary,k)){if(!delete temps[k])throw Error('native-temporary-restore-failed');}
  Object.defineProperties(temps,temporary);
 }
}
function maskPaths(value){if(value===null||value===undefined||value==='')return [];if(typeof value==='string')return [value];if(Array.isArray(value))return value.flatMap(x=>typeof x==='string'?[x]:x&&typeof x.path==='string'?[x.path]:(()=>{throw Error('unknown-native-mask-descriptor');})());throw Error('unknown-native-mask-value');}
async function observe({kind='alias',producer,version,context,cases,hostCatalog,maskReferences={}}) {
 const tail=kind==='normalized-tail',labels=kind==='finite-label';if(!tail&&!labels&&kind!=='alias')throw Error('native-probe-kind-unsupported');const producerControls=[];let producerFunctionSha256=null,liquidHelperSource=null,selectorSource=null;
 const E=DBMEngine,codec=E.pngCodec(DBMPNG.PNG),vars=V,temps=T,initial=await E.hash(JSON.stringify(vars)),initialFields=Object.fromEntries(Object.entries(vars).map(([k,v])=>[k,JSON.stringify(v)])),tempBefore=Object.getOwnPropertyDescriptors(temps),guards=[],controls=[],discovery=[];
 const bytes=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0)),uri=b=>'data:image/png;base64,'+btoa(Array.from(b,x=>String.fromCharCode(x)).join(''));
 const ids=[...new Set(cases.map(c=>c.component))],host=await DBMVersionContracts.verify({catalog:hostCatalog,version,components:ids});
 if(!host.ok)throw Error('native-live-contract-rejected:'+host.issues.join(','));
 const baseWorn=clone(vars.worn),maps=tail||labels?[]:[...new Map(cases.map(c=>[c.mapping.from,c.mapping])).values()];
 const patch=(map,fix,worn=baseWorn,length='short')=>({fringetype:map.from,fringelengthstage:length,objectVersion:fix==='missing'?{}:{hairFix:fix},savedHairStyles:null,worn});
 const compile=(allowHidden=false,selected)=>{temps.modeloptions=CanvasModel.create('main').defaultOptions();invoke('<<modelprepare-player-body>><<modelprepare-player-clothes>>');const produced=labels?{field:selected.field,label:temps.modeloptions[selected.field],combined:setup.bodyliquid.combined(selected.key)}:tail?{facestyle:temps.modeloptions.facestyle,level:temps.modeloptions.tears}:{type:temps.modeloptions.hair_fringe_type,length:temps.modeloptions.hair_fringe_length};const model=CanvasModel.create('main'),layer=model.compile(temps.modeloptions).find(l=>l.name===(labels?selected.layer:tail?'tears':'hair_fringe'));if(!layer||(!allowHidden&&layer.show===false))throw Error('native-selected-layer-not-visible');return {model,layer,produced};};
 const liquidPatch=(key,amount,worn=baseWorn,species='mixed')=>{const player=clone(vars.player);if(!player.bodyliquid?.[key])throw Error('native-liquid-state-missing');const values=species==='mixed'?{goo:Math.floor(amount/3),semen:Math.floor(amount/3),nectar:amount-2*Math.floor(amount/3)}:{goo:0,semen:0,nectar:0,[species]:amount};player.bodyliquid[key]={...player.bodyliquid[key],...values};return {player,worn};};
 if(labels){if(typeof setup.bodyliquid?.combined!=='function'||typeof Array.prototype.select!=='function')throw Error('native-liquid-helper-missing');liquidHelperSource=Function.prototype.toString.call(setup.bodyliquid.combined);selectorSource=Function.prototype.toString.call(Array.prototype.select);for(const selected of producer.fields)for(const witness of selected.witnesses)for(const species of ['goo','semen','nectar','mixed'])await withState(vars,temps,liquidPatch(selected.key,witness.amount,baseWorn,species),async()=>{const live=compile(true,selected);if(live.produced.combined!==witness.amount||live.produced.label!==witness.label||(witness.label===null?live.layer.show!==false:live.layer.show===false))throw Error('native-liquid-producer-mismatch');producerControls.push({field:selected.field,key:selected.key,amount:witness.amount,species,label:witness.label,produced:live.produced,visible:live.layer.show!==false,path:live.layer.src});});}
 if(tail){const fn=globalThis[producer?.name];if(typeof fn!=='function')throw Error('native-numeric-producer-missing');producerFunctionSha256=await E.hash(Function.prototype.toString.call(fn).replace(/\r\n?/g,'\n').trim());if(producerFunctionSha256!==producer.functionSha256)throw Error('native-numeric-producer-source-mismatch');for(const witness of producer.witnesses)await withState(vars,temps,{pain:witness.value,facestyle:'default',worn:baseWorn},async()=>{const live=compile(true),helperValue=fn(vars.pain);if(helperValue!==witness.expected||live.produced.level!==witness.expected||live.produced.facestyle!=='default'||(witness.expected===0?live.layer.show!==false:live.layer.show===false))throw Error('native-numeric-producer-mismatch');producerControls.push({value:vars.pain,helperValue,produced:live.produced,visible:live.layer.show!==false,path:live.layer.src});});}
 for(const map of maps)for(const fix of ['missing',0,1,2])await withState(vars,temps,patch(map,fix),async()=>{invoke(context.block);const actual=vars.fringetype;if(![map.from,map.to].includes(actual))throw Error('native-alias-unexpected-value');const live=compile();guards.push({mapping:map,hairFixBefore:fix,hairFixAfter:vars.objectVersion.hairFix,actualValue:actual,migrated:actual===map.to,produced:live.produced,path:live.layer.src,maskPaths:maskPaths(live.layer.masksrc),scope:'exact original fragment invocation; not whole backComp or save-load lifecycle'});});
 const states=[{name:'original-initial-clothing',worn:baseWorn}];
 if(!tail&&!labels)for(const item of setup.clothes.head.filter(x=>x.mask_img===1).slice(0,32)) {
  const worn=clone(baseWorn);worn.head={...clone(item),colour:'black',acc_colour:'black'};
  try {const candidate=await withState(vars,temps,patch(maps[0],1,worn),async()=>{invoke(context.block);const live=compile();return {name:item.name,paths:maskPaths(live.layer.masksrc)};});discovery.push({...candidate,status:'observed'});if(candidate.paths.length){states.push({name:'original-head-clothing:'+item.name,worn});break;}}
  catch(e){discovery.push({name:item.name,status:'rejected',reason:String(e)});}
 }
 if(labels&&cases.some(c=>c.hasMask)){const item=setup.clothes.over_upper.find(x=>x.name==='kaiju costume');if(!item)throw Error('native-required-mask-clothing-missing');const worn=clone(baseWorn);worn.over_upper={...clone(item),colour:'black',acc_colour:'black'};states.push({name:'original-over-upper:kaiju costume',worn});}
 async function render(layer,geometry,directImage) {
  Renderer.invalidateLayerCaches([layer]);if(directImage){layer.image=directImage;layer.imageSrc=layer.src;}const canvas=Renderer.createCanvas(geometry.width*geometry.frames,geometry.height);
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('native-render-timeout')),15000);Renderer.composeLayers(canvas,[layer],geometry.frames,{renderingDone(){clearTimeout(timer);resolve();},error(e){clearTimeout(timer);reject(Error(String(e)));}});});
  const rgba=new Uint8Array(canvas.getImageData(0,0,canvas.canvas.width,canvas.canvas.height).data);let visible=0;for(let i=3;i<rgba.length;i+=4)if(rgba[i])visible++;return {sha256:await E.hash(rgba),visible,width:canvas.canvas.width,height:canvas.canvas.height};
 }
 async function surface(image){const width=image?.naturalWidth||image?.width,height=image?.naturalHeight||image?.height;if(!width||!height)throw Error('native-effective-surface-not-loaded');const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);return {width,height,rgbaSha256:await E.hash(new Uint8Array(ctx.getImageData(0,0,width,height).data))};}
 const decodedReferences=new Map();
 async function loaded(path,delivered,referenceBytes,layer) {
  const image=delivered||Renderer.ImageCaches[path];if(!referenceBytes)throw Error('native-effective-reference-missing:'+path);
  const referenceEncodedSha256=await E.hash(referenceBytes),key=referenceEncodedSha256+':'+layer.scale+':'+layer.model.height;let expected=decodedReferences.get(key);
  if(!expected){expected=await surface(await decodeCanvas(referenceBytes,layer));decodedReferences.set(key,expected);}
  const actual=await surface(image),sameSurface=actual.width===expected.width&&actual.height===expected.height&&actual.rgbaSha256===expected.rgbaSha256;
  return {path,representation:image.constructor.name,encodedBytesObserved:false,referenceEncodedSha256,bytes:referenceBytes.length,...actual,referenceWidth:expected.width,referenceHeight:expected.height,referenceRgbaSha256:expected.rgbaSha256,sameSurface};
 }
 async function decodeCanvas(data,layer){const bitmap=await createImageBitmap(new Blob([data],{type:'image/png'}));try{const layout=layer?nativeLayout(bitmap.width,bitmap.height,layer.scale,layer.model.height):{width:bitmap.width,height:bitmap.height,imageSmoothingEnabled:false},canvas=document.createElement('canvas');canvas.width=layout.width;canvas.height=layout.height;const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=layout.imageSmoothingEnabled;ctx.drawImage(bitmap,0,0,layout.width,layout.height);return canvas;}finally{bitmap.close();}}
 async function reference(layer,geometry,original){
  const source=await decodeCanvas(original,layer),paths=maskPaths(layer.masksrc),saved=[];
  try {
   for(const path of paths){if(!maskReferences[path])throw Error('native-reference-mask-missing');for(const object of [Renderer.ImageCaches,Renderer.ImageErrors]){const d=Object.getOwnPropertyDescriptor(object,path);if(d&&!d.configurable)throw Error('native-reference-cache-not-restorable');saved.push({object,path,d});}Renderer.ImageCaches[path]=await decodeCanvas(bytes(maskReferences[path]),layer);delete Renderer.ImageErrors[path];}
   return await render({...layer,src:source},geometry,source);
  }finally{for(const {object,path,d}of saved.reverse())if(d)Object.defineProperty(object,path,d);else delete object[path];}
 }
 for(const c of cases) {
  const original=bytes(c.original),converted=bytes(c.converted);if(await E.hash(original)!==c.originalSha256||await E.hash(converted)!==c.convertedSha256)throw Error('native-artwork-transport-mismatch');
  const decodedInput=await decodeCanvas(original),inputLayout={width:decodedInput.width,height:decodedInput.height};if(inputLayout.width!==c.inputLayout?.width||inputLayout.height!==c.inputLayout?.height)throw Error('native-input-layout-mismatch');
  const applied=await DoLBeautyManager.apply([{path:c.targetPath,bytes:converted}],{scope:'isolated M3 alias verifier'});
  try {for(const state of states)await withState(vars,temps,labels?liquidPatch(c.key,c.index,state.worn):tail?{pain:producerControls.find(p=>p.produced.level===c.level&&p.visible)?.value,facestyle:c.facestyle,worn:state.worn}:patch(c.mapping,1,state.worn,c.length),async()=>{
   if(!tail&&!labels)invoke(context.block);const live=compile(false,c);if((labels?(live.produced.label!==c.label||live.produced.combined!==c.index):tail?(live.produced.facestyle!==c.facestyle||live.produced.level!==c.level):(vars.fringetype!==c.mapping.to||live.produced.type!==c.mapping.to||live.produced.length!==c.length))||live.layer.src!==c.targetPath)throw Error('native-producer-path-mismatch');
   if(labels){const active=state.name==='original-over-upper:kaiju costume'&&c.hasMask,paths=maskPaths(live.layer.masksrc);if(active?(paths.length!==1||paths[0]!==c.maskPath):paths.length)throw Error('native-mask-condition-mismatch');}
   const actualLayer={...live.layer},expected=await reference({...live.layer},c.geometry,original),actual=await render(actualLayer,c.geometry);
   const occluded=labels&&c.hasMask&&state.name==='original-over-upper:kaiju costume'&&expected.visible===0&&actual.visible===0&&controls.some(p=>p.caseId===c.caseId&&p.state==='original-initial-clothing'&&p.visibility==='visible'&&p.actual.visible>0&&p.expected.visible>0&&p.originalSha256===c.originalSha256&&p.convertedSha256===c.convertedSha256&&p.applied.outputHash===applied.outputHash);
   if((!expected.visible||!actual.visible)&&!occluded||actual.sha256!==expected.sha256)throw Error('native-pixel-or-visibility-mismatch:'+JSON.stringify({component:c.component,variant:c.variant,state:state.name,targetPath:c.targetPath,expected,actual,inputSurface:await surface(await decodeCanvas(original)),deliveredSurface:await surface(actualLayer.image),hookKeys:Object.keys(window.modImgLoaderHooker||{}),loader:String(Renderer.ImageLoader.loadImage).slice(0,1000)}));
   const effectiveImage=await loaded(live.layer.src,actualLayer.image,converted,live.layer),dependencies=await Promise.all(maskPaths(live.layer.masksrc).map(p=>loaded(p,null,maskReferences[p]?bytes(maskReferences[p]):null,live.layer)));
   controls.push({caseId:c.caseId,component:c.component,route:c.route,variant:c.variant,inputLayout,sourcePath:c.sourcePath,targetPath:live.layer.src,originalSha256:c.originalSha256,convertedSha256:c.convertedSha256,effectiveImage,dependencies,applied,visibility:occluded?'occluded-native-mask':'visible',produced:live.produced,state:state.name,guardState:labels?{field:c.field,index:c.index,bodyliquid:clone(vars.player.bodyliquid[c.key]),overUpper:vars.worn.over_upper.name}:tail?{pain:vars.pain,facestyle:vars.facestyle,tears:live.produced.level}:{hairFixBefore:1,hairFixAfter:vars.objectVersion.hairFix,fringetype:vars.fringetype},maskPaths:maskPaths(live.layer.masksrc),expected,actual,status:'passed',referenceSourceBypassedLoader:true,referenceMasksBypassedLoader:true,reference:'independently decoded original artwork and ZIP masks preloaded into target-native compose; converter and ImageLoader bypassed'});
  });}finally{await DoLBeautyManager.undo();}
 }
 const restored=initial===await E.hash(JSON.stringify(vars))&&Reflect.ownKeys(temps).length===Reflect.ownKeys(tempBefore).length&&Reflect.ownKeys(tempBefore).every(k=>{const a=Object.getOwnPropertyDescriptor(temps,k),b=tempBefore[k];return a&&Object.keys(a).every(f=>a[f]===b[f]);});
 if(!restored){const fields=[...new Set([...Object.keys(initialFields),...Object.keys(vars)])].filter(k=>initialFields[k]!==JSON.stringify(vars[k])).map(k=>({key:k,before:initialFields[k]?.slice(0,180),after:JSON.stringify(vars[k])?.slice(0,180)})),temporary=[...new Set([...Reflect.ownKeys(tempBefore),...Reflect.ownKeys(temps)])].filter(k=>{const a=Object.getOwnPropertyDescriptor(temps,k),b=tempBefore[k];return !a||!b||Object.keys(a).some(f=>a[f]!==b[f]);}).map(String);throw Error('native-state-not-restored:'+JSON.stringify({fields,temporary,controls:controls.length}));}
 return {kind,producerControls,producerFunctionSha256,liquidHelperSource,selectorSource,host,guards,controls,discovery,states:states.map(x=>x.name),restored,fullWidgetInvoked:false,fullPackAccepted:false,defaultAdmissionChanged:false};
}
return {invoke,withState,maskPaths,nativeLayout,observe};
});
