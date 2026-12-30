/* Compile static source evidence into a graph; runtime certification is separate. */
'use strict';
const fs=require('fs'),path=require('path'),S=require('./source-contracts.cjs'),F=require('./frame-contracts.cjs'),R=require('./consumer-references.cjs'),K=require('./return-shapes.cjs'),G=require('./factory-contracts.cjs'),P=require('./renderer-protocol.cjs'),V=require('../src/version-chain.js');
function json(file){return JSON.parse(fs.readFileSync(file,'utf8'));}
function safeFile(root,name){const file=path.resolve(root,name);if(!file.startsWith(path.resolve(root)+path.sep))throw Error('unsafe-input-reference');return file;}
function hostsFor(index,evidence){
 return Object.fromEntries(index.versions.map(v=>{
  const consumers=new Set(evidence.filter(e=>e.version===v.id).map(e=>e.source));
  const core=/\/(?:renderer|(?:\d+-)?canvasmodel(?:-data|-utils|-animations)?|(?:\d+-)?multi-canvasmodel)\.js$/;
  const modules=v.modules.filter(m=>consumers.has(m.sourcePath)||core.test(m.sourcePath)).map(m=>({sourcePath:m.sourcePath,sha256:m.sha256,length:m.length,allowAppend:m===v.modules.at(-1)}));
  return [v.id,{archiveSha256:v.archiveSha256,buildArtifactSha256:v.buildArtifactSha256,userScriptSha256:v.userScriptSha256,sourceScope:'rendering-core-and-catalogued-consumers',originalModuleCount:v.modules.length,modules}];
 }));
}
function compile({sourceIndex,auditChain}){
 const index=json(sourceIndex),sourceRoot=path.dirname(sourceIndex),auditRoot=path.dirname(auditChain),audit=json(auditChain);
 if(audit.status!=='complete-file-inventory')throw Error('incomplete-asset-inventory');
 if(JSON.stringify(index.versions.map(v=>v.id))!==JSON.stringify(audit.versions.map(v=>v.id)))throw Error('source-and-asset-version-order-mismatch');
 const features=json(path.join(auditRoot,'image-features.json')).features,versions=[],pending=[],evidence=[],sourceReports=[],unsupportedPathAudit=[];
 for(const version of index.versions){
  const manifestFile=safeFile(auditRoot,version.id+'.manifest.json'),manifest=json(manifestFile);
  const declared=audit.versions.find(v=>v.id===version.id)?.manifestSha256;
  // The audit format signs the ordered [path, content hash] ledger, not the
  // serialized report (which also contains observational extraction notes).
  if(!declared||S.hash(manifest.files.map(r=>[r.path,r.sha256]))!==declared)throw Error('asset-manifest-integrity-mismatch');
  if(!manifest.inventoryComplete||manifest.archiveSha256!==version.archiveSha256)throw Error('source-and-asset-artifact-mismatch');
  const rows=new Map(),duplicates=new Set(),helpers=new Map(),reports=[],frameReports=[],errors=[],frameErrors=[],referenceReports=[],referenceErrors=[],shapeReports=[],shapeErrors=[],factoryReports=[],factoryErrors=[],protocolReports=[],protocolErrors=[];
  for(const module of version.modules){
   const text=fs.readFileSync(safeFile(sourceRoot,module.file),'utf8');if(S.hash(text)!==module.sha256)throw Error('module-integrity-mismatch');
   try{const report=S.analyze(text,module);reports.push(report);for(const row of report.consumers){if(rows.has(row.id))duplicates.add(row.id);rows.set(row.id,row);}for(const helper of report.helpers)helpers.set(helper.name,helper);}
   catch(error){errors.push({sourcePath:module.sourcePath,error:String(error)});}
   // Optional diagnostics must not suppress an otherwise parsed consumer.
   try{frameReports.push(F.analyze(text,module));}
   catch(error){frameErrors.push({sourcePath:module.sourcePath,error:String(error)});}
   try{referenceReports.push(R.analyze(text,module));}
   catch(error){referenceErrors.push({sourcePath:module.sourcePath,error:String(error)});}
   try{shapeReports.push(K.analyze(text,{...module,names:['getSkinFilter','genlayer_tanning']}));}
   catch(error){shapeErrors.push({sourcePath:module.sourcePath,error:String(error)});}
   try{factoryReports.push(G.analyze(text,module));}
   catch(error){factoryErrors.push({sourcePath:module.sourcePath,error:String(error)});}
   if(/(^|\/)renderer\.js$/.test(module.sourcePath)){try{protocolReports.push(P.analyze(text,module));}catch(error){protocolErrors.push({sourcePath:module.sourcePath,error:String(error)});}}
  }
  for(const id of duplicates){rows.delete(id);pending.push({version:version.id,consumer:id,reason:'ambiguous-consumer-definition'});}
  const assets=new Map(manifest.files.map(r=>[r.path,r])),matches=new Map(),possibleUnsupported=new Set();
  for(const [id,row]of rows){
   const result=[];
   if(!row.sourceReviewEligible){
    pending.push({version:version.id,consumer:id,reason:'unsupported-consumer',details:row.purity.reasons});
    for(const pattern of row.patterns){
     let coarse=0,possible=0;
     for(const p of assets.keys())if(p.startsWith(pattern.quasis[0])&&p.endsWith(pattern.quasis.at(-1))){coarse++;if(S.mayMatchPattern(pattern,p)){possible++;possibleUnsupported.add(p);}}
     unsupportedPathAudit.push({version:version.id,consumer:id,pattern:pattern.index,coarseMatches:coarse,possibleMatches:possible,excluded:coarse-possible,finiteParameters:pattern.parameters.flatMap((p,i)=>p.exhaustiveDomain?[{index:i,values:p.domain}]:[]),scope:'path envelope only; consumer logic remains unsupported'});
    }
    continue;
   }
   for(const pattern of row.patterns){
    const paths=pattern.parameters.length?[...assets.keys()].filter(p=>p.startsWith(pattern.quasis[0])):[pattern.quasis[0]];
    for(const assetPath of paths){
     if(!assets.has(assetPath))continue;const binding=S.matchPattern(pattern,assetPath);if(!binding)continue;
     const options=S.optionBindings(pattern,binding);
     if(S.visibility(row,options,helpers)===false||S.pathReachability(row,pattern,options,helpers)===false){pending.push({version:version.id,consumer:id,path:assetPath,reason:'infeasible-consumer-binding',proof:'pure show or returned-path condition is false for primitive binding variants'});continue;}
     result.push({path:assetPath,pattern:pattern.index,binding});
    }
   }
   matches.set(id,result);
  }
  const uses=new Map();for(const [id,entries]of matches)for(const match of entries){if(!uses.has(match.path))uses.set(match.path,new Set());uses.get(match.path).add(id);}
  const rendererReports=reports.filter(r=>r.rendererSemanticsHash),rendererSemanticsHash=rendererReports.length===1?rendererReports[0].rendererSemanticsHash:null;
  versions.push({...version,rows,helpers,assets,matches,uses,possibleUnsupported,rendererSemanticsHash,rendererProtocol:protocolReports.length===1&&protocolReports[0].eligible?protocolReports[0]:null,protocolReport:{profiles:protocolReports,parseErrors:protocolErrors,pixelSemanticsEquivalent:false,runtimeDomainProven:false},frameRegistry:{...F.registry(frameReports),parseErrors:frameErrors},referenceReport:{references:referenceReports.flatMap(r=>r.references),parseErrors:referenceErrors,runtimeDomainProven:false},returnShapeReport:{functions:shapeReports.flatMap(r=>r.functions),parseErrors:shapeErrors,runtimeDomainProven:false},factoryReport:{factories:factoryReports.flatMap(r=>r.factories),parseErrors:factoryErrors,runtimeDomainProven:false}});sourceReports.push({id:version.id,models:reports.flatMap(r=>r.models),rendererSemanticsHash,consumers:rows.size,eligible:matches.size,parseErrors:errors,unsupported:reports.flatMap(r=>r.unsupported)});
 }
 const events=[];
 function layout(version,assetPath,row){
  const feature=features[version.assets.get(assetPath)?.sha256],g=row.layerGeometry;
  if(feature?.status!=='decoded'||feature.format!=='PNG'||feature.frames!==1)return null;
  if(!Number.isInteger(g.frames)||g.frames<1||typeof g.scale!=='boolean')return null;
  const fw=g.width*(g.scale?feature.height/g.height:1),frames=feature.width/fw;
  if(!Number.isSafeInteger(fw)||fw<1||!Number.isSafeInteger(feature.width)||!Number.isSafeInteger(feature.height)||frames<1)return null;
  const trailingWidth=feature.width%fw;
  return {width:feature.width,height:feature.height,frameWidth:fw,frameHeight:feature.height,nativeFrames:Math.floor(frames),...(trailingWidth?{trailingWidth}:{})};
 }
 function tailGeometry(l){return l&&JSON.stringify([l.height,l.frameWidth,l.frameHeight,l.nativeFrames]);}
 function sameFrames(a,b){return !a.trailingWidth&&!b.trailingWidth&&a.nativeFrames===b.nativeFrames&&BigInt(a.frameWidth)*BigInt(b.frameHeight)===BigInt(b.frameWidth)*BigInt(a.frameHeight);}
 function sharedScalable(version,p,expected){
  if(expected.trailingWidth)return false;
  if(version.possibleUnsupported.has(p)||!version.uses.get(p)?.size)return false;
  return [...version.uses.get(p)].every(id=>{
   const r=version.rows.get(id),g=r.layerGeometry,l=layout(version,p,r);
   return r.geometry.scale===true&&g.scale===true&&r.geometry.width===g.width&&r.geometry.height===g.height&&l&&sameFrames(l,expected);
  });
 }
 // Extended strips retain every pixel. All statically known uses must agree on
 // their frame geometry; nominal output-canvas frames do not cap source frames.
 function extendedStrip(version,p,row,l){return l&&(l.trailingWidth||l.nativeFrames>row.layerGeometry.frames);}
 function sharedStrip(version,p,expected){
  return !version.possibleUnsupported.has(p)&&!!version.uses.get(p)?.size&&[...version.uses.get(p)].every(id=>JSON.stringify(layout(version,p,version.rows.get(id)))===JSON.stringify(expected));
 }
 for(let i=0;i<versions.length-1;i++){
  const a=versions[i],b=versions[i+1];
  for(const [id,left]of a.rows){
   const right=b.rows.get(id);if(!right)continue;const compatible=S.matchConsumers(left,right);
   if(!compatible.compatible){pending.push({source:a.id,target:b.id,consumer:id,reason:compatible.reasons.join(',')});continue;}
   const calls=[...new Set([...left.purity.calls,...right.purity.calls])];
   if(calls.some(name=>!a.helpers.has(name)||!b.helpers.has(name)||a.helpers.get(name).logicHash!==b.helpers.get(name).logicHash||a.helpers.get(name).purity.reasons.length||b.helpers.get(name).purity.reasons.length||a.helpers.get(name).purity.calls.length||b.helpers.get(name).purity.calls.length)){pending.push({source:a.id,target:b.id,consumer:id,reason:'helper-contract-unresolved'});continue;}
   for(const match of a.matches.get(id)||[]){
    const targetPattern=right.patterns[match.pattern];let target;
    try{target=S.renderPattern(targetPattern,match.binding);}catch{continue;}
    if(!b.assets.has(target)){pending.push({source:a.id,target:b.id,path:match.path,expected:target,reason:'target-asset-missing'});continue;}
    const before=layout(a,match.path,left),after=layout(b,target,right),rendererProof=!!a.rendererSemanticsHash&&a.rendererSemanticsHash===b.rendererSemanticsHash;
    const extended=extendedStrip(a,match.path,left,before)||extendedStrip(b,target,right,after);
    const protocolProof=!!a.rendererSemanticsHash&&!!b.rendererSemanticsHash&&!rendererProof&&!!a.rendererProtocol&&!!b.rendererProtocol&&a.rendererProtocol.protocolHash===b.rendererProtocol.protocolHash;
    const protocolLayout=!!before&&!!after&&(tailGeometry(before)===tailGeometry(after)||sameFrames(before,after)&&sharedScalable(a,match.path,before)&&sharedScalable(b,target,after));
    const schemaTransition=protocolProof&&protocolLayout&&(extended||JSON.stringify(before)!==JSON.stringify(after));
    const tailFamily=!!before&&!!after&&before.width!==after.width&&tailGeometry(before)===tailGeometry(after)&&rendererProof;
    if(extended&&(!rendererProof&&!schemaTransition||!sharedStrip(a,match.path,before)||!sharedStrip(b,target,after))){pending.push({source:a.id,target:b.id,path:match.path,targetPath:target,reason:!rendererProof?'renderer-semantics-unverified':'shared-strip-layout-unverified',before,after});continue;}
    if(!before||!after||JSON.stringify(before)!==JSON.stringify(after)&&!tailFamily&&!schemaTransition&&!(sameFrames(before,after)&&rendererProof&&sharedScalable(a,match.path,before)&&sharedScalable(b,target,after))){pending.push({source:a.id,target:b.id,path:match.path,targetPath:target,reason:before&&after&&sameFrames(before,after)&&!rendererProof?'renderer-semantics-unverified':'layout-or-animation-needs-converter',before,after});continue;}
    const witnesses=row=>({id:row.id,model:row.model,layer:row.layer,field:row.field,geometry:row.geometry,layerGeometry:row.layerGeometry,functionHashes:row.functionHashes,modelFunctionHashes:row.modelFunctionHashes,functionSourceHash:row.functionSourceHash,binding:S.optionBindings(row.patterns[match.pattern],match.binding),hints:row.witnessHints,stateHints:row.stateHints,...(Object.keys(row.environmentHints).length?{environmentHints:row.environmentHints}:{}),helpers:Object.fromEntries(calls.map(name=>[name,(row===left?a:b).helpers.get(name).sourceHash]))});
    events.push({source:a.id,target:b.id,from:match.path,to:target,layout:before,before,after,...(tailFamily?{tailFamily:true}:{}),...(schemaTransition?{schemaTransition:true}:{}),consumer:id,left:witnesses(left),right:witnesses(right),sourceModule:left.sourcePath,sourceModuleSha:left.sourceSha256,targetModule:right.sourcePath,targetModuleSha:right.sourceSha256});
   }
  }
 }
 const parent=new Map(),nodes=new Map();
 function root(k){if(!parent.has(k))parent.set(k,k);const p=parent.get(k);if(p!==k)parent.set(k,root(p));return parent.get(k);}
 function union(a,b){a=root(a);b=root(b);if(a!==b)parent.set(b,a);}
 const byPath=new Map();
 for(const event of events)for(const [version,p,role]of [[event.source,event.from,event.left],[event.target,event.to,event.right]]){
  const key=version+'\0'+p;root(key);if(!nodes.has(key))nodes.set(key,{version,path:p,layout:version===event.source?event.before:event.after,roles:new Map()});nodes.get(key).roles.set(S.hash(role),role);
  if(byPath.has(p))union(key,byPath.get(p));else byPath.set(p,key);
 }
 for(const e of events)union(e.source+'\0'+e.from,e.target+'\0'+e.to);
 const groups=new Map();for(const [key,node]of nodes){const id=root(key);if(!groups.has(id))groups.set(id,[]);groups.get(id).push(node);}
 const components=[],edges=[],consumerAudit=[],mappedEvents=[];
 for(const [group,nodeset]of groups){
  if(new Set(nodeset.map(n=>n.version)).size!==nodeset.length){pending.push({reason:'non-bijective-physical-path-role-group',nodes:nodeset.map(n=>({version:n.version,path:n.path}))});continue;}
  const id='asset-'+S.hash([...new Set(nodeset.map(n=>n.path))].sort()).slice(0,16),contracts={},families=new Map(),regions=new Map();
  const region=node=>{const v=versions.find(v=>v.id===node.version);return v.rendererSemanticsHash+'\0'+tailGeometry(node.layout);};
  for(const node of nodeset){const key=region(node);if(!regions.has(key))regions.set(key,[]);regions.get(key).push(node);}
  for(const [key,part]of regions){
   const partVersions=new Set(part.map(n=>n.version)),needsFamily=events.some(e=>e.tailFamily&&root(e.source+'\0'+e.from)===group&&partVersions.has(e.source)&&partVersions.has(e.target));
   if(!needsFamily)continue;
   const tails=[...new Set(part.map(n=>n.layout.trailingWidth||0))].sort((a,b)=>a-b);
   if(tails.length<2||tails.length>16||part.some(n=>{const v=versions.find(v=>v.id===n.version);return !v.rendererSemanticsHash||!sharedStrip(v,n.path,n.layout);}))continue;
   for(const n of part)families.set(n.version+'\0'+n.path,tails);
  }
  for(const node of nodeset){
   const roles=[...node.roles.values()],slot={path:node.path,format:'PNG',animated:false,width:node.layout.width,height:node.layout.height,frameWidth:node.layout.frameWidth,frameHeight:node.layout.frameHeight,nativeFrames:node.layout.nativeFrames,...(node.layout.trailingWidth?{trailingWidth:node.layout.trailingWidth}:{})};
   // An artist's resolution may differ from the distribution image only when
   // every declared consumer rescales to the same model frame geometry.
   const tails=families.get(node.version+'\0'+node.path);
   if(tails)slot.tailWidths=tails;
   else if(sharedScalable(versions.find(v=>v.id===node.version),node.path,node.layout))slot.scaling='model-height';
   const version=versions.find(v=>v.id===node.version),recorded=new Set(roles.map(r=>r.id)),known=[...(version.uses.get(node.path)||[])];
   consumerAudit.push({version:node.version,path:node.path,scaling:slot.scaling||'fixed',knownConsumers:known.length,recordedConsumers:recorded.size,missing:known.filter(id=>!recorded.has(id)),possibleUnsupported:version.possibleUnsupported.has(node.path)});
   contracts[node.version]={slots:{asset:slot},roles};
  }
  const accepted=events.filter(e=>{
   if(root(e.source+'\0'+e.from)!==group)return false;
   const a=contracts[e.source].slots.asset,b=contracts[e.target].slots.asset;
   if(e.schemaTransition){if(V.matchingLayouts(a,b).length)return true;pending.push({source:e.source,target:e.target,path:e.from,targetPath:e.to,consumer:e.consumer,reason:'renderer-protocol-layout-intersection-empty'});return false;}
   const familyMismatch=(a.tailWidths||b.tailWidths)&&(JSON.stringify(a.tailWidths)!==JSON.stringify(b.tailWidths)||tailGeometry(e.before)!==tailGeometry(e.after)||versions.find(v=>v.id===e.source).rendererSemanticsHash!==versions.find(v=>v.id===e.target).rendererSemanticsHash);
   if(familyMismatch||e.tailFamily&&(!a.tailWidths||!b.tailWidths)){
    pending.push({source:e.source,target:e.target,path:e.from,targetPath:e.to,consumer:e.consumer,reason:'tail-family-region-or-boundary-unverified'});return false;
   }
   return true;
  }),pairs=new Map();mappedEvents.push(...accepted);
  for(const event of accepted){const key=event.source+'\0'+event.target;if(!pairs.has(key))pairs.set(key,[]);pairs.get(key).push(event);}
  for(const links of pairs.values()){
   const first=links[0],evidenceIds=[];
   for(const event of links)for(const [v,source,sha]of [[event.source,event.sourceModule,event.sourceModuleSha],[event.target,event.targetModule,event.targetModuleSha]]){
    const evidenceId='source-'+S.hash(v+'\0'+source).slice(0,20);evidenceIds.push(evidenceId);
    if(!evidence.some(e=>e.id===evidenceId))evidence.push({id:evidenceId,version:v,source,sourceSha256:sha,archiveSha256:versions.find(x=>x.id===v).archiveSha256,scope:'AST-equivalent rendering consumer; frame-aligned PNG path mapping; runtime controls pending'});
   }
   edges.push({id:id+'-'+first.source+'-'+first.target,component:id,from:first.source,to:first.target,operation:links.some(e=>e.schemaTransition)?'preserve-matching-layout':'preserve-layout',...(links.some(e=>e.schemaTransition)?{renderingTransition:{protocolHash:versions.find(v=>v.id===first.source).rendererProtocol.protocolHash,sourceRendererHash:versions.find(v=>v.id===first.source).rendererSemanticsHash,targetRendererHash:versions.find(v=>v.id===first.target).rendererSemanticsHash,pixelSemanticsEquivalent:false,scope:'same reviewed asset byte protocol; target masking/freezing behavior may differ; actual layout intersection only'}}:{}),status:'source-reviewed',evidence:[...new Set(evidenceIds)]});
  }
  components.push({id,description:'One physical asset slot with merged consumer roles',contracts});
 }
 const catalog={schemaVersion:1,id:'renderer-source-contracts-v1',versions:versions.map(v=>v.id),components,edges,evidence,hosts:hostsFor(index,evidence)};
 const frameAudit=versions.map(v=>({version:v.id,...v.frameRegistry})),layoutAudit=F.pendingAudit(versions,pending);
 const referenceAudit=versions.map(v=>({version:v.id,...v.referenceReport}));
 const returnShapeAudit=versions.map(v=>({version:v.id,...v.returnShapeReport}));
 const factoryAudit=versions.map(v=>({version:v.id,...v.factoryReport}));
 const rendererProtocolAudit=versions.map(v=>({version:v.id,...v.protocolReport}));
 return {catalog,pending,sourceReports,consumerAudit,unsupportedPathAudit,frameAudit,layoutAudit,referenceAudit,returnShapeAudit,factoryAudit,rendererProtocolAudit,summary:{components:components.length,edges:edges.length,mappings:mappedEvents.length,resolutionMappings:mappedEvents.filter(e=>JSON.stringify(e.before)!==JSON.stringify(e.after)).length,changingMappings:mappedEvents.filter(e=>e.from!==e.to).length,parseErrors:sourceReports.reduce((n,r)=>n+r.parseErrors.length,0),pending:pending.length}};
}
module.exports={compile,hostsFor};
if(require.main===module){
 const args=process.argv.slice(2),options={};for(let i=0;i<args.length;i+=2)options[args[i]]=args[i+1];
 if(!options['--source-index']||!options['--audit-chain']||!options['--output'])throw Error('Usage: --source-index index.json --audit-chain chain.json --output new-directory');
 const result=compile({sourceIndex:path.resolve(options['--source-index']),auditChain:path.resolve(options['--audit-chain'])}),out=path.resolve(options['--output']);fs.mkdirSync(out,{recursive:false});
 for(const [name,value]of Object.entries(result))fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(value,null,2));console.log(JSON.stringify(result.summary));
}
