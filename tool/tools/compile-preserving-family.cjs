/* Instantiate the existing preserve-layout executor from source-bound path families. */
'use strict';
const S=require('./source-contracts.cjs'),PB=require('./path-bindings.cjs'),V=require('../src/version-chain.js'),{assetPath}=require('./input-classification.cjs');
const hash=x=>S.hash(typeof x==='string'?x:JSON.stringify(x));
const evidenceId=(consumerId,version)=>'reader-'+hash([consumerId,version]);
function shape(pattern){return pattern.parameters.map(p=>({key:p.key,bindingTarget:p.bindingTarget,simple:p.simple,domain:p.domain}));}
function png(row){const d=row?.dimensions;return d?.format==='PNG'&&d.animated===false&&Number.isSafeInteger(d.width)&&d.width>0&&Number.isSafeInteger(d.height)&&d.height>0;}
function compile({versions,consumerId,inputPaths}){
 if(!Array.isArray(versions)||versions.length<2||versions.length>128||new Set(versions.map(v=>v.id)).size!==versions.length||!Array.isArray(inputPaths)||inputPaths.length>50000||typeof consumerId!=='string')throw Error('preserving-family-input');
 for(const p of inputPaths)assetPath(p);
 const nodes=[],gaps=[],bindings=new Map();
 for(const version of versions){
  if(typeof version.id!=='string'||!version.id||typeof version.source!=='string'||hash(version.source)!==version.sourceSha256||typeof version.sourcePath!=='string')throw Error('preserving-family-source-integrity');
  const report=S.analyze(version.source,{sourcePath:version.sourcePath,sourceSha256:version.sourceSha256}),matches=report.consumers.filter(c=>c.id===consumerId),originals=new Map();
  for(const o of version.originals||[]){assetPath(o.path);if(originals.has(o.path))throw Error('preserving-family-original-duplicate');originals.set(o.path,o);}
  const row=matches.length===1?matches[0]:null;
  if(!row||!row.sourceReviewEligible||!row.geometryStatic||row.purity.calls.length||row.patterns.length!==1||row.patterns[0].guards?.length||row.patterns[0].parameters.some(p=>!p.simple||!p.bindingTarget)){
   gaps.push({version:version.id,consumerId,reason:'reader-is-not-one-pure-unguarded-simple-pattern'});nodes.push({version,originals,row:null});continue;
  }
  const pattern=row.patterns[0];
  for(const p of inputPaths){const match=PB.match(pattern,p);if(!match.complete){gaps.push({version:version.id,path:p,reason:'binding-search-incomplete'});continue;}if(match.matches.length>1){gaps.push({version:version.id,path:p,reason:'ambiguous-pattern-binding'});continue;}
   if(match.matches.length===1){const values=match.matches[0];if(S.renderPattern(pattern,values)!==p)throw Error('preserving-family-forward-mismatch');bindings.set(hash({shape:shape(pattern),values}),{shape:shape(pattern),values});}
  }
  nodes.push({version,originals,row,pattern});
 }
 const catalog={schemaVersion:1,id:'preserving-family-'+hash({consumerId,versions:versions.map(v=>[v.id,v.sourceSha256]),bindings:[...bindings.keys()]}),versions:versions.map(v=>v.id),evidence:[],components:[],edges:[]};
 for(const node of nodes)if(node.row)catalog.evidence.push({id:evidenceId(consumerId,node.version.id),version:node.version.id,source:node.version.sourcePath,sourceSha256:node.version.sourceSha256,scope:'pure unguarded source-pattern and layer reading contract; runtime binding, other consumers and whole-package admission remain separate'});
 for(const [bindingId,binding]of bindings){
  const component={id:'family-'+hash({consumerId,bindingId}),description:'Source parameter binding; not an artist or image hash whitelist',contracts:{}};
  const endpoints=new Map();
  for(const node of nodes){
   if(!node.row||JSON.stringify(shape(node.pattern))!==JSON.stringify(binding.shape))continue;
   const p=S.renderPattern(node.pattern,binding.values);assetPath(p);const original=node.originals.get(p);
   if(!png(original)){gaps.push({version:node.version.id,path:p,reason:'original-endpoint-missing-or-not-decoded-static-png'});continue;}
   const d=original.dimensions;component.contracts[node.version.id]={slots:{asset:{path:p,width:d.width,height:d.height,format:'PNG',animated:false}}};endpoints.set(node.version.id,{node,path:p,dimensions:d});
  }
  const edges=[];
  for(let i=0;i<nodes.length-1;i++){
   const a=endpoints.get(nodes[i].version.id),b=endpoints.get(nodes[i+1].version.id);if(!a||!b)continue;
   // Other layer effects belong to target-native behavior. This is a path/reading recipe,
   // not a proof of unchanged masks, appearance, dependency closure or runtime admission.
   const readingCompatible=a.node.row.functionLogicHash===b.node.row.functionLogicHash&&JSON.stringify(a.node.row.geometry)===JSON.stringify(b.node.row.geometry)&&JSON.stringify(a.node.row.layerGeometry)===JSON.stringify(b.node.row.layerGeometry)&&JSON.stringify(a.node.row.sampling)===JSON.stringify(b.node.row.sampling)&&JSON.stringify(binding.shape)===JSON.stringify(shape(b.node.pattern));
   if(!readingCompatible){gaps.push({from:a.node.version.id,to:b.node.version.id,path:a.path,reason:'reader-contract-changed'});continue;}
   if(a.dimensions.width!==b.dimensions.width||a.dimensions.height!==b.dimensions.height){gaps.push({from:a.node.version.id,to:b.node.version.id,path:a.path,reason:'nominal-layout-difference-needs-separate-proof'});continue;}
   edges.push({id:'preserve-'+hash([component.id,a.node.version.id,b.node.version.id]),component:component.id,from:a.node.version.id,to:b.node.version.id,operation:'preserve-layout',status:'source-reviewed',evidence:[evidenceId(consumerId,a.node.version.id),evidenceId(consumerId,b.node.version.id)],otherLayerLogicChanged:a.node.row.layerLogicHash!==b.node.row.layerLogicHash});
  }
  if(edges.length){catalog.components.push(component);catalog.edges.push(...edges);}
 }
 if(catalog.components.length)V.validate(catalog);
 return {catalog:catalog.components.length?catalog:null,gaps,summary:{sourceNodes:versions.length,parameterBindings:bindings.size,components:catalog.components.length,sourceReviewedEdges:catalog.edges.length},
  scope:'source-bound instantiation of existing preserve-layout; actual PNGs checked by the executor; not a closed shared-consumer or live-host admission proof',runtimeVerified:false,readyToApply:false};
}
function selectRoutable(catalog,{from,to}){
 V.validate(catalog);const chain=V.create(catalog),components=[],blocked=[];
 for(const component of catalog.components){try{chain.route(from,to,component.id);components.push(component);}catch(error){if(!/^(?:no-version-route|unsupported-component-version):/.test(String(error.message)))throw error;blocked.push({component:component.id,reason:String(error.message)});}}
 return {catalog:components.length?{...catalog,components,edges:catalog.edges.filter(e=>components.some(c=>c.id===e.component))}:null,blocked,readyToApply:false};
}
module.exports={compile,selectRoutable};
