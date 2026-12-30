/* Offline audit. Historical labels are observations, never execution authority. */
'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const V=require('../src/version-chain.js'),R=require('../src/rules.js');
const canonical=v=>JSON.stringify(normalize(v));
function normalize(v){return Array.isArray(v)?v.map(normalize):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,normalize(v[k])])):v;}
const hash=v=>crypto.createHash('sha256').update(typeof v==='string'||Buffer.isBuffer(v)?v:canonical(v)).digest('hex');
const unique=a=>[...new Set(a)].sort();
const LEVELS=['candidate','static-proven','runtime-verified','full-pack-accepted'];
const IMPLEMENTATION_FILES=['src/engine.js','src/rules.js','src/version-chain.js','src/version-contracts.js','tools/certify-source.cjs','tools/source-contracts.cjs','tools/frame-contracts.cjs','tools/consumer-references.cjs','tools/return-shapes.cjs','tools/factory-contracts.cjs','tools/renderer-protocol.cjs','tools/label-templates.cjs','tools/mask-extension.cjs','tools/compile-label-templates.cjs','tools/normalized-tail.cjs','tools/compile-normalized-tail.cjs','tools/migration-alias.cjs','tools/compile-migration-alias.cjs','tools/template-registry.cjs','vendor/acorn/acorn.js','tools/runtime-witness.cjs','tools/native-alias-verifier.cjs','tools/native-alias-probe.cjs','tools/native-host.cjs','tools/migration-context.cjs','src/manager.js','src/host.js','src/bootstrap.js','src/sources.js','vendor/pngjs/browser.js','vendor/jszip/jszip.min.js','tools/numeric-producer.cjs','tools/native-tail-verifier.cjs','tools/liquid-producer.cjs','tools/native-label-verifier.cjs'];
IMPLEMENTATION_FILES.push('tools/option-effects.cjs','tools/helper-effects.cjs','tools/filter-data.cjs','tools/plain-data.cjs','tools/clone-contract.cjs','tools/state-snapshot.cjs','tools/native-filter-data-verifier.cjs');
IMPLEMENTATION_FILES.push('tools/filter-producers.cjs','tools/colour-map-contract.cjs');
IMPLEMENTATION_FILES.push('tools/base-identity.cjs','tools/base-identity.py');
IMPLEMENTATION_FILES.push('tools/native-png-reference.cjs','tools/native-consumer-protocol.cjs');
IMPLEMENTATION_FILES.push('src/host-identity.js');
IMPLEMENTATION_FILES.push('tools/compile-finite-path-family.cjs','tools/path-expressions.cjs','tools/direct-layer-fields.cjs');
IMPLEMENTATION_FILES.push('tools/compile-head-path-family.cjs','tools/clothing-records.cjs','tools/layer-factories.cjs');
IMPLEMENTATION_FILES.push('tools/compile-head-mask-family.cjs');
IMPLEMENTATION_FILES.push('tools/compile-head-back-family.cjs','tools/bound-sibling-path.cjs');
IMPLEMENTATION_FILES.push('tools/compile-produced-path-family.cjs','tools/conditional-option-producer.cjs');
IMPLEMENTATION_FILES.push('tools/compile-reading-path-family.cjs','tools/selected-layer-reading.cjs');
IMPLEMENTATION_FILES.push('tools/compile-fringe-path-family.cjs','tools/fringe-choice-domain.cjs');
function implementations(root){return Object.fromEntries(IMPLEMENTATION_FILES.map(n=>[n,hash(fs.readFileSync(path.join(root,n)))]));}
function template(operation,impl){
 operation=typeof operation==='string'?operation:'unknown';
 const files=String(operation).startsWith('legacy:')?['src/engine.js','src/rules.js']:['src/engine.js','src/version-chain.js'];
 const known=operation.startsWith('legacy:')?['rename','move','copy','copy_folder','delete','mask','merge','crop-transparent-right','empty-group'].includes(operation.slice(7)):['preserve-layout','preserve-matching-layout','pad-right-zero'].includes(operation);
 const dependencies=Object.fromEntries(files.map(n=>[n,impl[n]||null]));
 return {id:operation,revision:hash(dependencies),dependencies,known,semanticVersion:null,validation:'implementation-snapshot-only',inverse:operation.startsWith('preserve-')?'conditional-byte-preservation':operation==='pad-right-zero'?'zero-RGBA-tail-only':'not-inferred; exact input backup is separate'};
}
function inspectCatalog(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('unrecognized-catalog');
 if(value.kind==='nonactivated-label-template-candidates'&&Array.isArray(value.recipes))return {kind:'label-template',entries:value.recipes};
 if(value.kind==='nonactivated-normalized-tail-candidates'&&Array.isArray(value.recipes))return {kind:'normalized-tail-template',entries:value.recipes};
 if(value.kind==='nonactivated-migration-alias-candidates'&&Array.isArray(value.recipes))return {kind:'migration-alias-template',entries:value.recipes};
 if(Array.isArray(value.edges)&&Array.isArray(value.components))return {kind:'chain',entries:value.edges};
 if(Array.isArray(value.groups))return {kind:'legacy',entries:value.groups};
 throw Error('unrecognized-catalog');
}
function register(input,impl,objects={}){
 const {value}=input,{kind,entries}=inspectCatalog(value),issues=[],templateKind=['label-template','normalized-tail-template','migration-alias-template'].includes(kind);
 const cache=new WeakMap();
 function intern(kind,value){if(value===undefined||value===null)return null;if(typeof value==='object'&&cache.has(value))return cache.get(value);const id=hash({kind,value});if(!objects[id])objects[id]={kind,value};if(typeof value==='object')cache.set(value,id);return id;}
 try{if(kind==='chain')V.validate(value);else if(templateKind){const validators={'label-template':'./compile-label-templates.cjs','normalized-tail-template':'./compile-normalized-tail.cjs','migration-alias-template':'./compile-migration-alias.cjs'};require(validators[kind]).validateBundle(value);}else R.validatePack(value);}catch(e){issues.push('catalog-validation:'+String(e.message));}
 const seen=new Set(),componentMap=new Map((value.components||[]).map(c=>[c.id,c])),evidenceMap=new Map((value.evidence||[]).map(e=>[e.id,e]));
 return {kind,issues,records:entries.map((entry,index)=>{
  const problems=[...issues];if(!entry.id||seen.has(entry.id))problems.push('missing-or-duplicate-rule-id');seen.add(entry.id);
  let conditions,sources,operations,identity,limits;
  if(kind==='chain'){
   const c=componentMap.get(entry.component);conditions={from:intern('component-contract',c?.contracts?.[entry.from]),to:intern('component-contract',c?.contracts?.[entry.to]),hosts:{from:intern('host',value.hosts?.[entry.from]),to:intern('host',value.hosts?.[entry.to])}};
   sources=(entry.evidence||[]).map(id=>evidenceMap.get(id)||{id,missing:true});operations=[entry.operation];identity={component:entry.component,from:entry.from,to:entry.to};
   limits=['static scope follows the source compiler; arbitrary runtime dependency mutations are not proven','each direction and actual layout require independent applicability checks'];
   if(sources.some(e=>e.missing))problems.push('source-reference-missing');
  }else if(templateKind){
   const c=componentMap.get(entry.component),from=kind==='label-template'?entry.before:c?.contracts?.[entry.from],to=kind==='label-template'?entry.after:c?.contracts?.[entry.to];
   conditions={from:intern('component-contract',from),to:intern('component-contract',to),domain:intern('normalized-tail-domain',c?.domain),field:entry.field,indices:entry.indices,labels:entry.labels,recipeParametersSha256:entry.template?.parametersSha256,inputs:value.inputs,registryRevision:value.templateRegistry?.revision||null,registryBindings:entry.registryBindings||[]};
   sources=[entry.evidence];operations=[entry.operation];identity={component:entry.component,from:entry.from,to:entry.to};
   limits=['candidate recipe only; template domain checks do not prove live producer dependencies',...(value.runtimePrerequisites||[])];
  }else{
   conditions={sourceHashes:entry.sourceHashes,outputHashes:entry.outputHashes,requiredOutputs:entry.requiredOutputs,dependsOn:entry.dependsOn||[],fallbackPaths:entry.fallbackPaths||[],targetProfileHash:value.targetProfileHash,modelContract:value.modelContract};
   sources=[entry.evidence||{}];operations=unique((entry.operations||[]).map(o=>'legacy:'+o.op));if(!operations.length)operations=['legacy:empty-group'];identity={component:entry.id,from:null,to:value.targetProfileHash};
   limits=['legacy artwork hashes constrain applicability; not a universal artist-independent rule','source version and inverse conversion must not be inferred',...(value.unverified||[]),...(entry.unverified||[])];
  }
  const templates=operations.map(o=>template(o,impl));
  const declaredChain=kind==='chain'&&entry.template;
  if(kind==='chain'&&entry.conditions)conditions.recipe=intern('chain-recipe-conditions',entry.conditions);
  if(declaredChain){const d=entry.template,fringe=d.id==='fringe-choice-model-height-v1',reading=d.id==='conditional-selected-reading-path-v1',produced=d.id==='conditional-produced-identical-path-v1',back=d.id==='head-back-bound-sibling-v1',mask=d.id==='head-mask-source-branch-v1',head=d.id==='ordinary-head-source-data-v1',files=fringe?['tools/compile-fringe-path-family.cjs','tools/fringe-choice-domain.cjs','tools/compile-finite-path-family.cjs','tools/direct-layer-fields.cjs','tools/path-expressions.cjs','tools/renderer-protocol.cjs','tools/selected-layer-reading.cjs','tools/compile-produced-path-family.cjs','tools/source-contracts.cjs','src/version-contracts.js','vendor/pngjs/browser.js','vendor/acorn/acorn.js']:reading?['tools/compile-reading-path-family.cjs','tools/selected-layer-reading.cjs','tools/compile-produced-path-family.cjs','tools/conditional-option-producer.cjs','tools/direct-layer-fields.cjs','tools/path-expressions.cjs','tools/source-contracts.cjs','tools/renderer-protocol.cjs','src/version-contracts.js','vendor/pngjs/browser.js','vendor/acorn/acorn.js']:produced?['tools/compile-produced-path-family.cjs','tools/conditional-option-producer.cjs','tools/direct-layer-fields.cjs','tools/path-expressions.cjs','tools/source-contracts.cjs','tools/renderer-protocol.cjs','src/version-contracts.js','vendor/pngjs/browser.js','vendor/acorn/acorn.js']:back?['tools/compile-head-back-family.cjs','tools/bound-sibling-path.cjs','tools/clothing-records.cjs','tools/path-expressions.cjs','tools/layer-factories.cjs','tools/source-contracts.cjs','tools/renderer-protocol.cjs','vendor/acorn/acorn.js']:mask?['tools/compile-head-mask-family.cjs','tools/clothing-records.cjs','tools/path-expressions.cjs','tools/direct-layer-fields.cjs','tools/source-contracts.cjs','tools/renderer-protocol.cjs','vendor/acorn/acorn.js']:head?['tools/compile-head-path-family.cjs','tools/clothing-records.cjs','tools/layer-factories.cjs','tools/path-expressions.cjs','tools/source-contracts.cjs','vendor/acorn/acorn.js']:['tools/compile-finite-path-family.cjs','tools/path-expressions.cjs','tools/direct-layer-fields.cjs','tools/source-contracts.cjs','vendor/acorn/acorn.js'],dependencies=Object.fromEntries(files.map(k=>[k,impl[k]||null]));const known=['fringe-choice-model-height-v1','conditional-selected-reading-path-v1','conditional-produced-identical-path-v1','finite-source-data-path-v1','ordinary-head-source-data-v1','head-mask-source-branch-v1','head-back-bound-sibling-v1'].includes(d.id)&&d.version===1&&entry.operation==='preserve-layout';templates.push({id:d.id,executor:entry.operation,semanticVersion:d.version,definition:d,dependencies,revision:hash({definition:d,dependencies}),known,validation:'finite source/data recipe; independent image and full-pack evidence remain separate',inverse:'conditional byte-preservation; original backup remains separate'});if(d.implementationSha256!==impl[files[0]])problems.push('template-implementation-mismatch');}

  if(templateKind)for(const t of templates){const files={'label-template':['tools/label-templates.cjs','tools/compile-label-templates.cjs'],'normalized-tail-template':['tools/normalized-tail.cjs','tools/compile-normalized-tail.cjs'],'migration-alias-template':['tools/migration-alias.cjs','tools/compile-migration-alias.cjs']}[kind];t.executor=t.id;t.id=entry.template?.id;t.semanticVersion=entry.template?.version;t.definition=entry.template;Object.assign(t.dependencies,Object.fromEntries([...files,'tools/template-registry.cjs'].map(k=>[k,impl[k]||null])));t.revision=hash({definition:t.definition,dependencies:t.dependencies});t.validation='version-and-implementation-bound; synthetic and independent evidence remain separate';if(entry.template?.implementationSha256!==impl[files[0]])problems.push('template-implementation-mismatch');}
  if(templateKind&&entry.consumerTemplate){const t=entry.consumerTemplate,dependencies=Object.fromEntries(['tools/mask-extension.cjs','tools/renderer-protocol.cjs','tools/compile-label-templates.cjs','tools/template-registry.cjs'].map(k=>[k,impl[k]||null]));templates.push({id:t.id,semanticVersion:t.version,definition:t,dependencies,revision:hash({definition:t,dependencies}),known:t.id==='optional-static-mask-extension'&&t.version===1,validation:'syntactic mask addition only; native rendering and active dependency bytes unverified',inverse:'artwork bytes preserved; target-native mask behavior follows destination version'});if(t.implementationSha256!==impl['tools/mask-extension.cjs'])problems.push('mask-template-implementation-mismatch');}
  if(templates.some(t=>!t.known||Object.values(t.dependencies).some(v=>!v)))problems.push('template-definition-unavailable');
  const definition={family:kind,catalogId:value.id,rule:entry,identity,conditions,sources:sources.map(s=>intern('source-evidence',s))};
  const revision=hash(definition),executionRevision=hash({revision,templates});
  return {key:hash({catalogId:value.id,ruleId:entry.id,executionRevision}),catalogId:value.id,ruleId:entry.id||null,revision,executionRevision,kind,identity,definition,templates,limitations:limits,gaps:[...(templateKind||declaredChain?[]:['historical-template-version-not-declared']),...(templateKind&&!value.templateRegistry?['template-registry-binding-missing']:[]),'template-validation-evidence-not-bound','complete-static-verifier-pending','independent-runtime-verifier-pending','full-pack-evidence-not-bound'],problems:unique(problems),origins:[{label:input.label,role:input.role,artifact:input.sha256,pointer:'/'+(kind==='chain'?'edges':templateKind?'recipes':'groups')+'/'+index,claimedStatus:entry.grade||entry.status||value.status||null}],evidence:{static:[],runtime:[],fullPack:[]},levels:{candidate:problems.length?'invalid':'registered',static:'missing',runtime:'missing',fullPack:'missing'},highestScopedLevel:'candidate',defaultAdmission:'unchanged-not-authorized-by-audit'};
 })};
}
function collect(inputs,impl,existing){
 const audit=existing||{records:[],imports:[],errors:[],evidence:[],objects:{},implementation:impl};
 const records=new Map(audit.records.map(r=>[r.key,r])),imports=audit.imports,errors=audit.errors;
 for(const input of inputs){
  try{const result=register(input,impl,audit.objects);imports.push({label:input.label,role:input.role,artifact:input.sha256,kind:result.kind,entries:result.records.length,issues:result.issues});
   for(const row of result.records){const prior=records.get(row.key);if(prior){prior.origins.push(...row.origins);prior.problems=unique([...prior.problems,...row.problems]);if(prior.problems.length)prior.levels.candidate='invalid';}else records.set(row.key,row);}
  }catch(e){errors.push({label:input.label,artifact:input.sha256,error:String(e.message)});}
 }
 audit.records=[...records.values()];return audit;
}
function attachStatic(audit,catalogSha,receipt){
 // Only the CLI's completed source replay creates this receipt. A manifest label cannot.
 if(receipt.status!=='source-replay-equal'||receipt.catalogSha256!==catalogSha||receipt.implementationRevision!==hash(audit.implementation))throw Error('static-receipt-binding-mismatch');
 const id=hash(receipt);audit.evidence.push({id,type:'source-replay',...receipt});
 for(const row of audit.records)if(row.kind==='chain'&&!row.problems.length&&row.origins.some(o=>o.artifact===catalogSha)){
  row.evidence.static.push(id);row.levels.static='source-replay-equal-not-promoted';
 }
}
function attachRuntimeClaims(audit,{report,reportSha256,label,catalog,artifactSha256,harness,buildSha256,witnessSha256}){
 const problems=[];
 if(report.catalogSha256!==artifactSha256)problems.push('catalog-bytes-mismatch');
 if(!harness||hash(harness)!==report.harnessSha256)problems.push('harness-bytes-mismatch');
 if(!buildSha256||buildSha256!==report.buildSha256)problems.push('build-bytes-mismatch');
 if(!witnessSha256||witnessSha256!==report.witnessToolSha256)problems.push('witness-bytes-mismatch');
 // This adapter imports historical observations. It cannot authenticate a report or
 // prove that a supplied script used an independent oracle merely from a hash.
 let graph;try{graph=V.create(catalog);}catch{problems.push('catalog-invalid');}
 const refs=[],targets=[];
 for(const [ti,t]of (Array.isArray(report.targets)?report.targets:[]).entries()){
  const targetIssues=[];
  if(t.status!=='passed-controlled-scope'||!t.receipt?.ok||t.receipt.version!==t.version||t.receipt.issues?.length||!Array.isArray(t.errors)||t.errors.length)targetIssues.push('target-or-host-receipt-not-passed');
  const controls=Array.isArray(t.controls)?t.controls:[];if(!controls.length)targetIssues.push('no-controls');
  let invalid=0;
  for(const [ci,c]of controls.entries()){
   let steps=[];
   try{if(!graph||c.to!==t.version||c.status!=='passed'||!(c.visible>0)||!c.inputLayout||!c.stateKey||!c.roleKey||!c.artHash)throw Error('control-incomplete');steps=graph.route(c.from,c.to,c.component);if(steps.length!==c.steps)throw Error('route-mismatch');}catch{invalid++;continue;}
   refs.push({pointer:'/targets/'+ti+'/controls/'+ci,component:c.component,from:c.from,to:c.to,route:steps.map(s=>({edgeId:s.edgeId,from:s.from,to:s.to,reverse:s.reverse})),inputLayout:c.inputLayout,roleKey:c.roleKey,stateKey:c.stateKey,seed:c.seed,scale:c.scale,kind:c.kind||'compiled-state',frameIndex:c.frameIndex??null,artHash:c.artHash,outputHash:c.sha256});
  }
  if(invalid)targetIssues.push('invalid-controls:'+invalid);targets.push({version:t.version,issues:targetIssues,controls:controls.length});
 }
 if(report.status!=='passed-controlled-source-contracts'||!targets.length)problems.push('unsupported-or-incomplete-report');
 if(targets.some(t=>t.issues.length))problems.push('target-controls-incomplete');
 const evidence={type:'historical-runtime-observations',label,reportSha256,catalogSha256:artifactSha256,harnessSha256:report.harnessSha256,buildSha256:report.buildSha256,witnessToolSha256:report.witnessToolSha256,scope:report.scope||null,integrity:problems.length?'mismatch':'linked',problems,targets,observations:refs,independentOracleVerified:false,status:'requires-independent-verifier',limit:'hash linkage is not source authentication; route participation is not standalone edge verification'};
 const id=hash(evidence);audit.evidence.push({id,...evidence});
 const edgeIds=new Set(refs.flatMap(r=>r.route.map(s=>s.edgeId)));
 for(const row of audit.records)if(row.origins.some(o=>o.artifact===artifactSha256)&&edgeIds.has(row.ruleId)){
  row.evidence.runtime.push(id);row.levels.runtime=problems.length?'evidence-mismatch':'historical-observations-linked-not-promoted';
 }
 return evidence;
}
function attachFreshNative(audit,catalogSha256,report,label){
 const verifier=report?.kind==='fresh-native-alias-observations'?require('./native-alias-verifier.cjs'):report?.kind==='fresh-native-tail-observations'?require('./native-tail-verifier.cjs'):report?.kind==='fresh-native-label-observations'?require('./native-label-verifier.cjs'):null;
 if(!verifier||!verifier.isFresh(report)||report.status!=='passed-scoped-native-observations'||report.candidateSha256!==catalogSha256)throw Error('fresh-native-execution-required');
 for(const [file,digest]of Object.entries(report.implementation))if(audit.implementation[file]!==digest)throw Error('fresh-native-implementation-mismatch:'+file);
 const selected=audit.records.filter(r=>r.origins.some(o=>o.artifact===catalogSha256));
 if(!selected.length||selected.some(r=>r.problems.length))throw Error('fresh-native-catalog-invalid');
 const ids=new Set(selected.map(r=>r.ruleId)),scopes=[];
 for(const target of report.targets){
  if(target.status!=='passed-scoped-native-observations'||target.hostReceipt.status!=='completed-host-observation'||target.hostReceipt.errors.length||!target.result.restored)throw Error('fresh-native-host-incomplete');
  for(const control of target.result.controls){
   if(control.route.some(s=>!ids.has(s.edgeId)))throw Error('fresh-native-route-not-in-catalog');
   scopes.push({version:target.version,...control,host:{archiveSha256:target.hostReceipt.archiveSha256,htmlSha256:target.hostReceipt.htmlSha256,buildSha256:target.hostReceipt.buildSha256},coverage:'whole recorded route in this exact case/state; no standalone edge or untested-domain promotion'});
  }
 }
 if(!scopes.length)throw Error('fresh-native-empty-scopes');
 const evidence={type:'fresh-independent-native-scopes',label,catalogSha256,implementation:report.implementation,scopes,producerBindings:report.targets.map(t=>({version:t.version,producer:t.producer||null,originalHelper:t.originalHelper||null})),producerObservations:report.targets.flatMap(t=>(t.result.producerControls||[]).map(c=>({version:t.version,...c}))),guardObservations:report.targets.flatMap(t=>t.result.guards.map(g=>({version:t.version,...g}))),limitations:[report.scope,'complete static verification and full widget lifecycle remain missing',report.kind==='fresh-native-alias-observations'?'hairFix=0 may not migrate; actual target producer must be checked again':'pain boundary states are bounded witnesses; actual target producer must be checked again','full-pack evidence and default admission are unchanged']},id=hash(evidence);
 audit.evidence.push({id,...evidence});
 for(const row of selected){const applicable=scopes.filter(s=>s.route.some(e=>e.edgeId===row.ruleId));if(!applicable.length)continue;row.evidence.runtime.push(id);row.levels.runtime='independent-native-scopes-verified';row.gaps=row.gaps.map(g=>g==='independent-runtime-verifier-pending'?'runtime-scope-coverage-incomplete':g);row.runtimeVerifiedScopes=applicable.map(s=>({evidence:id,caseId:s.caseId,version:s.version,state:s.state,route:s.route,scope:s.coverage}));}
 return evidence;
}
function attachFreshFilterData(audit,catalogSha256,report,label){
 const verifier=require('./native-filter-data-verifier.cjs');if(!verifier.isFresh(report)||report.kind!=='fresh-native-filter-data-observations'||report.status!=='passed-scoped-native-data-observations')throw Error('fresh-filter-data-execution-required');
 for(const [file,digest]of Object.entries(report.implementation))if(audit.implementation[file]!==digest)throw Error('fresh-filter-data-implementation-mismatch:'+file);
 const selected=audit.records.filter(r=>r.origins.some(o=>o.artifact===catalogSha256));if(!selected.length||selected.some(r=>r.problems.length))throw Error('fresh-filter-data-context-catalog-invalid');
 const scopes=[];for(const target of report.targets){if(target.status!=='passed-scoped-native-data-observations'||target.hostReceipt.status!=='completed-host-observation'||target.hostReceipt.errors.length||target.hostReceipt.buildSha256!==report.buildSha256)throw Error('fresh-filter-data-host-incomplete');require('./native-filter-data-verifier.cjs').checkData(target.result,target.projection.functions.emptyLayerFilter.expected);
  if(report.producerChecks===true){if(!target.producerProjection||!target.result.producerData)throw Error('fresh-filter-producer-observation-required');require('./colour-map-contract.cjs').checkObservations(target.result.producerData,target.producerProjection);}
  scopes.push({version:target.version,host:{archiveSha256:target.hostReceipt.archiveSha256,htmlSha256:target.hostReceipt.htmlSha256,buildSha256:target.hostReceipt.buildSha256},projection:target.projection,liveSourceHashes:target.liveSourceHashes,scalarControls:target.result.controls,cloneControls:target.result.clones,plainCloneControls:target.result.plainClones,plainCloneContract:target.plainCloneContract,producerProjection:target.producerProjection||null,producerData:target.result.producerData||null,factory:target.result.factory,gradient:target.result.gradient,stateScope:target.result.stateScope,coverage:'recorded auxiliary data cases only; not image, route or complete clone proof'});
 }
 if(!scopes.length)throw Error('fresh-filter-data-empty-scopes');const evidence={type:'fresh-independent-auxiliary-data-scopes',label,catalogSha256,catalogAssociation:'supporting context only; no per-rule level inheritance',implementation:report.implementation,scopes,limitations:[report.scope,'source closure and live data provenance remain conditional','no image/full-pack grade promotion or default admission change']},id=hash(evidence);audit.evidence.push({id,...evidence});return evidence;
}
function attachFreshBaseIdentity(audit,catalogSha256,report,label){
 const verifier=require('./base-identity.cjs');if(!verifier.isFresh(report)||report.kind!=='fresh-base-identity-static-scopes'||report.status!=='passed-scoped-base-identity-static'||report.candidateSha256!==catalogSha256)throw Error('fresh-base-identity-execution-required');
 if(audit.evidence.some(e=>e.type==='fresh-base-identity-static-scopes'&&e.catalogSha256===catalogSha256))throw Error('base-identity-catalog-already-verified; combine requested pairs into one run');
 for(const [file,digest]of Object.entries(report.implementation))if(audit.implementation[file]!==digest)throw Error('fresh-base-identity-implementation-mismatch:'+file);
 const selected=audit.records.filter(r=>r.origins.some(o=>o.artifact===catalogSha256));if(!selected.length||selected.some(r=>r.kind!=='chain'||r.problems.length)||report.sourceReplay?.catalogSha256!==catalogSha256||report.sourceReplay.compilerSummary.edges!==selected.length)throw Error('fresh-base-identity-catalog-mismatch');
 const byId=new Map(selected.map(r=>[r.ruleId,r])),families=new Map(report.templateFamilies.map(f=>[f.id,f])),seen=new Set();
 for(const proof of report.proofs){const row=byId.get(proof.ruleId),from=audit.objects[row?.definition.conditions.from]?.value,to=audit.objects[row?.definition.conditions.to]?.value,family=families.get(proof.templateFamily),slot=from&&Object.values(from.slots)[0];
  if(!row||seen.has(proof.ruleId)||hash(row.definition.rule)!==proof.edgeSha256||row.identity.component!==proof.component||row.identity.from!==proof.from||row.identity.to!==proof.to||!verifier.equivalentContracts(from,to)||hash(from)!==proof.contractSha256||hash(to)!==proof.targetContractSha256||verifier.compareContracts(from,to).mode!==proof.contractComparison||hash(verifier.compareContracts(from,to).contract)!==proof.comparisonContractSha256||canonical(proof.consumerRoleOrder)!==canonical({from:from.roles.map(r=>r.id),to:to.roles.map(r=>r.id)})||Object.keys(from.slots).length!==1||slot.path!==proof.originalAsset.path||['width','height','format','animated'].some(k=>slot[k]!==proof.originalAsset[k])||proof.originalAsset.status!=='decoded'||proof.preconditions.length!==3)throw Error('fresh-base-identity-rule-scope-mismatch');seen.add(proof.ruleId);
  if(!family||family.template.id!=='same-base-identity-preserve-layout'||family.template.version!==2||family.template.contractComparison!=='exact-or-unique-consumer-role-set-v1'||family.controls.length<2||new Set(family.controls.map(c=>c.seed)).size<2||family.controls.some(c=>c.inputSha256!==c.forwardSha256||c.inputSha256!==c.reverseSha256||c.backupRestored!==true||c.unknownFileAndEmptyDirectoryPreserved!==true)||Object.entries(family.template.executorBindings).some(([k,v])=>audit.implementation[k]!==v))throw Error('fresh-base-identity-template-scope-mismatch');
  if(proof.originalAsset.nativeReference){const ref=proof.originalAsset.nativeReference,receipt=report.nativeOriginalReferenceReceipt;if(!require('./native-png-reference.cjs').isFresh(ref)||ref.status!=='passed-native-source-png-reference'||ref.original.sha256!==proof.originalAsset.sha256||ref.primary.width!==slot.width||ref.primary.height!==slot.height||ref.renderedPixelsEqual!==true||ref.originalBytesUnchanged!==true||ref.opaqueTrailer.preserved!==true||!(ref.opaqueTrailer.bytes>0)||receipt?.status!=='completed-recorded-source-png-references'||receipt.pageErrors||!ref.id.startsWith(receipt.nonce+'-')||proof.originalAsset.referencePolicy!=='native-original-primary-with-opaque-trailer'||Object.entries(ref.implementation).some(([k,v])=>audit.implementation[k]!==v))throw Error('fresh-original-png-reference-required');}
  else if(proof.originalAsset.referencePolicy!=='strict-original-png')throw Error('base-identity-original-reference-policy-unreviewed');
 }
 const evidence={type:'fresh-base-identity-static-scopes',label,catalogSha256,implementation:report.implementation,baseSnapshotReport:report.baseSnapshotReport,sourceReplay:report.sourceReplay,catalogReplayedRecords:selected.length,scopes:report.proofs,templateFamilies:report.templateFamilies,gaps:report.gaps,imageGaps:report.imageGaps,nativeOriginalReferenceReceipt:report.nativeOriginalReferenceReceipt||null,summary:report.summary,scope:'conditional original base protocol only; excluded embedded mods and live input/host predicates remain unverified; source-image reference observations do not prove applied gameplay rendering, full-pack or execution admission',defaultAdmissionChanged:false},id=hash(evidence);audit.evidence.push({id,...evidence});
 for(const row of selected){row.evidence.static.push(id);row.levels.static='source-replay-equal-not-promoted';}
 for(const proof of report.proofs){const row=byId.get(proof.ruleId);row.levels.static='scoped-base-identity-static-proven';row.highestScopedLevel='static-proven';row.staticVerifiedScopes=[{evidence:id,...proof,template:families.get(proof.templateFamily).template}];row.gaps=row.gaps.filter(g=>!['historical-template-version-not-declared','template-validation-evidence-not-bound','complete-static-verifier-pending'].includes(g));row.gaps.push('live-base-protocol-and-input-preconditions-unverified');}
 return evidence;
}
function summarize(audit){
 const active=rows=>rows.filter(r=>r.origins.some(o=>o.role!=='historical'));
 const count=rows=>({records:rows.length,invalid:rows.filter(r=>r.problems.length).length,levels:Object.fromEntries(LEVELS.map(l=>[l,rows.filter(r=>r.highestScopedLevel===l).length])),sourceReplayEqual:rows.filter(r=>r.levels.static==='source-replay-equal-not-promoted').length,historicalRuntimeLinked:rows.filter(r=>r.levels.runtime==='historical-observations-linked-not-promoted').length});
 const matrix=new Map();for(const r of active(audit.records)){
  const k=canonical([r.kind,r.identity.from,r.identity.to]);if(!matrix.has(k))matrix.set(k,[]);matrix.get(k).push(r);
 }
 return {schemaVersion:1,scope:'source and scoped native evidence audit; no rule activation or full game acceptance',total:count(audit.records),active:count(active(audit.records)),inputEntries:audit.imports.reduce((n,i)=>n+i.entries,0),catalogs:audit.imports.length,importFailures:audit.errors.filter(e=>!e.stage).length,evidenceFailures:audit.errors.filter(e=>e.stage).length,evidenceMismatches:audit.evidence.filter(e=>e.integrity==='mismatch').length,matrix:[...matrix].map(([k,rows])=>({identity:JSON.parse(k),...count(rows)})),staticPromotionImplemented:false,runtimePromotionImplemented:false,fullPackPromotionImplemented:false,defaultAdmissionChanged:false};
}
function readArtifact(file){
 const stat=fs.lstatSync(file);if(!stat.isFile()||stat.isSymbolicLink())throw Error('input-must-be-regular-file');const bytes=fs.readFileSync(file);return {file:path.resolve(file),bytes,sha256:hash(bytes)};
}
function compare(previous,current){
 const before=new Map(previous.map(r=>[r.key,r])),after=new Map(current.map(r=>[r.key,r]));
 return {scope:'exact rule and implementation revisions; no evidence inheritance',introduced:[...after.keys()].filter(k=>!before.has(k)),absent:[...before.keys()].filter(k=>!after.has(k)),sameRevision:[...after.keys()].filter(k=>before.has(k)).length};
}
function main(manifestFile,output,nativeRuns=[],staticRuns=[]){
 const auditor=readArtifact(__filename),manifestArtifact=readArtifact(manifestFile),manifest=JSON.parse(manifestArtifact.bytes),base=path.dirname(manifestArtifact.file),root=path.resolve(__dirname,'..');
 if(manifest.schemaVersion!==1||!Array.isArray(manifest.catalogs)||!manifest.catalogs.length)throw Error('invalid-audit-manifest');
 if(fs.existsSync(output))throw Error('output-already-exists');
 const resolve=p=>{if(typeof p!=='string'||!p)throw Error('missing-input-path');return path.resolve(base,p);};
 const ledger=[{kind:'auditor',path:auditor.file,sha256:auditor.sha256},{kind:'manifest',path:manifestArtifact.file,sha256:manifestArtifact.sha256}],inputs=[],readErrors=[],labels=new Set(),impl=implementations(root);
 for(const [n,sha256]of Object.entries(impl))ledger.push({kind:'implementation',path:path.join(root,n),sha256});
 const audit=collect([],impl);
 for(const spec of manifest.catalogs){
  let artifact;
  try{if(!spec.label||labels.has(spec.label))throw Error('duplicate-or-empty-catalog-label');labels.add(spec.label);if(!['default','legacy-certified','candidate','historical'].includes(spec.role))throw Error('invalid-catalog-role');artifact=readArtifact(resolve(spec.path));ledger.push({kind:'catalog',label:spec.label,path:artifact.file,sha256:artifact.sha256});const input={label:spec.label,role:spec.role,sha256:artifact.sha256,file:artifact.file};inputs.push(input);collect([{...input,value:JSON.parse(artifact.bytes)}],impl,audit);console.error(JSON.stringify({phase:'catalog-audit',label:spec.label,uniqueRevisions:audit.records.length}));}
  catch(e){readErrors.push({label:spec.label,artifact:artifact?.sha256||null,error:String(e.message)});}
 }
 audit.errors.push(...readErrors);
 const addArtifact=(file,kind)=>{const a=readArtifact(resolve(file));ledger.push({kind,path:a.file,sha256:a.sha256});return a;};
 for(const spec of manifest.filterProducerDiagnostics||[]){
  try{if(spec.adapter!=='filter-producers')throw Error('unsupported-fixed-filter-producer-adapter');const source=addArtifact(spec.sourceIndex,'filter-producer-source-index'),index=JSON.parse(source.bytes),sourceRoot=path.dirname(source.file),rows=[];
   if(!Array.isArray(index.versions)||!index.versions.length||new Set(index.versions.map(v=>v.id)).size!==index.versions.length)throw Error('filter-producer-index-invalid');
   for(const version of index.versions){const modules=version.modules.filter(m=>m.sourcePath==='game/04-Variables/colours.js');if(modules.length!==1)throw Error('filter-producer-module-not-unique');const m=modules[0];if(typeof m.file!=='string'||path.isAbsolute(m.file)||m.file.split(/[\\/]/).includes('..'))throw Error('filter-producer-reference-unsafe');const file=path.resolve(sourceRoot,m.file);if(!file.startsWith(sourceRoot+path.sep))throw Error('filter-producer-reference-unsafe');const module=addArtifact(file,'filter-producer-source-module');if(module.sha256!==m.sha256||module.bytes.toString('utf8').length!==m.length)throw Error('filter-producer-integrity-mismatch');rows.push({version:version.id,archiveSha256:version.archiveSha256||null,sourcePath:m.sourcePath,moduleSha256:module.sha256,result:require('./filter-producers.cjs').extract(module.bytes.toString('utf8'))});}
   const evidence={type:'fresh-static-filter-producer-inventory',label:spec.label,sourceIndexSha256:source.sha256,rows,implementation:Object.fromEntries(['tools/filter-producers.cjs','tools/plain-data.cjs','tools/filter-data.cjs','tools/source-contracts.cjs','vendor/acorn/acorn.js'].map(k=>[k,impl[k]])),scope:'literal initializer provenance and data domains only; subsequent mutations, helper effects, live values and custom producers remain unknown',sourceClosureProven:false,runtimeValuesProven:false,defaultAdmissionChanged:false};audit.evidence.push({id:hash(evidence),...evidence});
  }catch(e){audit.errors.push({stage:'filter-producers',label:spec.label,error:String(e.message)});}
 }
 for(const spec of manifest.helperEffectDiagnostics||[]){
  try{if(spec.adapter!=='helper-effects')throw Error('unsupported-fixed-helper-adapter');const source=addArtifact(spec.sourceIndex,'helper-source-index'),index=JSON.parse(source.bytes),sourceRoot=path.dirname(source.file),rows=[];
   if(!Array.isArray(index.versions)||!index.versions.length||new Set(index.versions.map(v=>v.id)).size!==index.versions.length)throw Error('helper-source-index-invalid');
   for(const version of index.versions){const modules=version.modules.filter(m=>m.sourcePath==='game/04-Variables/canvasmodel-main.js');if(modules.length!==1)throw Error('helper-main-module-not-unique');const m=modules[0];if(typeof m.file!=='string'||path.isAbsolute(m.file)||m.file.split(/[\\/]/).includes('..'))throw Error('helper-module-reference-unsafe');const file=path.resolve(sourceRoot,m.file);if(!file.startsWith(sourceRoot+path.sep))throw Error('helper-module-reference-unsafe');const module=addArtifact(file,'helper-source-module');if(module.sha256!==m.sha256||module.bytes.toString('utf8').length!==m.length)throw Error('helper-source-integrity-mismatch');rows.push({version:version.id,archiveSha256:version.archiveSha256||null,sourcePath:m.sourcePath,moduleSha256:module.sha256,result:require('./helper-effects.cjs').analyzeModule(module.bytes.toString('utf8'),{fields:spec.fields,helpers:spec.helpers})});}
   const evidence={type:'fresh-static-helper-footprint-diagnostics',label:spec.label,sourceIndexSha256:source.sha256,fields:spec.fields,rows,implementation:{'tools/helper-effects.cjs':impl['tools/helper-effects.cjs'],'tools/option-effects.cjs':impl['tools/option-effects.cjs']},scope:'source-bound direct effects and call locations only; no complete closure, model selection, live binding or rule grade proof',sourceClosureProven:false,defaultAdmissionChanged:false};audit.evidence.push({id:hash(evidence),...evidence});
  }catch(e){audit.errors.push({stage:'helper-effects',label:spec.label,error:String(e.message)});}
 }
 if(manifest.sourceReplay){
  const spec=manifest.sourceReplay;
  try{
   const source=addArtifact(spec.sourceIndex,'source-index'),chain=addArtifact(spec.auditChain,'asset-chain'),target=inputs.find(i=>i.label===spec.catalogLabel);if(!target)throw Error('replay-catalog-not-found');
   const index=JSON.parse(source.bytes),sourceRoot=path.dirname(source.file),assetRoot=path.dirname(chain.file);
   const below=(root,n)=>{const p=path.resolve(root,n);if(!p.startsWith(root+path.sep))throw Error('unsafe-replay-input');return p;};
   for(const v of index.versions){for(const m of v.modules)addArtifact(below(sourceRoot,m.file),'source-module');addArtifact(below(assetRoot,v.id+'.manifest.json'),'asset-manifest');}
   addArtifact(path.join(assetRoot,'image-features.json'),'asset-features');
   const compiler=require('./certify-source.cjs'),result=compiler.compile({sourceIndex:source.file,auditChain:chain.file});
   if(canonical(result.catalog)!==canonical(JSON.parse(fs.readFileSync(target.file))))throw Error('replayed-catalog-differs');
   // Replay checks modules and manifests; feature bytes are recorded, not newly
   // derived from original PNGs here. Reproducibility is not static certification.
   attachStatic(audit,target.sha256,{status:'source-replay-equal',catalogSha256:target.sha256,implementationRevision:hash(impl),sourceIndexSha256:source.sha256,auditChainSha256:chain.sha256,replayInputDigest:hash(ledger.filter(x=>['source-module','asset-manifest','asset-features'].includes(x.kind)).map(x=>[x.kind,x.path,x.sha256])),compilerSummary:result.summary,scope:'source candidate reproducibility only; no promotion until full static verifier checks provenance and feature/template evidence'});
  }catch(e){audit.errors.push({stage:'source-replay',error:String(e.message)});}
 }
 for(const spec of manifest.runtimeReports||[]){
  try{
   const a=addArtifact(spec.path,'runtime-report'),h=addArtifact(spec.harness,'runtime-harness'),b=addArtifact(spec.build,'runtime-build'),w=addArtifact(spec.witness,'runtime-witness'),catalog=inputs.find(i=>i.label===spec.catalogLabel);if(!catalog)throw Error('runtime-catalog-not-found');
   attachRuntimeClaims(audit,{report:JSON.parse(a.bytes),reportSha256:a.sha256,label:spec.label,catalog:JSON.parse(fs.readFileSync(catalog.file)),artifactSha256:catalog.sha256,harness:h.bytes,buildSha256:b.sha256,witnessSha256:w.sha256});
  }catch(e){audit.errors.push({stage:'runtime-import',label:spec.label,error:String(e.message)});}
 }
 if((manifest.staticVerifications||[]).length!==staticRuns.length)throw Error('static-verifications-require-fixed-async-runner');
 for(const run of staticRuns){ledger.push({kind:'static-manifest',path:run.manifestPath,sha256:run.manifestSha256});try{if(run.error)throw Error(run.error);const catalog=inputs.find(i=>i.label===run.catalogLabel);if(!catalog)throw Error('static-catalog-not-found');if(run.adapter!=='base-identity')throw Error('unsupported-fixed-static-adapter');attachFreshBaseIdentity(audit,catalog.sha256,run.report,run.label);for(const f of run.report.inputLedger)ledger.push({...f,kind:'static-input:'+f.kind});}catch(e){audit.errors.push({stage:'fresh-static',label:run.label,error:String(e.message)});}}
 if((manifest.nativeVerifications||[]).length!==nativeRuns.length)throw Error('native-verifications-require-fixed-async-runner');
 for(const run of nativeRuns){ledger.push({kind:'native-manifest',path:run.manifestPath,sha256:run.manifestSha256});try{if(run.error)throw Error(run.error);const catalog=inputs.find(i=>i.label===run.catalogLabel);if(!catalog)throw Error('native-catalog-not-found');if(run.adapter==='consumer-protocol')attachFreshConsumerProtocol(audit,catalog.sha256,run.report,run.label);else if(run.adapter==='filter-data')attachFreshFilterData(audit,catalog.sha256,run.report,run.label);else attachFreshNative(audit,catalog.sha256,run.report,run.label);for(const f of run.report.inputLedger)ledger.push({...f,kind:'native-input:'+f.kind});}catch(e){audit.errors.push({stage:'fresh-native',label:run.label,error:String(e.message)});}}
 let delta=null;if(manifest.previousRules){const a=addArtifact(manifest.previousRules,'previous-audit-rules');const previous=JSON.parse(a.bytes);if(!Array.isArray(previous))throw Error('invalid-previous-audit');delta=compare(previous,audit.records);}
 // All inputs stay read-only. Reject unstable inputs before publishing a result.
 for(const a of ledger)if(hash(fs.readFileSync(a.path))!==a.sha256)throw Error('input-changed-during-audit:'+a.kind);
 audit.summary=summarize(audit);audit.inputLedger=ledger;audit.manifestSha256=manifestArtifact.sha256;
 audit.summary.freshNativeRuns=audit.evidence.filter(e=>e.type==='fresh-independent-native-scopes').length;audit.summary.freshNativeControls=audit.evidence.filter(e=>e.type==='fresh-independent-native-scopes').reduce((n,e)=>n+e.scopes.length,0);audit.summary.freshNativeVisibleControls=audit.evidence.filter(e=>e.type==='fresh-independent-native-scopes').reduce((n,e)=>n+e.scopes.filter(s=>s.visibility==='visible').length,0);audit.summary.freshNativeOccludedControls=audit.evidence.filter(e=>e.type==='fresh-independent-native-scopes').reduce((n,e)=>n+e.scopes.filter(s=>s.visibility==='occluded-native-mask').length,0);
 audit.summary.auditorSha256=auditor.sha256;audit.summary.manifestSha256=manifestArtifact.sha256;audit.summary.declaredCatalogs=manifest.catalogs.length;
 const auxiliary=audit.evidence.filter(e=>e.type==='fresh-independent-auxiliary-data-scopes');audit.summary.freshAuxiliaryRuns=auxiliary.length;audit.summary.freshAuxiliaryScalarControls=auxiliary.reduce((n,e)=>n+e.scopes.reduce((n,s)=>n+s.scalarControls.length,0),0);audit.summary.freshAuxiliaryCloneControls=auxiliary.reduce((n,e)=>n+e.scopes.reduce((n,s)=>n+s.cloneControls.length,0),0);audit.summary.freshAuxiliaryPlainCloneControls=auxiliary.reduce((n,e)=>n+e.scopes.reduce((n,s)=>n+s.plainCloneControls.length,0),0);audit.summary.freshAuxiliaryProducerControls=auxiliary.reduce((n,e)=>n+e.scopes.reduce((n,s)=>n+(s.producerData?.controls.length||0),0),0);audit.summary.freshAuxiliaryProducerExtraKeys=auxiliary.reduce((n,e)=>n+e.scopes.reduce((n,s)=>n+(s.producerData?.maps.reduce((v,m)=>v+m.extraKeys.length,0)||0),0),0);audit.summary.freshAuxiliaryGradientCounterexamples=auxiliary.reduce((n,e)=>n+e.scopes.length,0);
 const helper=audit.evidence.filter(e=>e.type==='fresh-static-helper-footprint-diagnostics');audit.summary.helperEffectVersions=helper.reduce((n,e)=>n+e.rows.length,0);audit.summary.helperEffectFunctions=helper.reduce((n,e)=>n+e.rows.reduce((n,r)=>n+r.result.contracts.length,0),0);audit.summary.helperEffectCalls=helper.reduce((n,e)=>n+e.rows.reduce((n,r)=>n+r.result.links.length,0),0);
 const producers=audit.evidence.filter(e=>e.type==='fresh-static-filter-producer-inventory').flatMap(e=>e.rows);audit.summary.filterProducerVersions=producers.length;for(const [key,field]of Object.entries({filterProducerEntries:'entries',filterProducerPlainEntries:'plain',filterProducerScalarEntries:'scalar',filterProducerSyntaxGaps:'gaps',filterProducerUnclassifiedAssignments:'unclassifiedAssignments'}))audit.summary[key]=producers.reduce((n,r)=>n+r.result.summary[field],0);
 const identities=audit.evidence.filter(e=>e.type==='fresh-base-identity-static-scopes');audit.summary.freshBaseIdentityStaticRuns=identities.length;audit.summary.freshBaseIdentityStaticRules=identities.reduce((n,e)=>n+e.scopes.length,0);audit.summary.freshBaseIdentitySourceReplayedRules=identities.reduce((n,e)=>n+e.catalogReplayedRecords,0);audit.summary.freshBaseIdentitySyntheticControls=identities.reduce((n,e)=>n+e.summary.syntheticControls,0);audit.summary.freshBaseIdentityOriginalPngGaps=identities.reduce((n,e)=>n+e.imageGaps.length,0);audit.summary.staticPromotionImplemented=audit.summary.freshBaseIdentityStaticRules>0;audit.summary.staticPromotionScope=audit.summary.staticPromotionImplemented?'same-original-base-identity-only; runtime/mod/input conditions unverified':'none in this audit';
 audit.summary.freshBaseIdentitySourceNativePngReferences=identities.reduce((n,e)=>n+(e.summary.nativeOriginalPngReferences||0),0);
 const protocols=audit.evidence.filter(e=>e.type==='fresh-native-consumer-protocol-observations');audit.summary.freshConsumerProtocolRuns=protocols.length;for(const [key,field]of Object.entries({freshConsumerProtocolVersions:'versions',freshConsumerProtocolMatchedVersions:'matchedVersions',freshConsumerProtocolComponentChecks:'componentChecks',freshConsumerProtocolIssues:'protocolIssues'}))audit.summary[key]=protocols.reduce((n,e)=>n+e.summary[field],0);
 fs.mkdirSync(output,{recursive:false});
 for(const [name,value]of Object.entries({rules:audit.records,objects:audit.objects,evidence:audit.evidence,imports:audit.imports,errors:audit.errors,implementation:audit.implementation,'input-ledger':ledger,delta,summary:audit.summary}))writeJSON(path.join(output,name+'.json'),value);
 fs.writeFileSync(path.join(output,'REPORT.md'),renderReport(audit),{flag:'wx'});
 console.log(JSON.stringify(audit.summary));return audit;
}
function renderReport(audit){
 const s=audit.summary,lines=['# 统一规则审计结果','','本报告记录清册与限定范围证据，不是规则执行准入或完整游戏验收。',
  '',`目录：${s.catalogs}/${s.declaredCatalogs}；输入条目：${s.inputEntries}；历史修订：${s.total.records}；当前规则：${s.active.records}。`,
  `目录导入错误：${s.importFailures}；证据处理错误：${s.evidenceFailures}；证据不匹配：${s.evidenceMismatches}；当前结构异常：${s.active.invalid}。`,
  '',`当前源码候选重放一致：${s.active.sourceReplayEqual}；关联历史运行观察的参与路线规则：${s.active.historicalRuntimeLinked}。`,
  '重放一致仅说明候选可复现；历史运行观察关联不证明独立参考或每条中间边。固定验证器的新鲜执行另列精确scope；全域四级晋级未完成，未晋级也不反推旧验证全部失败。',
  `本次相同本体静态范围：${s.freshBaseIdentityStaticRules||0}条连接；实际重放${s.freshBaseIdentitySourceReplayedRules||0}条、${s.freshBaseIdentitySyntheticControls||0}项合成字节控制、${s.freshBaseIdentityOriginalPngGaps||0}项原PNG缺口。只证明所列本体/契约的字节保留；排除的活动mod、实际输入/宿主条件仍未验证，不代表默认放行。`,
  `原包PNG浏览器参考：${s.freshBaseIdentitySourceNativePngReferences||0}项完整原字节与主流尺寸/像素对照；保留尾随字节，不扩大玩家输入默认解析政策，也不计为游戏应用像素或完整包通过。`,
  `本次固定原生验证：${s.freshNativeRuns||0}次运行，${s.freshNativeControls||0}项独立像素对照；不按路线参与次数扩大为单边证明或完整包验收。`,
  `本次辅助数据验证：${s.freshAuxiliaryRuns||0}次运行、${s.freshAuxiliaryScalarControls||0}项标量合并、${s.freshAuxiliaryCloneControls||0}项原有有界clone、${s.freshAuxiliaryPlainCloneControls||0}项条件普通数据clone、${s.freshAuxiliaryProducerControls||0}项内置字典数据及${s.freshAuxiliaryProducerExtraKeys||0}个未覆盖额外map键和${s.freshAuxiliaryGradientCounterexamples||0}项梯度反例；不计入图片规则运行等级。`,
  `filter字面量来源：${s.filterProducerVersions||0}构建、${s.filterProducerEntries||0}项；其中${s.filterProducerPlainEntries||0}项处于普通数据条件域、${s.filterProducerScalarEntries||0}项处于标量merge域，${s.filterProducerSyntaxGaps||0}项语法缺口、${s.filterProducerUnclassifiedAssignments||0}项未分类赋值；不证明后续写入、自定义输入或整个生产过程。`,
  `辅助函数静态定位：${s.helperEffectVersions||0}构建、${s.helperEffectFunctions||0}源函数、${s.helperEffectCalls||0}调用；仅为直接效果，不代表完整闭包或规则晋级。`,
  '', '| 类型/源版本 | 目标版本 | 当前规则 | 重放一致 | 历史观察关联 |','|---|---|---:|---:|---:|'];
 for(const m of s.matrix)lines.push(`| ${m.identity[0]} / ${m.identity[1]||'未声明'} | ${m.identity[2]} | ${m.records} | ${m.sourceReplayEqual} | ${m.historicalRuntimeLinked} |`);
 lines.push('',`消费者协议观察：${s.freshConsumerProtocolVersions||0}个原版宿主、${s.freshConsumerProtocolComponentChecks||0}组件检查、${s.freshConsumerProtocolIssues||0}协议问题；只核对当前初始化检查点的源模块及实际消费者函数/几何，不是图片像素、加载优先级、后续状态或规则准入证明。`);
 lines.push('','规则、模板快照、条件、来源、历史声明及未补证据见rules.json与objects.json；原始定位见input-ledger.json。默认准入未变。',`审计程序SHA-256：${s.auditorSha256}`,'');return lines.join('\n');
}
function writeJSON(file,value){const fd=fs.openSync(file,'wx');try{if(Array.isArray(value)){fs.writeSync(fd,'[\n');value.forEach((v,i)=>fs.writeSync(fd,(i?',\n':'')+JSON.stringify(v)));fs.writeSync(fd,'\n]\n');}else if(value&&typeof value==='object'){fs.writeSync(fd,'{\n');Object.entries(value).forEach(([k,v],i)=>fs.writeSync(fd,(i?',\n':'')+JSON.stringify(k)+':'+JSON.stringify(v)));fs.writeSync(fd,'\n}\n');}else fs.writeSync(fd,JSON.stringify(value));}finally{fs.closeSync(fd);}}
function attachFreshConsumerProtocol(audit,catalogSha256,report,label){
 const P=require('./native-consumer-protocol.cjs');
 if(!P.isFresh(report)||report.kind!=='fresh-native-consumer-protocol-observations'||report.status!=='completed-consumer-protocol-observations')throw Error('fresh-consumer-protocol-execution-required');
 if(report.candidateSha256!==catalogSha256||report.defaultAdmissionChanged!==false||report.targets.length!==report.observations.length||report.summary.versions!==report.targets.length||Object.entries(report.implementation).some(([k,v])=>audit.implementation[k]!==v))throw Error('fresh-consumer-protocol-binding-mismatch');
 const selected=audit.records.filter(r=>r.origins.some(o=>o.artifact===catalogSha256));if(!selected.length||selected.some(r=>r.kind!=='chain'||r.problems.length))throw Error('fresh-consumer-protocol-catalog-mismatch');
 audit.evidence.push({type:report.kind,label,catalogArtifact:catalogSha256,buildSha256:report.buildSha256,checkpoint:report.checkpoint,scope:report.scope,targets:report.targets,observations:report.observations,summary:report.summary,implementation:report.implementation});
 return audit; // No rule evidence level or execution admission changes.
}
async function mainWithNative(manifestFile,output){
 const bytes=fs.readFileSync(manifestFile),manifest=JSON.parse(bytes),base=path.dirname(path.resolve(manifestFile)),runs=[],statics=[];
 if(fs.existsSync(output))throw Error('output-already-exists');
 const staticLabels=(manifest.staticVerifications||[]).map(s=>s.catalogLabel);if(new Set(staticLabels).size!==staticLabels.length)throw Error('duplicate-static-catalog-request; combine pairs into one run');
 for(const [i,spec]of (manifest.staticVerifications||[]).entries()){
  const manifestPath=path.resolve(base,spec.manifest),raw=fs.readFileSync(manifestPath),entry={label:spec.label,catalogLabel:spec.catalogLabel,adapter:spec.adapter,manifestPath,manifestSha256:hash(raw)};
  try{if(spec.adapter!=='base-identity')throw Error('unsupported-fixed-static-adapter');entry.report=await require('./base-identity.cjs').verify(manifestPath,spec.output?path.resolve(base,spec.output):output+'-static-'+i);}catch(e){entry.error=String(e.message);}statics.push(entry);
 }
 for(const [i,spec]of (manifest.nativeVerifications||[]).entries()){
  const manifestPath=path.resolve(base,spec.manifest),raw=fs.readFileSync(manifestPath),input=JSON.parse(raw),root=path.dirname(manifestPath),entry={label:spec.label,catalogLabel:spec.catalogLabel,adapter:spec.adapter||'alias',manifestPath,manifestSha256:hash(raw)};
  for(const key of ['bundle','sourceIndex','migrationIndex','catalogFile','consumerAuditFile','assetChain','scanConfig','build','playwright','sourceRoot','selectorIndex','sourceReportsFile'])if(input[key])input[key]=path.resolve(root,input[key]);
  try{const adapter=spec.adapter==='consumer-protocol'?'./native-consumer-protocol.cjs':spec.adapter===undefined||spec.adapter==='alias'?'./native-alias-verifier.cjs':spec.adapter==='normalized-tail'?'./native-tail-verifier.cjs':spec.adapter==='finite-label'?'./native-label-verifier.cjs':spec.adapter==='filter-data'?'./native-filter-data-verifier.cjs':null;if(!adapter)throw Error('unsupported-fixed-native-adapter');entry.report=await require(adapter).verify(input,spec.output?path.resolve(base,spec.output):output+'-native-'+i);}catch(e){entry.error=String(e.message);}
  runs.push(entry);
 }
 if(hash(fs.readFileSync(manifestFile))!==hash(bytes))throw Error('audit-manifest-changed');
 return main(manifestFile,output,runs,statics);
}
module.exports={hash,canonical,implementations,register,collect,attachStatic,attachRuntimeClaims,attachFreshNative,attachFreshFilterData,attachFreshBaseIdentity,attachFreshConsumerProtocol,summarize,compare,main,mainWithNative};
if(require.main===module){const args=process.argv.slice(2);if(args.length!==4||args[0]!=='--manifest'||args[2]!=='--output')throw Error('Usage: --manifest inputs.json --output new-directory');mainWithNative(path.resolve(args[1]),path.resolve(args[3])).then(a=>{if(a.summary.importFailures||a.summary.evidenceFailures||a.summary.evidenceMismatches||a.summary.active.invalid)process.exitCode=2;}).catch(e=>{console.error(e);process.exitCode=1;});}
