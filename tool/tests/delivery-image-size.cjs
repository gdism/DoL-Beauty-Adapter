'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict'),A=require('../vendor/acorn/acorn.js'),E=require('../src/engine.js'),policy=require('../src/application-policy.js').create();
const source=fs.readFileSync(path.join(__dirname,'../src/manager.js'),'utf8'),ast=A.parse(source,{ecmaVersion:2025});let declarations=[];
function walk(n){if(!n||typeof n!=='object')return;if(n.type==='FunctionDeclaration'&&n.id?.name==='verifyWorkspaceDelivery')declarations.push(n);for(const [k,v]of Object.entries(n))if(!['start','end','raw'].includes(k)&&v&&typeof v==='object')Array.isArray(v)?v.forEach(walk):walk(v);}
walk(ast);assert.equal(declarations.length,1);const fn=declarations[0],body=source.slice(fn.start,fn.end);
async function run({width,height,bad=false}){
 const pixels=new Uint8Array(width*height*4).fill(72),image={width,height,pixels},events=[],calls=[],model={width:512,height:256,scale:true};
 class Image {set src(_){Object.assign(this,image);queueMicrotask(()=>this.onload());}}
 const context={Image,Uint8Array,Promise,setTimeout,clearTimeout,sha:E.hash,bytesURL:()=> 'data:image/png;base64,fixture',workspaceAdmission:()=>policy,record:(name,data)=>events.push({name,...data}),document:{createElement(tag){assert.equal(tag,'canvas');return {width:0,height:0,getContext(){let drawn;return {drawImage(img){drawn=img;},getImageData(){return {data:drawn.pixels};}};}};}},Renderer:{CanvasModels:{main:model},ImageLoader:{loadImage(p,layer,success){calls.push({p,layer});const loaded=layer.scale?{width:256,height:256,pixels:new Uint8Array(256*256*4).fill(72)}:{...image,pixels:bad?new Uint8Array(pixels.length).fill(73):pixels};success(p,layer,loaded);}}}};
 vm.createContext(context);vm.runInContext(body+'\nglobalThis.verify=verifyWorkspaceDelivery;',context);const task=context.verify([{path:'img/test.png',bytes:new Uint8Array([1])}],{});
 if(bad)await assert.rejects(task,/实际图片与原图不一致/);else{const controls=await task;assert.equal(controls.length,1);assert.equal(controls[0].width,width);assert.equal(controls[0].height,height);assert.equal(controls[0].rgbaHash,await E.hash(pixels));assert.equal(events[0].name,'workspace-delivery-verified');}
 assert.equal(calls.length,1);assert.equal(calls[0].layer.scale,false);assert.equal(calls[0].layer.model,model);assert.equal(model.scale,true);return calls;
}
(async()=>{await run({width:30,height:30});await run({width:512,height:256});await run({width:30,height:30,bad:true});console.log('PASS delivery-image-size 3 groups; intrinsic dimensions preserved and wrong pixels still refuse');})().catch(e=>{console.error(e);process.exitCode=1;});
