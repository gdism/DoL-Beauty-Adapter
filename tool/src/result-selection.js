/* Revalidate delivery; missing compatibility evidence is a warning. */
(function(root,factory){const node=typeof module==='object'&&module.exports,api=factory(node?require('./engine.js'):root.DBMEngine,node?require('./delivery-plan.js'):root.DBMDeliveryPlan);if(node)module.exports=api;else root.DBMResultSelection=api;})(globalThis,(E,D)=>{
'use strict';
const abort=signal=>{if(signal?.aborted)throw new DOMException('取消','AbortError');};
const fail=(code,details)=>{const e=Error(code);e.code=code;e.details=details;throw e;};
const sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
function create({workspace,getContext,authorize,inspectAsset,apply,restore,exporter}={}){
 if(!workspace||typeof getContext!=='function')throw Error('workspace-and-target-context-required');let busy=false;
 async function exclusive(fn){if(busy)fail('workspace-operation-busy');busy=true;try{return await fn();}finally{busy=false;}}
 async function context(){const c=await getContext();if(!c||typeof c.targetVersion!=='string'||!sha(c.targetProfileHash)||!sha(c.fingerprint))fail('target-context-unverified');return {...c};}
 async function plan(ids,{signal,intent='apply',conflictPolicy='reject',priority}={}){
  abort(signal);if(!Array.isArray(ids)||!ids.length||ids.some(id=>typeof id!=='string'||!id)||new Set(ids).size!==ids.length)fail('unique-result-selection-required');
  if(!['reject','prefer-priority'].includes(conflictPolicy))fail('workspace-conflict-policy-invalid');
  if(conflictPolicy==='reject'&&priority!==undefined)fail('workspace-priority-requires-policy');
  if(conflictPolicy==='prefer-priority'&&(!Array.isArray(priority)||priority.length!==ids.length||new Set(priority).size!==ids.length||priority.some(id=>!ids.includes(id))))fail('workspace-priority-selection-mismatch');
  const composition={conflictPolicy,...(conflictPolicy==='prefer-priority'?{priority:[...priority]}:{})},order=composition.priority||[...ids].sort(),claims=new Map();
  const initial=await context(),listing=await workspace.list(),selected=[],sources=new Set(),files=new Map(),owners=new Map(),dirs=new Set(),items=[],warnings=[];
  for(const id of order){
   abort(signal);const {result,tree}=await workspace.readResult(id,{upstreamFingerprint:initial.fingerprint});
   if(result.stale)fail('workspace-result-stale',{id,reasons:result.staleReasons});if(result.targetVersion!==initial.targetVersion)fail('workspace-target-mismatch',{id});
   if(sources.has(result.sourceId))fail('multiple-results-for-one-source',{sourceId:result.sourceId});sources.add(result.sourceId);
   const original=await workspace.readSource(result.sourceId,{revisionId:result.sourceRevision});if(original.revision.treeHash!==result.backupHash)fail('workspace-backup-mismatch',{id});
   const covered=result.report.covered,uncovered=result.report.uncovered||[];
   if(!Array.isArray(covered)||!Array.isArray(uncovered)||new Set(covered).size!==covered.length||new Set(uncovered).size!==uncovered.length||covered.some(p=>typeof p!=='string'||!tree.files.has(p)||uncovered.includes(p))||uncovered.some(p=>typeof p!=='string'||!tree.files.has(p))||tree.files.size!==covered.length+uncovered.length||!['partial','converted-catalogued-scope'].includes(result.report.status))fail('workspace-result-incomplete',{id});
   let assessment=null;try{assessment=typeof authorize==='function'?await authorize({result:structuredClone(result),tree:tree.clone(),source:structuredClone(original.revision),context:{...initial},partial:uncovered.length>0}):null;}catch(error){abort(signal);assessment={reason:String(error.message||error)};}
   if(assessment?.status!=='allowed')warnings.push({sourceId:result.sourceId,code:'evidence-unavailable',reason:assessment?.reason||'兼容性待验证；允许使用。'});
   if(original.revision.metadata.priorDeliveryReport)warnings.push({sourceId:result.sourceId,code:'prior-report-retained',reason:'导入报告作为历史记录保留，不作为兼容性结论。'});
   for(const issue of original.revision.metadata.issues||[])warnings.push({sourceId:result.sourceId,code:'source-observation',issue});
   if(original.revision.metadata.nonImageDependencies?.length)warnings.push({sourceId:result.sourceId,code:'code-dependencies-unmigrated',dependencies:original.revision.metadata.nonImageDependencies,reason:'来源代码依赖未迁移或执行；本结果交付图片。'});
   // Shop icons are normalized by the game's clothing widget, unlike character layers.
   const delivery=new Map(tree.files);
   if(original.revision.metadata.clothingOnly){
    for(const [path,raw] of tree.files){
     const match=/^img\/misc\/icon\/clothes\/([^/]+\.png)$/i.exec(path);
     if(!match)continue;
     const normalized=typeof globalThis.normaliseFileName==='function'?globalThis.normaliseFileName(match[1]):
      match[1].normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/([A-Z])/g,'-$1').replace(/[\s_-]+/g,'-').toLowerCase();
     const alias='img/misc/icon/clothes/'+normalized;
     if(alias===path||!normalized||/[\\/]/.test(normalized))continue;
     if(delivery.has(alias)){
      if(await E.hash(delivery.get(alias))!==await E.hash(raw))warnings.push({code:'clothing-icon-conflict',path,alias});
      continue;
     }
     delivery.set(alias,raw);
    }
   }
   for(const [path,raw]of delivery){
    abort(signal);E.path(path);if(!path.startsWith('img/'))fail('workspace-non-img-path',{path});const bytes=new Uint8Array(raw),hash=await E.hash(bytes),decision=D.decision({path,hash},assessment?.items?.find(i=>i.path===path),initial.targetVersion),recorded=result.report.items?.find(i=>i.path===path);
    const row={sourceId:result.sourceId,resultId:id,path,hash,processing:recorded?.processing||(uncovered.includes(path)?'unconverted':'mapped'),...decision,delivery:'pending'};warnings.push(...decision.warnings.map(w=>({...w,sourceId:result.sourceId})));delete row.warnings;
    if(conflictPolicy==='prefer-priority'){
     const claim=claims.get(path);
     if(claim&&claim.hash!==hash){row.delivery='overridden';row.overriddenBy=claim.resultId;warnings.push({sourceId:result.sourceId,path,code:'composition-priority-override',resultId:id,selectedResultId:claim.resultId});items.push(row);continue;}
     if(!claim)claims.set(path,{resultId:id,hash});
    }
    if(row.compatibility==='incompatible'){row.delivery='blocked-incompatible';items.push(row);continue;}
    if(intent==='apply'&&!D.imagePath(path)){row.delivery='retained-for-export';items.push(row);continue;}
    if(intent==='apply'&&typeof inspectAsset==='function')try{await inspectAsset({path,bytes,hash},{signal});}catch(error){abort(signal);row.delivery='failed';row.reason=String(error.message||error);warnings.push({sourceId:result.sourceId,path,code:'image-delivery-failed',reason:row.reason});items.push(row);continue;}
    if(files.has(path)&&files.get(path).hash!==hash)fail('workspace-output-conflict',{path,results:[owners.get(path),id]});
    if(!files.has(path)){files.set(path,{path,bytes,hash});owners.set(path,id);}row.delivery='selected';items.push(row);
   }
   for(const dir of tree.dirs)if(dir)dirs.add(dir);
   selected.push({id,sourceId:result.sourceId,sourceRevision:result.sourceRevision,backupHash:result.backupHash,outputHash:result.outputHash,catalogHash:result.catalogHash,proof:{policyId:'warn-and-deliver-v1',evidenceHash:await E.hash(JSON.stringify(assessment??null))}});
  }
  abort(signal);if((await workspace.list()).revision!==listing.revision)fail('workspace-changed-during-review');if(JSON.stringify(await context())!==JSON.stringify(initial))fail('workspace-host-changed-during-review');
  const assets=[...files.values()].sort((a,b)=>a.path.localeCompare(b.path,'en')),outputHash=await E.hash(JSON.stringify(assets.map(a=>[a.path,a.hash]).sort())),signature=await E.hash(JSON.stringify({context:initial,revision:listing.revision,selected,outputHash,items,warnings,intent,composition}));
  return {context:initial,selected,assets,dirs:[...dirs].sort(),outputHash,signature,items,warnings,intent,composition};
 }
 const receipt=p=>({status:p.assets.length?'allowed':'blocked',...(p.assets.length?{}:{code:'workspace-no-deliverable-assets'}),resultIds:p.selected.map(r=>r.id),composition:structuredClone(p.composition),assets:p.assets.length,outputHash:p.outputHash,context:p.context,selection:p.selected,items:p.items,warnings:p.warnings,compatibility:p.items.some(i=>i.compatibility==='unverified')?'unverified':p.items.some(i=>i.compatibility==='incompatible')?'incompatible':'compatible',partial:p.items.some(i=>i.delivery!=='selected'),unprocessed:p.items.filter(i=>i.delivery!=='selected'),intent:p.intent});
 async function inspect(ids,options){try{return receipt(await plan(ids,options));}catch(e){if(e.name==='AbortError')throw e;return {status:'blocked',code:e.code||e.message,details:e.details||null};}}
 async function listing(options={}){const list=await workspace.list();for(const r of list.results){r.admission=await inspect([r.id],options);r.exportAdmission=await inspect([r.id],{...options,intent:'export'});}return list;}
 function guarded(p,ids,options){return async()=>{abort(options.signal);const current=await plan(ids,options);if(current.signature!==p.signature)fail('workspace-selection-changed');};}
 async function applySelected(ids,options={}){return exclusive(async()=>{const operation={...options,intent:'apply'},p=await plan(ids,operation),review=receipt(p);if(!p.assets.length)fail('workspace-no-deliverable-assets',{items:p.items});if(typeof apply!=='function')fail('workspace-apply-backend-unavailable');const metadata={kind:'workspace-results',usagePolicy:'warn-and-deliver-v1',selection:p.selected,composition:structuredClone(p.composition),scope:'selected images; unverified originals allowed with recorded warnings',targetVersion:p.context.targetVersion,targetProfileHash:p.context.targetProfileHash,items:p.items,warnings:p.warnings,compatibility:review.compatibility};const result=await apply(p.assets.map(a=>({path:a.path,bytes:new Uint8Array(a.bytes)})),metadata,{...options,expectedFingerprint:p.context.fingerprint,guard:guarded(p,ids,operation)});return {...review,status:result.status,persisted:result.persisted};});}
 async function exportSelected(ids,{format='zipmod',...options}={}){return exclusive(async()=>{if(!['img','zipmod'].includes(format))fail('workspace-export-format-invalid');const operation={...options,intent:'export'},p=await plan(ids,operation);if(!p.assets.length)fail('workspace-no-deliverable-assets',{items:p.items});if(typeof exporter!=='function')fail('workspace-export-backend-unavailable');return {...receipt(p),...await exporter({...p,format,report:receipt(p)},{...options,guard:guarded(p,ids,operation)})};});}
 async function restorePrevious(options={}){return exclusive(async()=>{abort(options.signal);if(typeof restore!=='function')fail('workspace-restore-backend-unavailable');return restore(options);});}
 return {plan,inspect,listing,applySelected,exportSelected,restorePrevious};
}
return {create};
});
