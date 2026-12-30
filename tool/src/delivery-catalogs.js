/* Compose supplemental version chains without guessing a build or dropping unknown originals. */
(function(root,factory){const node=typeof module==='object'&&module.exports,api=factory(node?require('./engine.js'):root.DBMEngine,node?require('./version-chain.js'):root.DBMVersionChain,node?require('./delivery-plan.js'):root.DBMDeliveryPlan);if(node)module.exports=api;else root.DBMDeliveryCatalogs=api;})(globalThis,(E,V,D)=>{
'use strict';
const abort=signal=>{if(signal?.aborted)throw new DOMException('取消','AbortError');};
function expand(registry){
 const {layouts}=registry;
 registry.entries=registry.entries.map(({id,versions,source,rows,changes})=>{
  const evidence=[{id:'ledger',sourceSha256:source,source:id,scope:'development ledger'}];
  const edges=changes.map(edge=>({...edge,evidence:['ledger']}));
  const components=rows.map(([component,links,groups],index)=>{
   const contracts={};
   for(const [path,mask,spec] of groups){
    versions.forEach((v,i)=>{
     if(mask&(1<<i))contracts[v]={slots:{asset:{path,...layouts[spec]}}};
    });
   }
   versions.forEach((from,i)=>{
    if(links&(1<<i))edges.push({id:'keep-'+index+'-'+i,component,from,to:versions[i+1],
     operation:'preserve-layout',status:'source-reviewed',evidence:['ledger']});
   });
   return {id:component,contracts};
  });
  return {catalog:{schemaVersion:1,id,versions,evidence,components,edges},projectedCatalogHash:source};
 });
}
// Each bit identifies one exact target build with a confirmed destination.
function migrations(table,targets,items){
 if(!table||!targets.length)return [];
 let mask=0;
 for(const target of targets){
  const i=table.builds.indexOf(target);
  if(i<0)return [];
  mask|=1<<i;
 }
 const rules=[];
 for(const [path,dest,width,to,bits] of table.rows){
  if((bits&mask)!==mask||!items.has(path))continue;
  const output={path:dest,op:'copy'};
  if(width!==to){
   if(width===256||to===256)Object.assign(output,{op:'frame-remap',frames:width/256,order:to===256?[0]:[0,0]});
   else Object.assign(output,{op:width<to?'pad-right-zero':'crop-transparent-right',targetWidth:to});
  }
  rules.push({id:'official:'+path+':'+width,inputs:[path],scaling:table.scaling,width,height:256,outputs:[output]});
 }
 return rules;
}
function create(input){
 const registry=structuredClone(input||{schemaVersion:1,id:'empty',nodes:[],entries:[]});
 if(registry.schemaVersion!==1||!Array.isArray(registry.nodes)||!Array.isArray(registry.entries))throw Error('delivery-registry-schema');
 const expected=registry.digest;
 if(registry.compact===1)delete registry.digest;
 const raw=JSON.stringify(registry);
 const digest=E.hash(raw);
 if(registry.compact===1)expand(registry);
 const ids=new Set();for(const n of registry.nodes){if(typeof n.id!=='string'||typeof n.version!=='string'||ids.has(n.id))throw Error('delivery-node-identity');ids.add(n.id);}
 const entries=registry.entries.map(entry=>{V.validate(entry.catalog);if(entry.catalog.versions.some(id=>!ids.has(id)))throw Error('delivery-node-not-described');return {...entry,chain:V.create(entry.catalog)};});
 if(new Set(entries.map(e=>e.catalog.id)).size!==entries.length)throw Error('delivery-catalog-duplicate');
 async function prepare(primary,tree,options){
  const registryHash=await digest;
  if(registry.compact===1&&registryHash!==expected)throw Error('runtime-table-integrity');
  let converted=await D.prepare(primary,tree,options);const original=converted.backup,items=new Map(converted.report.items.map(i=>[i.path,i]));
  const applied=[];
  for(const entry of entries){
   abort(options.signal);if(registry.compact!==1&&await entry.chain.catalogDigest()!==entry.projectedCatalogHash){converted.report.warnings.push({code:'delivery-catalog-integrity-unverified',catalogId:entry.catalog.id});continue;}const declared=registry.nodes.filter(n=>n.runtimeTarget!==false&&n.version===options.to&&entry.catalog.versions.includes(n.id)).map(n=>n.id);
   const supplied=options.targetBuilds;if(supplied!==undefined&&(!Array.isArray(supplied)||supplied.some(v=>typeof v!=='string')||new Set(supplied).size!==supplied.length))throw Error('delivery-target-builds');
   if(!declared.length)continue;
   // Known identities must all belong to this game's declared target set.
   if(supplied?.length&&supplied.some(id=>!declared.includes(id))){converted.report.warnings.push({code:'delivery-target-identity-unresolved',catalogId:entry.catalog.id,targetBuilds:supplied});continue;}
   const targets=supplied?.length?supplied:declared,alternatives=[];
   for(const to of targets){abort(options.signal);alternatives.push(await D.prepare(entry.chain,converted.tree,{...options,to,from:undefined,components:undefined}));}
   // Equal output bytes alone do not establish equal processing claims. Compare the item mapping too.
   const signature=r=>JSON.stringify({hash:r.report.outputHash,items:r.report.items.map(i=>[i.sourcePath,i.path,i.hash,i.processing])});
   if(alternatives.some(r=>signature(r)!==signature(alternatives[0]))){converted.report.warnings.push({code:'delivery-target-output-ambiguous',catalogId:entry.catalog.id,targets});continue;}
   const next=alternatives[0],replacements=new Map();for(const item of next.report.items){const previous=items.get(item.sourcePath);if(!previous)throw Error('delivery-provenance-missing');const used=item.processing!=='unconverted';replacements.set(item.path,used?{...item,sourcePath:previous.sourcePath,processing:previous.sourcePath===item.path?'preserved':item.processing==='converted'?'converted':'mapped',catalogId:entry.catalog.id,targetBuilds:[...targets]}:previous);}
   items.clear();for(const [path,item]of replacements)items.set(path,item);
   converted.tree=next.tree;converted.report.plans.push(...next.report.plans.map(p=>({...p,catalogId:entry.catalog.id,targetBuilds:[...targets]})));converted.report.journal.push(...next.report.journal.map(j=>({...j,catalogId:entry.catalog.id})));
   converted.report.warnings.push(...next.report.warnings.map(w=>({...w,catalogId:entry.catalog.id})));applied.push({catalogId:entry.catalog.id,catalogHash:entry.projectedCatalogHash,targetBuilds:[...targets]});
  }
  const targets=options.targetBuilds?.length?options.targetBuilds:
   registry.nodes.filter(n=>n.runtimeTarget!==false&&n.version===options.to).map(n=>n.id);
  const recipes=(registry.recipes||[]).filter(r=>targets.length&&targets.every(id=>
   r.targets.includes(id)&&registry.nodes.some(n=>n.id===id&&n.version===options.to&&n.runtimeTarget!==false)));
  if(targets.every(id=>registry.nodes.some(n=>n.id===id&&n.version===options.to&&n.runtimeTarget!==false)))
   recipes.push(...migrations(registry.migrations,targets,items));
  await D.applyRecipes(V,converted,items,recipes,options);
  abort(options.signal);const report=converted.report;report.items=[...items.values()].sort((a,b)=>a.path.localeCompare(b.path,'en'));report.covered=report.items.filter(i=>i.processing!=='unconverted').map(i=>i.path);report.uncovered=report.items.filter(i=>i.processing==='unconverted').map(i=>i.path);report.status=report.uncovered.length?'partial':'converted-catalogued-scope';report.outputHash=await E.treeHash(converted.tree);report.deliveryRegistryHash=registryHash;report.deliveryCatalogs=applied;converted.backup=original;return converted;
 }
 function identify(assets){return entries.map(e=>({catalogId:e.catalog.id,...e.chain.identify(assets)}));}
 const freeze=o=>{if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.values(o).forEach(freeze);Object.freeze(o);}};
 freeze(registry);
 return {prepare,identify,registry};
}
return {create};
});
