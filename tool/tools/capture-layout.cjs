'use strict';
const host=require('./native-host.cjs'),fs=require('fs'),path=require('path');
module.exports=options=>host.withHost({...options,build:null},async page=>{
 await page.waitForFunction(()=>window.SugarCube?.State?.passage==='Start',null,{timeout:120000});
 const table=await page.evaluate(()=>{
  const model=Renderer.CanvasModels.main;
  const layers=Object.fromEntries(Object.entries(model.layers).map(([key,l])=>
   [key,{src:String(l.srcfn),mask:String(l.masksrcfn),frames:l.frames,scale:l.scale,scaleFn:String(l.scalefn),width:l.width,height:l.height}]));
  const heads=(setup.clothes?.head||[]).map(({name,variable,mainImage,accessory,back_img})=>
   ({name,variable,mainImage,accessory,back_img}));
  const clothes=Object.fromEntries(Object.entries(setup.clothes||{}).filter(([,v])=>Array.isArray(v))
   .map(([k,v])=>[k,v.map(i=>[i?.name,i?.variable,i?.mainImage,i?.accessory,i?.back_img])]));
  return {layers,heads,clothes,hair:JSON.parse(JSON.stringify(setup.hair||{}))};
 });
 if(!Object.keys(table.layers).length)throw Error('empty-renderer');
 fs.writeFileSync(path.join(options.output,'layout.json'),JSON.stringify({...table,sha:options.htmlSha256}));
});
