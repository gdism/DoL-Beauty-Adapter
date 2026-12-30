/* Versioned admission for a byte-preserving slot map. Input artwork is never an allowlist. */
(function(root,factory){const node=typeof module==='object'&&module.exports,api=factory(node?require('./engine.js'):root.DBMEngine,node?require('./version-chain.js'):root.DBMVersionChain,node?require('./version-contracts.js'):root.DBMVersionContracts);if(node)module.exports=api;else root.DBMApplicationPolicy=api;})(globalThis,(E,V,C)=>{
'use strict';
const sha=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value),normalize=text=>text.replace(/\r\n?/g,'\n').trim();
const abort=signal=>{if(signal?.aborted)throw new DOMException('取消','AbortError');};
function data(object,key){let current=object;while(current){const descriptor=Object.getOwnPropertyDescriptor(current,key);if(descriptor){if(!Object.hasOwn(descriptor,'value'))throw Error('protocol-accessor-not-supported:'+key);return descriptor.value;}current=Object.getPrototypeOf(current);}return undefined;}
function plain(value,depth=0){
 if(depth>12)throw Error('protocol-data-depth');if(value===undefined)return {$undefined:true};if(value===null||['string','boolean'].includes(typeof value))return value;
 if(typeof value==='number'){if(!Number.isFinite(value))return {$number:String(value)};return Object.is(value,-0)?{$number:'-0'}:value;}
 if(typeof value==='function')return {$function:normalize(Function.prototype.toString.call(value))};
 if(typeof value!=='object'||![Object.prototype,null,Array.prototype].includes(Object.getPrototypeOf(value)))throw Error('protocol-data-type');
 if(Array.isArray(value))return Array.from({length:value.length},(_,i)=>plain(data(value,String(i)),depth+1));
 return Object.fromEntries(Object.keys(value).sort().map(k=>[k,plain(data(value,k),depth+1)]));
}
async function observe(environment=globalThis){
 const renderer=data(environment,'Renderer');if(!renderer)throw Error('renderer-protocol-unavailable');const canvasModels=data(renderer,'CanvasModels'),imageLoader=data(renderer,'ImageLoader');if(!canvasModels||!imageLoader)throw Error('renderer-protocol-unavailable');
 const fields=['width','height','frames','scale','src','masksrc','show','dx','dy','z','animation','framesfn','filters'];
 const describe=object=>{const keys=new Set(fields.filter(k=>data(object,k)!==undefined));for(const [key,d]of Object.entries(Object.getOwnPropertyDescriptors(object)))if(Object.hasOwn(d,'value')&&typeof d.value==='function')keys.add(key);return Object.fromEntries([...keys].sort().map(k=>[k,plain(data(object,k))]));};
 const models=Object.fromEntries(Object.keys(canvasModels).sort().map(name=>{const model=data(canvasModels,name),layers=data(model,'layers');if(!layers)throw Error('model-layers-unavailable');return [name,{model:describe(model),layers:Object.fromEntries(Object.keys(layers).sort().map(key=>[key,describe(data(layers,key))]))}];}));
 const functions=Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(renderer)).filter(([,d])=>Object.hasOwn(d,'value')&&typeof d.value==='function').sort(([a],[b])=>a.localeCompare(b,'en')).map(([k,d])=>[k,plain(d.value)]));
 const ctor=data(environment,'CanvasModel')||(typeof CanvasModel==='function'?CanvasModel:null);if(typeof ctor!=='function')throw Error('canvasmodel-protocol-unavailable');
 const prototype=Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(ctor.prototype)).sort(([a],[b])=>a.localeCompare(b,'en')).map(([k,d])=>[k,Object.hasOwn(d,'value')?plain(d.value):{get:plain(d.get),set:plain(d.set)}]));
 const caches=Object.fromEntries(['ImageCaches','ImageErrors','CanvasModelCaches'].map(key=>{const value=data(renderer,key);return [key,{kind:typeof value,prototype:value&&Object.getPrototypeOf(value)===Object.prototype?'plain':value&&Object.getPrototypeOf(value)===null?'null':'other'}];}));
 const snapshot={models,functions,canvasModel:plain(ctor),prototype,caches,loader:plain(data(imageLoader,'loadImage')),defaultLoader:plain(data(data(renderer,'DefaultImageLoader'),'loadImage'))};
 return {hash:await E.hash(JSON.stringify(snapshot)),models:Object.keys(models).length,layers:Object.values(models).reduce((n,m)=>n+Object.keys(m.layers).length,0)};
}
async function validate(policy,catalog,{implementationHashes}={}){
 V.validate(catalog);if(policy?.schemaVersion!==1||typeof policy.id!=='string'||!policy.id||policy.template!=='byte-preserving-slot-map'||policy.templateVersion!==1||policy.catalogId!==catalog.id||policy.catalogHash!==await E.hash(JSON.stringify(catalog))||!Array.isArray(policy.targets)||!policy.targets.length||!Array.isArray(policy.components)||!policy.components.length||!Array.isArray(policy.sources)||!policy.sources.length)throw Error('application-policy-schema');
 const ids=new Set();for(const component of policy.components){if(ids.has(component.id)||!catalog.components.some(c=>c.id===component.id))throw Error('application-policy-component');ids.add(component.id);if(!Array.isArray(component.versions)||!component.versions.length||component.versions.some(v=>!catalog.versions.includes(v)))throw Error('application-policy-source-version');}
 if(!policy.implementation||!implementationHashes||!Object.keys(policy.implementation).length||Object.entries(policy.implementation).some(([file,hash])=>!sha(hash)||implementationHashes[file]!==hash))throw Error('application-policy-implementation-drift');
 if(policy.partialSelection!==undefined&&(policy.policyRevision!==2||policy.partialSelection?.template!=='independent-static-slots-v1'||policy.partialSelection.requiresExplicitSelection!==true||Object.keys(policy.partialSelection).sort().join(',')!=='requiresExplicitSelection,template'))throw Error('application-policy-partial-template');
 const schemas=new Set();for(const source of policy.sources){if(schemas.has(source.schema)||!catalog.versions.includes(source.schema)||!sha(source.archiveSHA256)||!sha(source.htmlSHA256)||!sha(source.userScriptSHA256)||!source.witnesses?.length||source.witnesses.some(w=>w.template!=='literal-boolean-selector-v1'||!sha(w.functionHash)||w.condition!=='options.mannequin'||typeof w.truthy!=='boolean')||!source.references?.length)throw Error('application-policy-source-proof');schemas.add(source.schema);}
 if(policy.components.some(c=>c.versions.some(v=>!schemas.has(v))))throw Error('application-policy-source-proof-missing');
 for(const target of policy.targets){if(!catalog.versions.includes(target.version)||!sha(target.profileHash)||!sha(target.protocolHash)||!sha(target.archiveSHA256)||!sha(target.htmlSHA256)||!target.consumerCatalog?.components?.length)throw Error('application-policy-target');}
 for(const component of catalog.components.filter(c=>ids.has(c.id)))for(const edge of catalog.edges.filter(e=>e.component===component.id)){if(edge.operation!=='preserve-layout')throw Error('application-policy-non-preserving-edge');const a=component.contracts[edge.from].slots,b=component.contracts[edge.to].slots;for(const key of Object.keys(a)){if(a[key].width!==b[key]?.width||a[key].height!==b[key]?.height)throw Error('application-policy-layout-change');}}
 return {policyId:policy.id,evidenceHash:await E.hash(JSON.stringify(policy))};
}
function create({policies=[],catalogs=[],inspect,environment=globalThis,implementationHashes={}}={}){
 const copied=structuredClone(policies),implementations=structuredClone(implementationHashes),known=new Map(catalogs.map(c=>[c.id,structuredClone(c)]));let checked;
 const ready=()=>checked||(checked=Promise.all(copied.map(async policy=>{const catalog=known.get(policy.catalogId);return {policy,catalog,proof:await validate(policy,catalog,{implementationHashes:implementations}),chain:V.create(catalog)};})));
 async function authorize({result,tree,source,context,partial=false}){
  try{
   for(const entry of await ready()){
    const {policy,catalog,proof,chain}=entry;if(result.catalogId!==catalog.id||result.catalogHash!==policy.catalogHash||result.targetVersion!==context.targetVersion)continue;
    if(partial===true&&!policy.partialSelection)continue;
    const target=policy.targets.find(t=>t.version===context.targetVersion&&t.profileHash===context.targetProfileHash&&t.protocolHash===context.protocolHash);if(!target)continue;
    const live=await C.verify({catalog:target.consumerCatalog,version:target.version,environment});if(!live.ok)throw Error('application-consumer-changed:'+live.issues.join(','));
    if(!Array.isArray(result.report.plans)||!result.report.plans.length||source.treeHash!==result.backupHash)throw Error('application-source-binding');
    const expected=new Map(),sourcePaths=new Set(),components=new Set();
    for(const plan of result.report.plans){
     if(components.has(plan.component))throw Error('application-duplicate-component');components.add(plan.component);
     const scope=policy.components.find(c=>c.id===plan.component);if(!scope?.versions.includes(plan.source))throw Error('application-source-outside-policy');
     const component=catalog.components.find(c=>c.id===plan.component),before=component.contracts[plan.source].slots,after=component.contracts[target.version].slots;
     const route=chain.route(plan.source,target.version,component.id);if(route.some(step=>catalog.edges.find(e=>e.id===step.edgeId)?.operation!=='preserve-layout'))throw Error('application-route-not-preserving');
     for(const asset of source.manifest){const slotId=Object.keys(before).find(k=>before[k].path===asset.path);if(slotId===undefined)continue;const slot=after[slotId];if(expected.has(slot.path))throw Error('application-output-alias');sourcePaths.add(asset.path);expected.set(slot.path,{...slot,sourceHash:asset.hash});}
    }
    if(expected.size!==tree.files.size||!expected.size)throw Error('application-policy-incomplete');
    if(partial===true){const omitted=source.manifest.filter(a=>!sourcePaths.has(a.path)).map(a=>a.path),uncovered=result.report.uncovered;if(!omitted.length||!Array.isArray(uncovered)||new Set(uncovered).size!==uncovered.length||omitted.length!==uncovered.length||omitted.some(p=>!uncovered.includes(p)))throw Error('application-policy-partial-accounting');}
    else if(sourcePaths.size!==source.manifest.length)throw Error('application-policy-incomplete');
    for(const [path,bytes]of tree.files){const slot=expected.get(path);if(!slot||await E.hash(bytes)!==slot.sourceHash)throw Error('application-bytes-not-preserved');const actual=await inspect(bytes);if(actual.format!=='PNG'||actual.animated||actual.width!==slot.width||actual.height!==slot.height)throw Error('application-input-layout');}
    return {status:'allowed',...proof,partial:partial===true,scope:partial===true?'explicit partial byte-preserving independent slots; full source and backup retained; omitted paths are not applied':'byte-preserving selected slots; known source schemas and frozen target protocol; whole-beauty acceptance remains separate'};
   }
   return {status:'blocked',reason:'所选素材或当前宿主不在已验证的字节保留准入范围。'};
  }catch(error){return {status:'blocked',reason:String(error.message||error)};}
 }
 async function verifyDelivery(assets,{signal,load,reference}={}){
  if(typeof load!=='function'||typeof reference!=='function')throw Error('delivery-verifiers-required');const controls=[];
  for(const asset of assets){abort(signal);const expected=await reference(asset),actual=await load(asset);abort(signal);if(expected.width!==actual.width||expected.height!==actual.height||expected.rgbaHash!==actual.rgbaHash)throw Error('应用后的实际图片与原图不一致：'+asset.path);controls.push({path:asset.path,width:actual.width,height:actual.height,rgbaHash:actual.rgbaHash});}
  return controls;
 }
 async function review(input){
  // The historical verifier contributes evidence, never a blanket usage ban.
  const covered=new Set(input.result.report.covered||[]),projected=input.tree.clone();
  for(const path of projected.files.keys())if(!covered.has(path))projected.files.delete(path);
  const evidence=projected.files.size?await authorize({...input,tree:projected,partial:projected.files.size!==input.tree.files.size}):{status:'blocked',reason:'No recorded evidence for these images'};
  const items=[];
  if(evidence.status==='allowed')for(const [path,bytes]of projected.files)items.push({path,compatibility:'compatible',evidence:'runtime-verified',proof:{id:evidence.policyId,evidenceHash:evidence.evidenceHash,assetHash:await E.hash(bytes),targetVersion:input.context.targetVersion}});
  return {status:'allowed',policyId:'warn-and-deliver-v1',evidenceHash:await E.hash(JSON.stringify(evidence)),items,...(evidence.status==='allowed'?{}:{reason:evidence.reason}),scope:'Evidence assessment only; unknown originals allowed with warnings'};
 }
 return {authorize,review,verifyDelivery};
}
return {observe,validate,create};
});
