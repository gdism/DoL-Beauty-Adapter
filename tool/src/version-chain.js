/* Component schema graph. Artist bytes are integrity data, never version signatures. */
(function(root,factory){
 const api=factory(typeof module==='object'&&module.exports?require('./engine.js'):root.DBMEngine);
 if(typeof module==='object'&&module.exports)module.exports=api;else root.DBMVersionChain=api;
})(globalThis,E=>{
'use strict';
const fail=message=>{throw Error(message);};
const cancelled=signal=>{if(signal?.aborted)throw new DOMException('取消','AbortError');};
const imagePath=p=>{E.path(p);if(!p.startsWith('img/'))fail('chain-path-outside-img:'+p);return p;};
const cloneTree=tree=>new E.Tree([...tree.files].map(([p,b])=>[p,new Uint8Array(b)]),[...tree.dirs].filter(Boolean));
const freeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;};
function dimensionsMatch(a,b){
 if(!a||[a.width,a.height].some(n=>!Number.isSafeInteger(n)||n<1))return false;
 const exact=a.width===b.width&&a.height===b.height;
 const tail=b.tailWidths!==undefined&&a.height===b.height&&b.tailWidths.includes(a.width-b.frameWidth*b.nativeFrames);
 const scaled=b.scaling==='model-height'&&BigInt(a.width)*BigInt(b.height)===BigInt(b.width)*BigInt(a.height);
 return (exact||scaled||tail)&&(b.format===undefined||a.format===b.format)&&(b.animated===undefined||a.animated===b.animated);
}
// Proof annotations and nominal distribution resolution do not define an artist's schema.
function schema(slot,{includePath=true,proportional=slot.scaling==='model-height'}={}){
 const result={...slot};if(!includePath)delete result.path;
 if(slot.tailWidths!==undefined){delete result.width;delete result.trailingWidth;result.tailWidths=[...slot.tailWidths].sort((a,b)=>a-b);}
 if(proportional){
  const ratio=(a,b)=>{let x=a,y=b;while(y){const n=x%y;x=y;y=n;}return [a/x,b/x];};
  result.width=ratio(slot.width,slot.height);result.height=[1,1];
  for(const field of ['frameWidth','frameHeight'])if(slot[field]!==undefined)result[field]=ratio(slot[field],slot.height);
 }
 // Stable field order: hand-authored JSON key order is not a version difference.
 return JSON.stringify(Object.fromEntries(Object.entries(result).sort(([a],[b])=>a.localeCompare(b,'en'))));
}
function equivalentEdgeSlots(a,b){
 if(!dimensionsMatch(a,b)||!dimensionsMatch(b,a))return false;
 const proportional=a.scaling==='model-height'&&b.scaling==='model-height';
 const strip=slot=>{const s={...slot};delete s.scaling;return s;};
 return schema(strip(a),{includePath:false,proportional})===schema(strip(b),{includePath:false,proportional});
}
// A guarded identity relation: only the actual layout intersection may cross.
function matchingLayouts(a,b){
 if([a,b].some(s=>s.format!=='PNG'||s.animated!==false||!['width','height','frameWidth','frameHeight','nativeFrames'].every(k=>Number.isSafeInteger(s[k])&&s[k]>0)))return [];
 const variants=s=>(s.tailWidths||[s.trailingWidth||0]).map(t=>({width:s.frameWidth*s.nativeFrames+t,height:s.height,format:s.format,animated:s.animated}));
 const resolve=(s,d)=>{
  if(!dimensionsMatch(d,s))return null;const r={...s,width:d.width,height:d.height};
  if(s.scaling==='model-height'){for(const k of ['frameWidth','frameHeight']){const n=BigInt(s[k])*BigInt(d.height),den=BigInt(s.height);if(n%den)return null;r[k]=Number(n/den);}}
  delete r.scaling;delete r.tailWidths;
  const tail=r.width-r.frameWidth*r.nativeFrames;if(!Number.isSafeInteger(r.frameWidth)||!Number.isSafeInteger(r.frameHeight)||!Number.isSafeInteger(tail)||tail<0||tail>=r.frameWidth)return null;
  if(tail)r.trailingWidth=tail;else delete r.trailingWidth;return r;
 };
 const out=[],seen=new Set();for(const d of [...variants(a),...variants(b)]){
  const x=resolve(a,d),y=resolve(b,d);if(!x||!y||schema(x,{includePath:false,proportional:false})!==schema(y,{includePath:false,proportional:false}))continue;
  const k=d.width+':'+d.height;if(!seen.has(k)){seen.add(k);out.push(x);}
 }return out;
}
// Fixed static-PNG padding has a conditional inverse, never a crop-anything rule.
function paddingEdgeSlots(a,b){
 if(a.tailWidths!==undefined||b.tailWidths!==undefined)return false;
 if(a.scaling!==undefined||b.scaling!==undefined||a.format!=='PNG'||b.format!=='PNG'||a.animated!==false||b.animated!==false)return false;
 if(!['frameWidth','frameHeight','nativeFrames'].every(k=>Number.isSafeInteger(a[k])&&a[k]===b[k]))return false;
 if(b.width<=a.width||(b.trailingWidth||0)<=(a.trailingWidth||0))return false;
 const strip=s=>{const r={...s};for(const k of ['path','width','trailingWidth'])delete r[k];return r;};
 return schema(strip(a),{includePath:false})===schema(strip(b),{includePath:false});
}
const MAX_PADDING_PIXELS=16*1024*1024;
function staticPNG(bytes){
 const sig=[137,80,78,71,13,10,26,10],u32=i=>bytes[i]*16777216+bytes[i+1]*65536+bytes[i+2]*256+bytes[i+3];
 if(!(bytes instanceof Uint8Array)||bytes.length<45||sig.some((n,i)=>bytes[i]!==n))fail('padding-static-png-required');
 let pos=8,header=null,ended=false;
 while(pos<=bytes.length-12){
  const n=u32(pos);if(n>bytes.length-pos-12)fail('padding-invalid-png-chunk');
  const type=String.fromCharCode(...bytes.subarray(pos+4,pos+8));
  if(pos===8&&(type!=='IHDR'||n!==13))fail('padding-invalid-png-header');
  if(type==='IHDR'){if(header||n!==13)fail('padding-invalid-png-header');header={width:u32(pos+8),height:u32(pos+12)};}
  if(['acTL','fcTL','fdAT'].includes(type))fail('padding-animated-png-unsupported');
  if(!['IHDR','IDAT','IEND','tEXt','zTXt','iTXt'].includes(type))fail('padding-png-metadata-needs-policy:'+type);
  pos+=n+12;if(type==='IEND'){if(n||pos!==bytes.length)fail('padding-invalid-png-end');ended=true;break;}
 }
 if(!header||!ended||pos!==bytes.length)fail('padding-invalid-png');
 if(bytes[24]!==8||bytes[25]!==6)fail('padding-unsupported-png-sample-format');
 if(!header.width||!header.height||header.width>MAX_PADDING_PIXELS/header.height)fail('padding-image-budget-exceeded');
 return header;
}
async function convertPadding(bytes,before,after,{codec,inspect,signal}){
 if(typeof codec?.decode!=='function'||typeof codec?.encode!=='function')fail('padding-codec-required');
 cancelled(signal);
 if(after.width>MAX_PADDING_PIXELS/after.height)fail('padding-image-budget-exceeded');
 const header=staticPNG(bytes),image=codec.decode(new Uint8Array(bytes));
 if(header.width!==before.width||header.height!==before.height||image.width!==header.width||image.height!==header.height||!(image.data instanceof Uint8Array)||image.data.length!==image.width*image.height*4)fail('padding-decoded-layout-mismatch');
 const delta=after.width-before.width;
 if(delta<0)for(let y=0;y<image.height;y++)for(let x=after.width*4;x<image.width*4;x++)if(image.data[y*image.width*4+x]!==0)fail('padding-inverse-would-discard-data');
 cancelled(signal);
 const data=new Uint8Array(after.width*after.height*4),copied=Math.min(before.width,after.width)*4;
 for(let y=0;y<after.height;y++)data.set(image.data.subarray(y*before.width*4,y*before.width*4+copied),y*after.width*4);
 const output=new Uint8Array(codec.encode({width:after.width,height:after.height,data:new Uint8Array(data)}));
 const outHeader=staticPNG(output),decoded=codec.decode(new Uint8Array(output));
 if(outHeader.width!==after.width||outHeader.height!==after.height||decoded.width!==after.width||decoded.height!==after.height||!(decoded.data instanceof Uint8Array)||decoded.data.length!==data.length||decoded.data.some((v,i)=>v!==data[i]))fail('padding-output-pixel-mismatch');
 const dimensions=await inspect(new Uint8Array(output),after.path);cancelled(signal);
 if(!dimensionsMatch(dimensions,after))fail('padding-output-inspection-mismatch');
 return {bytes:output,dimensions,receipt:{operation:delta>0?'append-zero-columns':'remove-zero-columns',columns:Math.abs(delta),inputSha256:await E.hash(bytes),outputSha256:await E.hash(output),preserved:'retained RGBA samples',reencoded:true,metadataPreserved:false,inverse:'zero-RGBA tail only; exact original bytes require backup'}};
}
function validate(catalog){
 if(catalog?.schemaVersion!==1||!Array.isArray(catalog.versions)||!catalog.versions.length)fail('invalid-chain-schema');
 const versions=new Set(catalog.versions),ids=new Set(),paths=new Map();
 if(versions.size!==catalog.versions.length||catalog.versions.some(v=>typeof v!=='string'||!v))fail('invalid-chain-versions');
 if(!Array.isArray(catalog.components)||!catalog.components.length||!Array.isArray(catalog.edges))fail('invalid-chain-components');
 const evidence=new Set();
 for(const row of catalog.evidence||[]){
  if(!row.id||evidence.has(row.id)||!/^([a-f0-9]{64})$/.test(row.sourceSha256)||!row.source||!row.scope)fail('invalid-chain-evidence');
  evidence.add(row.id);
 }
 for(const component of catalog.components){
  if(!component.id||ids.has(component.id)||!component.contracts)fail('duplicate-or-invalid-component');
  ids.add(component.id);
  for(const [version,contract]of Object.entries(component.contracts)){
   if(!versions.has(version)||!contract.slots||!Object.keys(contract.slots).length)fail('invalid-component-contract');
   const local=new Set();
   for(const slot of Object.values(contract.slots)){
    imagePath(slot.path);
    if(local.has(slot.path)||[slot.width,slot.height].some(n=>!Number.isSafeInteger(n)||n<1))fail('invalid-slot-layout');
    if(slot.scaling!==undefined&&slot.scaling!=='model-height')fail('unsupported-slot-scaling');
    for(const field of ['frameWidth','frameHeight','nativeFrames'])if(slot[field]!==undefined&&(!Number.isSafeInteger(slot[field])||slot[field]<1))fail('invalid-frame-layout');
    if(slot.tailWidths!==undefined&&(!Array.isArray(slot.tailWidths)||slot.tailWidths.length<2||slot.tailWidths.length>16||slot.format!=='PNG'||slot.animated!==false||slot.scaling!==undefined||!['frameWidth','frameHeight','nativeFrames'].every(k=>Number.isSafeInteger(slot[k])&&slot[k]>0)||slot.tailWidths.some(n=>!Number.isSafeInteger(n)||n<0||n>=slot.frameWidth)||new Set(slot.tailWidths).size!==slot.tailWidths.length||!slot.tailWidths.includes(slot.trailingWidth||0)))fail('invalid-tail-width-family');
    if(slot.trailingWidth!==undefined&&(!Number.isSafeInteger(slot.trailingWidth)||slot.trailingWidth<1||!Number.isSafeInteger(slot.frameWidth)||slot.trailingWidth>=slot.frameWidth||slot.scaling!==undefined))fail('invalid-frame-tail');
    if(['frameWidth','frameHeight','nativeFrames','trailingWidth'].some(k=>slot[k]!==undefined)&&(!['frameWidth','frameHeight','nativeFrames'].every(k=>slot[k]!==undefined)||slot.frameHeight!==slot.height||BigInt(slot.frameWidth)*BigInt(slot.nativeFrames)+BigInt(slot.trailingWidth||0)!==BigInt(slot.width)))fail('invalid-frame-layout');
    local.add(slot.path);
    if(paths.has(slot.path)&&paths.get(slot.path)!==component.id)fail('overlapping-components:'+slot.path);
    paths.set(slot.path,component.id);
   }
  }
 }
 const edges=new Set();
 for(const edge of catalog.edges){
  if(!edge.id||edges.has(edge.id))fail('duplicate-or-invalid-edge');edges.add(edge.id);
  const component=catalog.components.find(c=>c.id===edge.component),a=component?.contracts[edge.from],b=component?.contracts[edge.to];
  if(!a||!b||edge.from===edge.to||!['preserve-layout','preserve-matching-layout','pad-right-zero'].includes(edge.operation)||!['source-reviewed','render-verified'].includes(edge.status))fail('unsupported-edge');
  if(!edge.evidence?.length||edge.evidence.some(id=>!evidence.has(id)))fail('edge-evidence-missing');
  const slots=Object.keys(a.slots);
  if(slots.length!==Object.keys(b.slots).length||slots.some(id=>!b.slots[id]))fail('layout-change-needs-explicit-converter');
  if(edge.operation==='preserve-layout'){if(slots.some(id=>!equivalentEdgeSlots(a.slots[id],b.slots[id])))fail('layout-change-needs-explicit-converter');}
  else if(edge.operation==='preserve-matching-layout'){if(slots.some(id=>!matchingLayouts(a.slots[id],b.slots[id]).length))fail('empty-matching-layout-domain');}
  else if(!slots.some(id=>paddingEdgeSlots(a.slots[id],b.slots[id]))||slots.some(id=>!equivalentEdgeSlots(a.slots[id],b.slots[id])&&!paddingEdgeSlots(a.slots[id],b.slots[id])))fail('invalid-padding-edge');
 }
 return true;
}
function create(inputCatalog){
 const catalog=JSON.parse(JSON.stringify(inputCatalog));validate(catalog);freeze(catalog);
 let digest;
 const catalogDigest=()=>digest??=E.hash(JSON.stringify(catalog));
 const byId=new Map(catalog.components.map(c=>[c.id,c]));
 function route(from,to,componentId){
  const component=byId.get(componentId);
  if(!component?.contracts[from]||!component.contracts[to])fail('unsupported-component-version:'+componentId);
  const queue=[{version:from,steps:[]}],seen=new Set([from]);
  for(let i=0;i<queue.length;i++){
   const current=queue[i];if(current.version===to)return current.steps;
   for(const edge of catalog.edges){
    if(edge.component!==componentId)continue;
    const reverse=edge.to===current.version;
    if(edge.from!==current.version&&!reverse)continue;
    const next=reverse?edge.from:edge.to;if(seen.has(next))continue;
    seen.add(next);queue.push({version:next,steps:[...current.steps,{edgeId:edge.id,from:current.version,to:next,reverse,status:edge.status,evidence:edge.evidence,...(edge.operation==='preserve-matching-layout'?{operation:edge.operation,admission:'actual layout must match both endpoints'}:{})}]});
   }
  }
  fail('no-version-route:'+componentId+':'+from+'->'+to);
 }
 function identify(assets){
  // A caller's scan dimensions are advisory here. convert() decodes bytes again.
  const rows=Array.isArray(assets)?assets:[...assets].map(([path,value])=>({path,...value}));
  const allKnown=new Set(),components=[];
  for(const component of catalog.components){
   const paths=new Set(Object.values(component.contracts).flatMap(c=>Object.values(c.slots).map(s=>s.path)));
   const present=rows.filter(a=>paths.has(a.path));for(const a of present)allKnown.add(a.path);
   const candidates=present.length?catalog.versions.filter(v=>{
    const slots=Object.values(component.contracts[v]?.slots||{});
    return present.every(a=>slots.some(s=>s.path===a.path&&dimensionsMatch(a.dimensions,s)));
   }):[];
   const pathCandidates=present.length?catalog.versions.filter(v=>{
    const paths=new Set(Object.values(component.contracts[v]?.slots||{}).map(s=>s.path));return present.every(a=>paths.has(a.path));
   }):[];
   components.push({component:component.id,status:!present.length?'unknown':candidates.length===1?'identified':candidates.length>1?'compatible-candidates':pathCandidates.length?'layout-unverified':'mixed-or-unsupported',candidates,paths:present.map(a=>a.path)});
  }
  const uncovered=rows.filter(a=>!allKnown.has(a.path)).map(a=>a.path);
  return {components,uncovered,scope:'catalogued components only',hostVersionInferred:false};
 }
 async function convert(tree,{to,from,components,inspect,codec,signal,onProgress}={}){
  cancelled(signal);
  if(!catalog.versions.includes(to))fail('unknown-target-version:'+to);
  if(!(tree instanceof E.Tree)||!tree.files.size)fail('empty-or-invalid-chain-input');
  if(typeof inspect!=='function')fail('image-decoder-required');
  const backupTree=cloneTree(tree),inputHash=await E.treeHash(backupTree),work=cloneTree(backupTree),rows=[];
  const known=new Set(catalog.components.flatMap(c=>Object.values(c.contracts).flatMap(x=>Object.values(x.slots).map(s=>s.path))));
  for(const [path,bytes]of backupTree.files){
   cancelled(signal);imagePath(path);
   const dimensions=known.has(path)?await inspect(new Uint8Array(bytes),path):null;
   rows.push({path,dimensions});
  }
  const identification=identify(rows),present=identification.components.filter(c=>c.paths.length);
  const layouts=new Map(rows.map(r=>[r.path,r.dimensions&&{width:r.dimensions.width,height:r.dimensions.height,format:r.dimensions.format,animated:r.dimensions.animated}]));
  const requested=components===undefined?present.map(c=>c.component):components;
  if(!Array.isArray(requested)||!requested.length||new Set(requested).size!==requested.length)fail('no-or-duplicate-selected-components');
  const plans=[];
  for(const id of requested){
   const component=byId.get(id),identified=identification.components.find(c=>c.component===id);
   if(!component||!identified?.paths.length)fail('component-input-missing:'+id);
   if(!identified.candidates.length)fail('component-version-unresolved:'+id+':'+identified.status);
   const specified=typeof from==='string'?from:from?.[id];
   if(specified&&!identified.candidates.includes(specified))fail('source-version-mismatch:'+id);
   const candidates=specified?[specified]:identified.candidates;
   // Equal signatures cannot establish an exact origin. Choose a shortest usable
   // route while retaining every identification candidate in the result.
   const alternatives=[];
   for(const version of candidates){try{alternatives.push({version,steps:route(version,to,id)});}catch(error){if(!error.message.startsWith('no-version-route:')&&!error.message.startsWith('unsupported-component-version:'))throw error;}}
   alternatives.sort((a,b)=>a.steps.length-b.steps.length);
   if(!alternatives.length)fail('no-version-route:'+id);
   if(!specified&&alternatives.length!==candidates.length)fail('ambiguous-source-route-unavailable:'+id);
   // Witness metadata can differ across releases with the same asset schema.
   // Identification ambiguity is determined by slots, never by proof metadata.
   const signatures=new Set(candidates.map(v=>JSON.stringify(Object.entries(component.contracts[v].slots).sort(([a],[b])=>a.localeCompare(b,'en')).map(([id,slot])=>[id,schema(slot)]))));
   if(!specified&&signatures.size>1)fail('ambiguous-source-requires-selection:'+id);
   plans.push({component:id,candidates:identified.candidates,source:alternatives[0].version,sourceExplicit:!!specified,steps:alternatives[0].steps});
  }
  const journal=[],covered=new Set();
  for(const plan of plans){
   const component=byId.get(plan.component);
   for(const step of plan.steps){
    cancelled(signal);
    const before=component.contracts[step.from].slots,after=component.contracts[step.to].slots;
    const moves=Object.keys(before).filter(id=>work.files.has(before[id].path)).map(id=>({slot:id,src:before[id].path,dst:after[id].path}));
    const moving=new Set(moves.map(m=>m.src));
    for(const m of moves)if(m.src!==m.dst&&work.files.has(m.dst)&&!moving.has(m.dst))fail('chain-target-collision:'+m.dst);
    const edge=catalog.edges.find(e=>e.id===step.edgeId),bytes=[],dimensions=[],transforms=[];
    for(const m of moves){
     const a=before[m.slot],b=after[m.slot],input=work.files.get(m.src);
     if(!dimensionsMatch(layouts.get(m.src),a))fail('source-layout-changed-during-route:'+m.src);
     if(edge.operation==='pad-right-zero'&&!equivalentEdgeSlots(a,b)){
      const converted=await convertPadding(input,a,b,{codec,inspect,signal});bytes.push(converted.bytes);dimensions.push(converted.dimensions);transforms.push({slot:m.slot,src:m.src,dst:m.dst,...converted.receipt});
     }else{
      if(!dimensionsMatch(layouts.get(m.src),b))fail('target-layout-needs-explicit-converter:'+m.dst);
      bytes.push(input);dimensions.push(layouts.get(m.src));
     }
    }
    for(const m of moves){work.files.delete(m.src);layouts.delete(m.src);}
    moves.forEach((m,i)=>{work.set(m.dst,bytes[i]);layouts.set(m.dst,dimensions[i]);});
    journal.push({...step,component:plan.component,moves,...(transforms.length?{transforms}:{})});
    await onProgress?.({component:plan.component,edge:step.edgeId,steps:journal.length});
    // Yield at each edge for cancellation without publishing a partial tree.
    await new Promise(resolve=>setTimeout(resolve,0));cancelled(signal);
   }
   for(const slot of Object.values(component.contracts[to].slots))if(work.files.has(slot.path))covered.add(slot.path);
  }
  cancelled(signal);
  const uncovered=[...work.files.keys()].filter(path=>!covered.has(path));
  return {tree:work,backup:{schemaVersion:1,tree:backupTree,hash:inputHash},report:{
   schemaVersion:1,status:uncovered.length?'partial':'converted-catalogued-scope',targetVersion:to,
   inputHash,outputHash:await E.treeHash(work),catalogHash:await catalogDigest(),
   identification,plans,journal,covered:[...covered],uncovered,
   // Source review, byte moves and pixel transforms do not prove the renderer.
   readyToApply:false,unverified:['target renderer and host contract','uncatalogued components','all game states','Android']
  }};
 }
 return Object.freeze({catalog,route,identify,convert,catalogDigest});
}
async function restoreBackup(backup,{expectedHash}={}){
 if(backup?.schemaVersion!==1||!(backup.tree instanceof E.Tree))fail('invalid-chain-backup');
 if(await E.treeHash(backup.tree)!==backup.hash||(expectedHash&&backup.hash!==expectedHash))fail('chain-backup-integrity-mismatch');
 return cloneTree(backup.tree);
}
// Each recipe consumes a set of slots and publishes all outputs atomically.
async function transform(tree,rule,{inspect,codec,signal}){
 const {inputs,outputs,width:baseWidth,height:baseHeight,scaling='fixed'}=rule;
 if(!['fixed','model-height'].includes(scaling))fail('invalid-scaling');
 let width,height;
 const tail=o=>['pad-right-zero','crop-transparent-right'].includes(o.op);
 const scaled=value=>{
  if(!valid(value))fail('invalid-geometry');
  const n=BigInt(value)*BigInt(height);
  if(n%BigInt(baseHeight))fail('fractional-tail');
  return Number(n/BigInt(baseHeight));
 };
 const valid=n=>Number.isSafeInteger(n)&&n>0;
 const budget=(w,h)=>{if(!valid(w)||!valid(h)||w*h>MAX_PADDING_PIXELS)fail('invalid-geometry');};
 budget(baseWidth,baseHeight);
 if(!inputs.length||!outputs.length||new Set(inputs).size!==inputs.length)fail('invalid-slots');
 const images=[];
 for(const path of inputs){
  cancelled(signal);
  const bytes=tree.files.get(imagePath(path));
  if(!bytes)fail('missing-input');
  let meta,primary=bytes;
  try{meta=await inspect(new Uint8Array(bytes));}
  catch(error){
   // Only byte-preserving operations can keep a non-PNG suffix intact.
   if(error.message!=='incomplete-or-trailing-png'||!outputs.every(o=>['copy','fan-out'].includes(o.op)))throw error;
   const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
   let end=8;
   while(end+12<=bytes.length){
    const type=view.getUint32(end+4);
    end+=12+view.getUint32(end);
    if(type===0x49454e44)break;
   }
   if(end>=bytes.length)throw error;
   primary=bytes.subarray(0,end);
   meta=await inspect(new Uint8Array(primary));
  }
  if(meta.animated!==false||meta.format!=='PNG')fail('static-layout-required');
  budget(meta.width,meta.height);
  if(scaling==='fixed'&&meta.height!==baseHeight)fail('fixed-native-height');
  if(images.length&&(width!==meta.width||height!==meta.height))fail('mixed-slot-dimensions');
  width=meta.width;height=meta.height;
  const exact=BigInt(width)*BigInt(baseHeight)===BigInt(baseWidth)*BigInt(height);
  if(!exact&&!outputs.every(o=>tail(o)&&width===scaled(o.targetWidth)))fail('static-layout-required');
  if(exact&&baseWidth%baseHeight===0&&width%(baseWidth/baseHeight))fail('invalid-frames');
  const img=codec.decode(new Uint8Array(primary));
  if(img.width!==width||img.height!==height||img.data.length!==width*height*4)fail('decode-layout');
  images.push(img);
 }
 const next=tree.clone(),changes=[];
 for(const path of inputs)next.files.delete(path);
 for(const output of outputs){
  const {op,path,slot=0,slots,order,frames}=output;
  const targetWidth=output.targetWidth===undefined?undefined:scaled(output.targetWidth);
  if(tail(output)&&(op==='pad-right-zero'?output.targetWidth<=baseWidth:output.targetWidth>=baseWidth))
   fail('wrong-tail-direction');
  cancelled(signal);
  if(next.exists(imagePath(path)))fail('target-collision:'+path);
  let img=images[slot],bytes;
  if(!img)fail('invalid-slot');
  if(op==='copy'||op==='fan-out'||(tail(output)&&width===targetWidth))bytes=new Uint8Array(tree.files.get(inputs[slot]));
  else if(op==='merge'||op==='mask'){
   const parts=(slots||(op==='mask'?[slot]:[0,1])).map(i=>images[i]);
   if(!parts.length||parts.some(p=>!p)||(op==='merge'&&parts.length!==2))fail('invalid-slots');
   img=parts.reduce(E.pixelMerge);
   if(op==='mask'){
    img=E.pixelMask(img);
    if(targetWidth!==undefined){
     budget(targetWidth,height);
     if(targetWidth<width)fail('invalid-mask-width');
     const data=new Uint8Array(targetWidth*height*4);
     for(let y=0;y<height;y++)data.set(img.data.subarray(y*width*4,(y+1)*width*4),y*targetWidth*4);
     img={width:targetWidth,height,data};
    }
   }
  }
  else if(['frame-remap','pad-right-zero','crop-transparent-right'].includes(op)){
   const remap=op==='frame-remap';
   if(remap&&(!valid(frames)||width%frames||!Array.isArray(order)||!order.length||
     order.some(i=>!Number.isInteger(i)||i<0||i>=frames)))fail('invalid-frames');
   const stride=remap?width/frames:1,w=remap?stride*order.length:targetWidth;
   budget(w,height);
   if(!remap&&((op==='pad-right-zero'?w<=width:w>=width)))fail('wrong-tail-direction');
   const data=new Uint8Array(w*height*4);
   for(let y=0;y<height;y++){
    const row=img.data.subarray(y*width*4,(y+1)*width*4);
    if(remap)order.forEach((i,j)=>data.set(row.subarray(i*stride*4,(i+1)*stride*4),(y*w+j*stride)*4));
    else{
     for(let x=w;x<width;x++)if(row[x*4+3])fail('visible-tail');
     data.set(row.subarray(0,w*4),y*w*4);
    }
   }
   img={width:w,height,data};
  }else fail('invalid-operation');
  if(!bytes){
   bytes=new Uint8Array(codec.encode({...img,data:new Uint8Array(img.data)}));
   const check=codec.decode(new Uint8Array(bytes));
   if(check.width!==img.width||check.height!==img.height||check.data.length!==img.data.length||
      check.data.some((v,i)=>v!==img.data[i]))fail('pixel-roundtrip');
  }
  next.set(path,bytes);
  changes.push({path,op,slot,hash:await E.hash(bytes),lossyInverse:!['copy','fan-out'].includes(op)&&!(tail(output)&&width===targetWidth)});
 }
 cancelled(signal);
 return {tree:next,changes};
}
return {validate,create,restoreBackup,matchingLayouts,transform};
});
