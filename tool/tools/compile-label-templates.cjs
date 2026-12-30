/* Materialize candidate recipes from verified source inputs and existing physical contracts. */
'use strict';
const fs=require('fs'),path=require('path'),S=require('./source-contracts.cjs'),L=require('./label-templates.cjs'),V=require('../src/version-chain.js'),M=require('./mask-extension.cjs'),P=require('./renderer-protocol.cjs'),R=require('./template-registry.cjs');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8')),fail=m=>{throw Error(m);};
const implementationHash=()=>S.hash(fs.readFileSync(__filename));
function safe(root,file){if(typeof file!=='string'||path.isAbsolute(file)||file.split(/[\\/]/).includes('..'))fail('unsafe-source-reference');const p=path.resolve(root,file);if(!p.startsWith(path.resolve(root)+path.sep))fail('unsafe-source-reference');return p;}
function compile({sourceIndex,selectorIndex,catalogFile,consumerAuditFile,sourceReportsFile,assetChain=null}){
 const input={sourceIndex,selectorIndex,catalogFile,consumerAuditFile,sourceReportsFile,...(assetChain?{assetChain}: {})},inputs=Object.fromEntries(Object.entries(input).map(([k,f])=>[k,{sha256:S.hash(fs.readFileSync(f))}]));
 const index=read(sourceIndex),selectors=read(selectorIndex),catalog=read(catalogFile),audit=read(consumerAuditFile),sourceReports=read(sourceReportsFile),versions=index.versions.map(v=>v.id);
 if(new Set(versions).size!==versions.length||JSON.stringify(versions)!==JSON.stringify(catalog.versions)||JSON.stringify(versions)!==JSON.stringify(selectors.versions.map(v=>v.id))||JSON.stringify(versions)!==JSON.stringify(sourceReports.map(v=>v.id)))fail('version-input-mismatch');
 V.validate(catalog);const rows=[],gaps=[],recipes=[],physical=new Map(),coverage=new Map(),assetVersions=new Map(),extraInputs=[];let features=null;
 if(assetChain){const chain=read(assetChain),root=path.dirname(assetChain),featureFile=path.join(root,'image-features.json');if(chain.status!=='complete-file-inventory'||JSON.stringify(chain.versions.map(v=>v.id))!==JSON.stringify(versions))fail('asset-chain-version-mismatch');features=read(featureFile).features;extraInputs.push({file:featureFile,sha256:S.hash(fs.readFileSync(featureFile))});
  for(const version of index.versions){const file=safe(root,version.id+'.manifest.json'),manifest=read(file),declared=chain.versions.find(v=>v.id===version.id).manifestSha256;if(!manifest.inventoryComplete||manifest.archiveSha256!==version.archiveSha256||S.hash(manifest.files.map(f=>[f.path,f.sha256]))!==declared)fail('asset-manifest-integrity-mismatch');assetVersions.set(version.id,{manifest,manifestSha256:declared});extraInputs.push({file,sha256:S.hash(fs.readFileSync(file))});}
  inputs.assetFeatures={sha256:extraInputs[0].sha256};inputs.assetManifests={sha256:S.hash(extraInputs.slice(1).map(x=>x.sha256))};
 }
 for(const component of catalog.components)for(const [version,contract]of Object.entries(component.contracts)){
  if(Object.keys(contract.slots).length!==1||!contract.slots.asset)continue;const key=version+'\0'+contract.slots.asset.path;
  if(physical.has(key))fail('duplicate-physical-contract');physical.set(key,{component:component.id,contract});
 }
 for(const r of audit){const key=r.version+'\0'+r.path;if(coverage.has(key))fail('duplicate-consumer-audit');coverage.set(key,r);}
 for(let vi=0;vi<index.versions.length;vi++){
  const version=index.versions[vi],selector=selectors.versions[vi];if(selector.archiveSha256!==version.archiveSha256||selector.buildArtifactSha256!==version.buildArtifactSha256)fail('selector-build-mismatch');
  const helperText=fs.readFileSync(safe(path.dirname(selectorIndex),selector.file),'utf8');if(S.hash(helperText)!==selector.sourceSha256)fail('selector-integrity-mismatch');
  const helper=L.selectProfile(helperText),producers=[],consumers=new Map(),renderers=[],protocols=[],layers=new Map(),parseErrors=[];const modulePaths=new Set();
  for(const m of version.modules){if(modulePaths.has(m.sourcePath))fail('duplicate-source-module');modulePaths.add(m.sourcePath);const text=fs.readFileSync(safe(path.dirname(sourceIndex),m.file),'utf8');if(S.hash(text)!==m.sha256||text.length!==m.length)fail('module-integrity-mismatch');
   try{const r=L.recognize(text,m),c=S.analyze(text,m);producers.push(...r.producers);gaps.push(...r.gaps.map(g=>({version:version.id,...g})));for(const row of c.consumers){if(!consumers.has(row.id))consumers.set(row.id,[]);consumers.get(row.id).push(row);}if(c.rendererSemanticsHash){renderers.push(c.rendererSemanticsHash);protocols.push(P.analyze(text,m));}if(text.includes('Renderer.CanvasModels.'))for(const layer of M.analyze(text,m)){if(!layers.has(layer.id))layers.set(layer.id,[]);layers.get(layer.id).push(layer);}}
   catch(e){parseErrors.push({sourcePath:m.sourcePath,error:String(e.message)});}
  }
  if(parseErrors.length)fail('source-parse-gap:'+JSON.stringify(parseErrors));
  const renderer=renderers.length===1?renderers[0]:null;if(renderer!==sourceReports[vi].rendererSemanticsHash)fail('renderer-report-mismatch');
  rows.push({id:version.id,archiveSha256:version.archiveSha256,buildArtifactSha256:version.buildArtifactSha256,producers,helper,consumers,renderer,layers,protocol:protocols.length===1&&protocols[0].eligible?protocols[0]:null});
 }
 function endpoint(version,field,label){
  const matches=[];for(const variants of version.consumers.values()){
   if(variants.length!==1)continue;const row=variants[0];if(row.field!=='srcfn'||!row.sourceReviewEligible||row.purity.calls.length||row.patterns.length!==1)continue;
   const pattern=row.patterns[0];if(pattern.parameters.length!==1||pattern.parameters[0].bindingTarget!=='options.'+field||!pattern.parameters[0].simple||pattern.guards?.length)continue;
   let p;try{p=S.renderPattern(pattern,{[pattern.parameters[0].key]:label});}catch{continue;}
   const slot=physical.get(version.id+'\0'+p),scope=coverage.get(version.id+'\0'+p);if(!slot||!scope||scope.possibleUnsupported||scope.missing.length||scope.knownConsumers!==scope.recordedConsumers||scope.knownConsumers!==1||slot.contract.roles?.length!==1||slot.contract.roles[0].id!==row.id)continue;
   const binding=slot.contract.roles[0].binding;if(binding?.['options.'+field]!==label)continue;
   matches.push({row,path:p,...slot});
  }if(matches.length!==1)fail('consumer-or-physical-contract-unresolved:'+field+':'+label);return matches[0];
 }
 for(let i=0;i<rows.length-1;i++){
  const a=rows[i],b=rows[i+1];for(const producer of a.producers){
   const peers=b.producers.filter(p=>p.id===producer.id),duplicates=a.producers.filter(p=>p.id===producer.id);
   if(peers.length!==1||duplicates.length!==1){gaps.push({from:a.id,to:b.id,producer:producer.id,reason:'producer-pair-not-unique'});continue;}
   let mappings;try{mappings=L.instantiate(producer,peers[0],a.helper,b.helper);}catch(e){gaps.push({from:a.id,to:b.id,producer:producer.id,reason:e.message});continue;}
   for(const mapping of mappings){try{
    const left=endpoint(a,mapping.field,mapping.from),right=endpoint(b,mapping.field,mapping.to),match=S.matchConsumers(left.row,right.row);let extension=null,maskAsset=null,maskConsumerAudit=null;
    if(!match.compatible){
     if(match.reasons.length!==1||match.reasons[0]!=='consumer-logic-changed'||left.row.functionLogicHash!==right.row.functionLogicHash||JSON.stringify(left.row.layerGeometry)!==JSON.stringify(right.row.layerGeometry))fail('consumer-contract-changed:'+match.reasons.join(','));
     const lid=left.row.model+'.'+left.row.layer,layersBefore=a.layers.get(lid),layersAfter=b.layers.get(lid);if(layersBefore?.length!==1||layersAfter?.length!==1)fail('mask-layer-pair-not-unique');extension=M.compare(layersBefore[0],layersAfter[0]);
     const mask=b.consumers.get(lid+'.masksrcfn');if(a.consumers.has(lid+'.masksrcfn')||mask?.length!==1)fail('mask-consumer-proof-gap');
     // The old identifier visitor also labels noncomputed properties named setup as globals.
     // This exception is bound to a complete parameter-rooted, one-branch syntax proof.
     maskConsumerAudit=M.bindConsumer(extension,mask[0]);
     const assets=assetVersions.get(b.id);if(!assets)fail('mask-asset-ledger-required');const files=assets.manifest.files.filter(f=>f.path.toLowerCase()===extension.after.mask.path.toLowerCase()),asset=files[0],feature=features[asset?.sha256];
     if(files.length!==1||asset.path!==extension.after.mask.path||feature?.status!=='decoded'||feature.format!=='PNG'||feature.frames!==1||!Number.isSafeInteger(feature.width)||!Number.isSafeInteger(feature.height)||feature.width<1||feature.height<1)fail('mask-asset-layout-unverified');
     maskAsset={version:b.id,path:asset.path,archiveSha256:b.archiveSha256,manifestSha256:assets.manifestSha256,assetSha256:asset.sha256,originalLayout:{format:'PNG',animated:false,width:feature.width,height:feature.height},scope:'original target asset ledger only; active overlay bytes and actual rendering remain unverified'};
    }
    const prior=catalog.edges.filter(e=>e.component===left.component&&left.component===right.component&&e.from===a.id&&e.to===b.id);
    const relabeled=mapping.from!==mapping.to;
    // New bridges require the full renderer digest. Existing guarded transitions keep their original operation.
    const protocolTransition=!!extension&&!!a.renderer&&!!b.renderer&&a.renderer!==b.renderer&&!!a.protocol&&!!b.protocol&&a.protocol.protocolHash===b.protocol.protocolHash;
    if(prior.length>1)fail('ambiguous-existing-edge');if(!prior.length&&(!a.renderer||a.renderer!==b.renderer)&&!protocolTransition)fail('renderer-proof-gap');
    const operation=prior[0]?.operation||(protocolTransition?'preserve-matching-layout':'preserve-layout');if(!['preserve-layout','preserve-matching-layout'].includes(operation))fail('unsupported-template-layout-operation');
    const id=S.hash([producer.id,mapping.field,mapping.indices,a.id,b.id]).slice(0,32),component='labels-'+S.hash([producer.id,mapping.field,mapping.indices]).slice(0,24);
    const evidence={producerBefore:{sourcePath:producer.sourcePath,sourceSha256:producer.sourceSha256,proof:producer.proof,table:producer.table[mapping.key]},producerAfter:{sourcePath:peers[0].sourcePath,sourceSha256:peers[0].sourceSha256,proof:peers[0].proof,table:peers[0].table[mapping.key]},selectorBefore:a.helper,selectorAfter:b.helper,rendererBefore:a.renderer,rendererAfter:b.renderer,priorEdge:prior[0]?.id||null,physicalBefore:left.component,physicalAfter:right.component};
    if(extension){evidence.maskExtension=extension;evidence.maskAsset=maskAsset;evidence.maskConsumerAudit=maskConsumerAudit;evidence.rendererProtocol={before:a.protocol,after:b.protocol,pixelSemanticsEquivalent:false};}
    const recipe={id,component,from:a.id,to:b.id,field:mapping.field,indices:mapping.indices,labels:{from:mapping.from,to:mapping.to},relabeled,newBridge:!prior.length,operation,before:structuredClone(left.contract),after:structuredClone(right.contract),template:{...L.TEMPLATE,implementationSha256:L.implementationHash(),parametersSha256:S.hash(mapping)},...(extension?{consumerTemplate:{...M.TEMPLATE,implementationSha256:M.implementationHash()}}:{}),evidence,grade:'candidate',readyToApply:false};
    // Use the existing layout validator without declaring the candidate independently proven.
    offlineCatalog({versions:[a.id,b.id],recipes:[recipe]});recipes.push(recipe);
   }catch(e){gaps.push({from:a.id,to:b.id,field:mapping.field,indices:mapping.indices,labels:{from:mapping.from,to:mapping.to},reason:e.message});}}
  }
 }
 const result={schemaVersion:1,id:'finite-label-template-candidates-v1',kind:'nonactivated-label-template-candidates',versions,inputs,template:{...L.TEMPLATE,implementationSha256:L.implementationHash()},recipes,gaps,summary:{versions:rows.length,parsedModules:index.versions.reduce((n,v)=>n+v.modules.length,0),recognizedProducers:rows.reduce((n,v)=>n+v.producers.length,0),recipes:recipes.length,newBridges:recipes.filter(r=>r.newBridge).length,relabeledRecipes:recipes.filter(r=>r.relabeled).length,gaps:gaps.length,gradePromotions:0,defaultRulesChanged:false,runtimeVerified:false,readyToApply:false},runtimePrerequisites:['live selector definition and absence of later mutations','producer dependency equivalence and option handoff in live game states','target host renderer contract','independent rendering controls','whole beauty acceptance; uncovered art remains unchanged']};
 for(const [k,f]of Object.entries(input))if(S.hash(fs.readFileSync(f))!==inputs[k].sha256)fail('input-changed-during-materialization:'+k);
 for(const x of extraInputs)if(S.hash(fs.readFileSync(x.file))!==x.sha256)fail('asset-input-changed-during-materialization');
 result.supportImplementations={'mask-extension.cjs':M.implementationHash(),'renderer-protocol.cjs':S.hash(fs.readFileSync(require.resolve('./renderer-protocol.cjs')))};result.summary.maskExtensionRecipes=recipes.filter(r=>r.consumerTemplate).length;
 result.materializerSha256=implementationHash();R.attach(result);result.contentSha256=S.hash(result);validateBundle(result);return result;
}
function offlineCatalog(bundle){
 const components=new Map(),edges=[],evidence=[];
 for(const r of bundle.recipes){if(!components.has(r.component))components.set(r.component,{id:r.component,contracts:{}});const c=components.get(r.component);
  for(const [v,contract]of [[r.from,r.before],[r.to,r.after]]){if(c.contracts[v]&&S.hash(c.contracts[v])!==S.hash(contract))fail('conflicting-template-contract');c.contracts[v]=contract;}
  const proof='preview-'+r.id;evidence.push({id:proof,source:'candidate-template-recipe',sourceSha256:S.hash(r),scope:'offline synthetic projection only; candidate, not independent static proof'});
  // Legacy executor syntax only. This catalog is private to preview() and never returned or activated.
  edges.push({id:r.id,component:r.component,from:r.from,to:r.to,operation:r.operation,status:'source-reviewed',evidence:[proof]});
 }
 const catalog={schemaVersion:1,id:'offline-label-template-projection',versions:bundle.versions,components:[...components.values()],edges,evidence};V.validate(catalog);return catalog;
}
function validateBundle(bundle){
 if(bundle?.schemaVersion!==1||!Array.isArray(bundle.versions)||!Array.isArray(bundle.recipes)||!bundle.recipes.length)fail('invalid-candidate-bundle');
 const {contentSha256,...body}=bundle;if(!contentSha256||S.hash(body)!==contentSha256)fail('candidate-bundle-integrity-mismatch');
 if(bundle.kind!=='nonactivated-label-template-candidates'||bundle.template?.implementationSha256!==L.implementationHash()||bundle.template.id!==L.TEMPLATE.id||bundle.template.version!==L.TEMPLATE.version)fail('template-implementation-mismatch');
 if(bundle.materializerSha256!==implementationHash())fail('materializer-implementation-mismatch');
 if(bundle.recipes.some(r=>r.consumerTemplate)&&(!bundle.supportImplementations||bundle.supportImplementations['mask-extension.cjs']!==M.implementationHash()||bundle.supportImplementations['renderer-protocol.cjs']!==S.hash(fs.readFileSync(require.resolve('./renderer-protocol.cjs')))))fail('mask-support-implementation-mismatch');
 const ids=new Set();for(const r of bundle.recipes){
  if(!r.id||ids.has(r.id))fail('duplicate-recipe-id');ids.add(r.id);
  if(r.grade!=='candidate'||r.readyToApply!==false||r.template.id!==bundle.template.id||r.template.version!==bundle.template.version||r.template.implementationSha256!==bundle.template.implementationSha256)fail('recipe-template-mismatch');
  const e=r.evidence;if(e.selectorBefore.functionAstSha256!==L.SELECT_HASH||e.selectorAfter.functionAstSha256!==L.SELECT_HASH||L.digest(e.producerBefore.proof)!==L.digest(e.producerAfter.proof))fail('recipe-producer-proof-mismatch');
  const key=r.field.slice(e.producerBefore.proof.prefix.length),m={field:r.field,key,...L.bijection(e.producerBefore.table,e.producerAfter.table).find(x=>x.from===r.labels.from)};
  if(!r.field.startsWith(e.producerBefore.proof.prefix)||m.to!==r.labels.to||JSON.stringify(m.indices)!==JSON.stringify(r.indices)||S.hash(m)!==r.template.parametersSha256)fail('recipe-parameter-mismatch');
  if(r.consumerTemplate){
   if(r.consumerTemplate.id!==M.TEMPLATE.id||r.consumerTemplate.version!==M.TEMPLATE.version||r.consumerTemplate.implementationSha256!==M.implementationHash())fail('mask-template-version-mismatch');M.validate(e.maskExtension);M.validateConsumerAudit(e.maskExtension,e.maskConsumerAudit);
   if(r.before.roles?.length!==1||r.after.roles?.length!==1||r.before.roles[0].id!==e.maskExtension.before.id+'.srcfn'||r.after.roles[0].id!==e.maskExtension.after.id+'.srcfn'||r.before.roles[0].functionHashes.masksrcfn||r.after.roles[0].functionHashes.masksrcfn!==e.maskExtension.after.mask.functionSourceSha256)fail('mask-role-binding-mismatch');
   if(e.maskAsset?.version!==r.to||e.maskAsset.path!==e.maskExtension.after.mask.path||!e.maskAsset.assetSha256||!e.maskAsset.manifestSha256)fail('mask-asset-binding-mismatch');
   if(e.rendererBefore!==e.rendererAfter&&(!e.rendererProtocol?.before?.eligible||!e.rendererProtocol?.after?.eligible||!e.rendererProtocol.before.protocolHash||e.rendererProtocol.before.protocolHash!==e.rendererProtocol.after.protocolHash||r.operation!=='preserve-matching-layout'))fail('mask-renderer-protocol-mismatch');
  }else if(e.maskExtension||e.maskAsset)fail('mask-template-binding-missing');
 }R.verifyBundleBindings(bundle);offlineCatalog(bundle);return true;
}
async function preview(bundle,tree,options){
 validateBundle(bundle);
 const result=await V.create(offlineCatalog(bundle)).convert(tree,options);result.report.grade='candidate';result.report.readyToApply=false;result.report.template=bundle.template;result.report.candidateBundleSha256=bundle.contentSha256;result.report.runtimePrerequisites=bundle.runtimePrerequisites;
 const selected=new Set(result.report.journal.map(s=>s.edgeId));result.report.targetMaskDependencies=bundle.recipes.filter(r=>selected.has(r.id)&&r.consumerTemplate).map(r=>({edgeId:r.id,maskIntroductionVersion:r.to,destinationVersion:result.report.targetVersion,condition:r.evidence.maskExtension.after.mask.condition,asset:r.evidence.maskAsset,status:'live-source-unverified',direction:result.report.journal.find(s=>s.edgeId===r.id).reverse?'remove-target-native-mask-behavior':'add-target-native-mask-behavior'}));return result;
}
if(require.main===module){const args=process.argv.slice(2),options={};for(let i=0;i<args.length;i+=2){if(!args[i]?.startsWith('--')||!args[i+1]||Object.hasOwn(options,args[i].slice(2)))fail('invalid-cli-arguments');options[args[i].slice(2)]=args[i+1];}const {out,...input}=options,keys=Object.keys(input).filter(k=>k!=='assetChain').sort().join(',');if(!out||keys!=='catalogFile,consumerAuditFile,selectorIndex,sourceIndex,sourceReportsFile')fail('required-cli-options');if(fs.existsSync(out))fail('output-already-exists');const result=compile(input);fs.mkdirSync(out,{recursive:false});fs.writeFileSync(path.join(out,'candidates.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(result.summary));}
module.exports={compile,preview,validateBundle,safe,implementationHash};
