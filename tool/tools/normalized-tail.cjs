/* Byte-preserving finite tail ratios, instantiated at the actual decoded height. */
'use strict';
const fs=require('fs'),S=require('./source-contracts.cjs');
const TEMPLATE=Object.freeze({id:'normalized-finite-tail',version:1,scope:'same asset byte protocol and consumer sampling; candidate only',loss:'none: PNG bytes and all tail samples retained',inverse:'same finite domain; exact bytes remain unchanged'});
const fail=m=>{throw Error(m);},positive=n=>Number.isSafeInteger(n)&&n>0;
function ratio(a,b){if(!Number.isSafeInteger(a)||a<0||!positive(b))fail('invalid-tail-ratio');let x=a,y=b;while(y){const n=x%y;x=y;y=n;}return [a/x,b/x];}
function derive(layouts,geometry){
 if(!Array.isArray(layouts)||layouts.length<2||layouts.length>64||geometry?.scale!==true||!['width','height','frames'].every(k=>positive(geometry[k]))||geometry.frames>64)fail('unsupported-normalized-tail-domain');
 const frameRatio=ratio(geometry.width,geometry.height),tails=new Map(),heights=new Set();
 for(const slot of layouts){
  if(slot.format!=='PNG'||slot.animated!==false||!['width','height','frameWidth','frameHeight','nativeFrames'].every(k=>positive(slot[k]))||slot.frameHeight!==slot.height||slot.nativeFrames!==geometry.frames||slot.tailWidths!==undefined||slot.scaling!==undefined&&slot.scaling!=='model-height')fail('unproven-original-tail-layout');
  const tail=slot.width-slot.frameWidth*slot.nativeFrames;if(!Number.isSafeInteger(tail)||tail<0||tail>=slot.frameWidth||tail!==(slot.trailingWidth||0)||JSON.stringify(ratio(slot.frameWidth,slot.height))!==JSON.stringify(frameRatio))fail('sampling-geometry-changed');
  const r=ratio(tail,slot.height);tails.set(JSON.stringify(r),r);heights.add(slot.height);
 }
 const tailRatios=[...tails.values()].sort((a,b)=>a[0]/a[1]-b[0]/b[1]);if(heights.size<2||tailRatios.length<2||tailRatios.length>16||tailRatios[0][0]!==0)fail('not-a-resolution-and-tail-transition');
 return {template:TEMPLATE,geometry:{width:geometry.width,height:geometry.height,frames:geometry.frames,scale:true},frameRatio,tailRatios,sourceLayouts:structuredClone(layouts)};
}
function validate(domain){const rebuilt=derive(domain.sourceLayouts,domain.geometry);if(S.hash(rebuilt)!==S.hash(domain))fail('normalized-tail-parameters-changed');return true;}
function slot(domain,height,path){
 validate(domain);if(!positive(height)||height>16384)fail('unsupported-input-height');
 const scale=r=>{const n=BigInt(height)*BigInt(r[0]),d=BigInt(r[1]);if(n%d)fail('nonintegral-tail-domain-at-height');const result=Number(n/d);if(!Number.isSafeInteger(result))fail('tail-domain-overflow');return result;};
 const fw=scale(domain.frameRatio),tails=domain.tailRatios.map(scale),width=fw*domain.geometry.frames;
 if(!positive(fw)||!positive(width)||tails.some(t=>t<0||t>=fw)||(width+Math.max(...tails))*height>32*1024*1024)fail('normalized-tail-image-budget');
 return {path,format:'PNG',animated:false,width,height,frameWidth:fw,frameHeight:height,nativeFrames:domain.geometry.frames,tailWidths:tails};
}
function accepts(domain,d){try{const s=slot(domain,d.height,'img/check.png');return d.format==='PNG'&&d.animated===false&&s.tailWidths.includes(d.width-s.width);}catch{return false;}}
const implementationHash=()=>S.hash(fs.readFileSync(__filename));
module.exports={TEMPLATE,derive,validate,slot,accepts,ratio,implementationHash};
