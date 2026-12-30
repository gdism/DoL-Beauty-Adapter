/* Evidence coverage and delivery permission are independent. Unknown inputs retain bytes. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./engine.js'):root.DBMEngine);if(typeof module==='object'&&module.exports)module.exports=api;else root.DBMDeliveryPlan=api;})(globalThis,E=>{
'use strict';
const abort=signal=>{if(signal?.aborted)throw new DOMException('取消','AbortError');};
const imagePath=path=>/\.(png|gif|jpe?g|webp|bmp|ico|avif|svg)$/i.test(path);
const hash=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
async function prepare(chain,tree,options){
 const {signal}=options;abort(signal);if(!chain.catalog.versions.includes(options.to))throw Error('unknown-target-version:'+options.to);
 const original=tree.clone(),work=tree.clone(),inputHash=await E.treeHash(original),plans=[],journal=[],covered=new Set(),warnings=[],items=new Map();
 for(const [path,bytes]of original.files)items.set(path,{sourcePath:path,path,hash:await E.hash(bytes),processing:'unconverted',evidence:'candidate',compatibility:'unverified'});
 const requested=options.components===undefined?chain.catalog.components:options.components.map(id=>{const c=chain.catalog.components.find(c=>c.id===id);if(!c)throw Error('component-not-found:'+id);return c;});
 for(const component of requested){
  abort(signal);const known=new Set(Object.values(component.contracts).flatMap(c=>Object.values(c.slots).map(s=>s.path))),paths=[...original.files.keys()].filter(p=>known.has(p));if(!paths.length)continue;
  try{
   const converted=await chain.convert(new E.Tree(paths.map(p=>[p,original.files.get(p)])),{...options,components:[component.id]});
   // Retain this whole component unchanged when its destination conflicts. Never guess ownership.
   const sourceSet=new Set(paths);for(const [path,bytes]of converted.tree.files)if(work.files.has(path)&&!sourceSet.has(path))throw Error('delivery-target-collision:'+path);
   let moves=new Map(paths.map(p=>[p,p]));for(const step of converted.report.journal)moves=new Map([...moves].map(([origin,path])=>[origin,step.moves.find(m=>m.src===path)?.dst||path]));
   for(const path of paths){work.files.delete(path);items.delete(path);}for(const [path,bytes]of converted.tree.files)work.set(path,bytes);
   for(const [sourcePath,path]of moves){const bytes=work.files.get(path),same=await E.hash(original.files.get(sourcePath))===await E.hash(bytes);items.set(path,{sourcePath,path,hash:await E.hash(bytes),processing:same?(sourcePath===path?'preserved':'mapped'):'converted',evidence:'candidate',compatibility:'unverified'});covered.add(path);}
   plans.push(...converted.report.plans);journal.push(...converted.report.journal);
  }catch(error){abort(signal);warnings.push({code:'conversion-unavailable-original-retained',component:component.id,paths,reason:String(error.message||error)});}
 }
 abort(signal);const uncovered=[...work.files.keys()].filter(p=>!covered.has(p)),outputHash=await E.treeHash(work);
 return {tree:work,backup:{schemaVersion:1,tree:original,hash:inputHash},report:{schemaVersion:1,deliveryVersion:1,status:uncovered.length?'partial':'converted-catalogued-scope',targetVersion:options.to,inputHash,outputHash,catalogHash:await (chain.catalogDigest?.()??E.hash(JSON.stringify(chain.catalog))),plans,journal,covered:[...covered],uncovered,items:[...items.values()].sort((a,b)=>a.path.localeCompare(b.path,'en')),warnings,readyToApply:false,unverified:['uncatalogued or unconverted assets','target appearance beyond recorded evidence','all game states','Android']}};
}
// Only a current host assessment can supply incompatibility evidence; stored labels are ignored.
function decision(asset,assessment,targetVersion){
 if(!assessment)return {compatibility:'unverified',evidence:'candidate',warnings:[{code:'compatibility-unverified',path:asset.path}]};
 const proof=assessment.proof;
 if(assessment.compatibility==='incompatible'){
  if(proof&&typeof proof.id==='string'&&proof.id&&hash(proof.evidenceHash)&&proof.assetHash===asset.hash&&proof.targetVersion===targetVersion&&typeof proof.reason==='string'&&proof.reason&&typeof proof.sourceVersion==='string'&&proof.sourceVersion)return {compatibility:'incompatible',evidence:assessment.evidence||'candidate',proof,warnings:[]};
  return {compatibility:'unverified',evidence:'candidate',warnings:[{code:'incompatibility-evidence-unbound',path:asset.path}]};
 }
 if(assessment.compatibility==='compatible'&&proof&&hash(proof.evidenceHash)&&proof.assetHash===asset.hash&&proof.targetVersion===targetVersion&&['static-proven','runtime-verified','beauty-accepted'].includes(assessment.evidence))return {compatibility:'compatible',evidence:assessment.evidence,proof,warnings:[]};
 return {compatibility:'unverified',evidence:'candidate',warnings:[{code:'compatibility-unverified',path:asset.path,...(assessment.reason?{reason:assessment.reason}:{})}]};
}
async function applyRecipes(V,result,items,rules,options){
 // Reserve original destinations even if another recipe would resize them in place.
 const reserved=new Set();
 for(const r of rules)if(r.inputs.every(p=>items.has(p))){
  for(const o of r.outputs)if(!r.inputs.includes(o.path)&&items.has(o.path))reserved.add(o.path);
 }
 for(const rule of rules){
  abort(options.signal);
  if(rule.inputs.some(p=>reserved.has(p)))continue;
  if(!rule.inputs.every(p=>items.has(p)&&items.get(p).processing==='unconverted'))continue;
  if(rule.outputs.some(o=>(items.has(o.path)||result.backup?.tree?.files.has(o.path))&&!rule.inputs.includes(o.path))){
   result.report.warnings.push({component:rule.id,code:'destination-already-supplied',paths:rule.inputs});
   continue;
  }
  try{
   const sources=rule.inputs.map(p=>items.get(p));
   const sourcePaths=sources.flatMap(i=>i.sourcePaths||[i.sourcePath]);
   const {tree,changes}=await V.transform(result.tree,rule,options);
   result.tree=tree;
   result.report.warnings=result.report.warnings.filter(w=>w.code!=='conversion-unavailable-original-retained'||
    !w.paths?.every(p=>rule.inputs.includes(p)));
   for(const p of rule.inputs)items.delete(p);
   for(const {path,op,hash,slot} of changes){
    const processing=['copy','fan-out'].includes(op)?(path===rule.inputs[slot]?'preserved':'mapped'):'converted';
    items.set(path,{path,sourcePath:sources[slot].sourcePath,sourcePaths,hash,processing,evidence:'candidate',compatibility:'unverified',catalogId:rule.id});
   }
   result.report.journal.push({component:rule.id,sourcePaths,changes,lossyInverse:changes.some(c=>c.lossyInverse)});
  }catch(error){
   abort(options.signal);
   result.report.warnings.push({component:rule.id,code:'conversion-unavailable-original-retained',reason:error.message,paths:rule.inputs});
  }
 }
}
return {prepare,decision,imagePath,applyRecipes};
});
