/* Compile a verified selector/layout template; input game source is never evaluated. */
'use strict';
const fs=require('fs'),path=require('path'),cp=require('child_process'),assert=require('assert/strict'),A=require('../vendor/acorn/acorn.js'),S=require('./source-contracts.cjs'),H=require('./native-host.cjs'),E=require('../src/engine.js'),V=require('../src/version-chain.js'),C=require('../src/version-contracts.js'),P=require('../src/application-policy.js'),codec=E.pngCodec(require('../vendor/pngjs/browser.js').PNG);
const json=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,'')),normalize=s=>s.replace(/\r\n?/g,'\n').trim();
const implementationFiles=['src/application-policy.js','src/manager.js','src/workspace.js','src/delivery-plan.js','src/delivery-catalogs.js','src/workflow.js','src/result-selection.js','src/result-export.js','src/engine.js','src/version-chain.js','src/version-contracts.js','tools/compile-application-policy.cjs','tools/policy_source.py','tools/source-contracts.cjs','tools/frame-contracts.cjs','tools/native-host.cjs','tools/build.py','vendor/acorn/acorn.js','vendor/pngjs/browser.js'];
const implementations=()=>Object.fromEntries(implementationFiles.map(file=>[file,S.hash(fs.readFileSync(path.join(__dirname,'..',file)))]));
function walk(node,fn){if(!node||typeof node!=='object')return;fn(node);for(const [k,v]of Object.entries(node))if(!['start','end','raw','loc'].includes(k)&&v&&typeof v==='object')Array.isArray(v)?v.forEach(x=>walk(x,fn)):walk(v,fn);}
function selector(source,row,expected,truthy){
 const found=[];walk(A.parse(source,{ecmaVersion:2025}),n=>{if(n.type==='Property'&&['FunctionExpression','ArrowFunctionExpression'].includes(n.value?.type)&&S.hash(normalize(source.slice(n.method?n.start:n.value.start,n.method?n.end:n.value.end)))===row.functionSourceHash)found.push(n.value);});
 if(found.length!==1)throw Error('selector-definition-ambiguous');const fn=found[0],statements=fn.body.body;
 if(fn.params.length!==1||fn.params[0].type!=='Identifier'||fn.params[0].name!=='options'||statements?.length!==1||statements[0].type!=='ReturnStatement')throw Error('unsupported-selector-body');
 const expr=statements[0].argument,test=expr?.test;if(expr?.type!=='ConditionalExpression'||test?.type!=='MemberExpression'||test.computed||test.optional||test.object.type!=='Identifier'||test.object.name!=='options'||test.property.name!=='mannequin')throw Error('unsupported-selector-condition');
 const selected=truthy?expr.consequent:expr.alternate;if(selected?.type!=='Literal'||selected.value!==expected)throw Error('selector-path-mismatch');
 if(!row.sourceReviewEligible||!row.geometryStatic||row.purity.reasons.length||Object.entries({width:256,height:256,frames:2,scale:true}).some(([k,v])=>row.layerGeometry[k]!==v))throw Error('selector-protocol-unverified');
 return {template:'literal-boolean-selector-v1',consumer:row.id,functionHash:row.functionSourceHash,condition:'options.mannequin',truthy,path:expected,geometry:row.layerGeometry};
}
function analyzeVersion(version,indexFile){
 const consumers=[],sources=new Map(),modules=[];
 for(const m of version.modules){const file=path.resolve(path.dirname(indexFile),m.file);if(!file.startsWith(path.dirname(indexFile)+path.sep))throw Error('unsafe-source-index-reference');const text=fs.readFileSync(file,'utf8');if(S.hash(text)!==m.sha256)throw Error('source-module-mismatch');const report=S.analyze(text,m);consumers.push(...report.consumers);sources.set(m.sourcePath,text);modules.push(m);}
 const ids=new Set();for(const r of consumers){if(ids.has(r.id))throw Error('duplicate-consumer-definition');ids.add(r.id);}return {consumers,sources,modules};
}
async function proveSource(version,cfg,indexFile,catalog,schema){
 if(version.archiveSha256!==cfg.archiveSha256)throw Error('source-archive-index-mismatch');const game=await H.original(cfg.archive,{archiveSha256:version.archiveSha256,htmlSha256:version.buildArtifactSha256});
 const parsed=cp.spawnSync(process.env.DBM_POLICY_PYTHON||'python',['-B',path.join(__dirname,'policy_source.py')],{input:game.bytes,maxBuffer:4*1024*1024});if(parsed.status!==0)throw Error('source-html-parser-failed:'+String(parsed.stderr));const html=JSON.parse(String(parsed.stdout));
 if(html.userScriptSha256!==version.userScriptSha256||html.userScriptLength!==version.userScriptLength||html.modules.length!==version.modules.length)throw Error('source-html-index-mismatch');
 for(const m of version.modules){const actual=html.modules.find(a=>a.sourcePath===m.sourcePath);if(!actual||actual.sha256!==m.sha256||actual.characters!==m.length)throw Error('source-html-module-mismatch:'+m.sourcePath);}
 const analysis=analyzeVersion(version,indexFile),component=catalog.components[0],slots=component.contracts[schema].slots,witnesses=[],references=[];
 for(const [slotId,slot]of Object.entries(slots)){
  const consumer=slotId==='mannequin-body'?'main.base.srcfn':'main.basehead.srcfn',row=analysis.consumers.find(c=>c.id===consumer);if(!row)throw Error('required-selector-missing');witnesses.push(selector(analysis.sources.get(row.sourcePath),row,slot.path,slotId!=='head'));
  const entry=game.zip.file(slot.path);if(!entry)throw Error('source-reference-missing:'+slot.path);const bytes=await entry.async('uint8array'),dimensions=C.inspectPNG(bytes,codec);if(dimensions.width!==slot.width||dimensions.height!==slot.height||dimensions.animated)throw Error('source-reference-layout');references.push({slot:slotId,path:slot.path,sha256:S.hash(Buffer.from(bytes)),...dimensions});
 }
 return {analysis,evidence:{schema,build:version.id,archiveSHA256:version.archiveSha256,htmlSHA256:version.buildArtifactSha256,userScriptSHA256:version.userScriptSha256,witnesses,references}};
}
function targetCatalog(version,analysis,catalog,schema){
 const components=[],paths=Object.entries(catalog.components[0].contracts[schema].slots);
 for(const [id,slot]of paths){
  const matched=analysis.consumers.filter(r=>r.patterns.some(p=>S.mayMatchPattern(p,slot.path)));if(!matched.length||matched.some(r=>!r.sourceReviewEligible||!r.geometryStatic))throw Error('unverified-shared-consumer:'+slot.path);
  const roles=matched.map(r=>({id:r.id,model:r.model,layer:r.layer,field:r.field,geometry:r.geometry,layerGeometry:r.layerGeometry,functionHashes:r.functionHashes,modelFunctionHashes:r.modelFunctionHashes,helpers:{}}));
  if(roles.some(r=>Object.entries({width:256,height:256,frames:2,scale:true}).some(([k,v])=>r.layerGeometry[k]!==v)))throw Error('incompatible-shared-consumer-layout');
  components.push({id,contracts:{[schema]:{slots:{asset:slot},roles}}});
 }
 const used=new Set(analysis.consumers.filter(r=>components.some(c=>c.contracts[schema].roles.some(role=>role.id===r.id))).map(r=>r.sourcePath));
 const modules=version.modules.filter(m=>used.has(m.sourcePath)||/\/(?:renderer|(?:\d+-)?canvasmodel(?:-data|-utils|-animations)?|(?:\d+-)?multi-canvasmodel)\.js$/.test(m.sourcePath)).map(m=>({sourcePath:m.sourcePath,sha256:m.sha256,length:m.length,allowAppend:false}));
 return {id:'application-consumers-'+version.id,versions:[schema],components,hosts:{[schema]:{modules}}};
}
async function compile(spec,output){
 if(fs.existsSync(output))throw Error('application-policy-output-exists');const index=json(spec.sourceIndex),config=json(spec.scanConfig),catalog=json(spec.catalogFile);V.validate(catalog);if(catalog.components.length!==1)throw Error('selector-template-requires-one-component');
 const built=await require('../vendor/jszip/jszip.min.js').loadAsync(fs.readFileSync(spec.build)),boot=JSON.parse(await built.file('boot.json').async('string'));
 for(const file of [...boot.scriptFileList_inject_early,...boot.scriptFileList]){const current=path.join(__dirname,'../src',file);if(fs.existsSync(current)&&!Buffer.from(await built.file(file).async('uint8array')).equals(fs.readFileSync(current)))throw Error('compiled-host-source-drift:'+file);}
 fs.mkdirSync(output);const implementation=implementations(),sources=[],byId=new Map(),targetVersion=catalog.versions.at(-1);
 for(const schema of catalog.versions){const version=index.versions.findLast(v=>v.id.startsWith('v'+schema+'-'));if(!version)throw Error('schema-source-build-missing');const cfg=config.versions.find(v=>v.id===version.id);if(!cfg)throw Error('source-archive-not-configured');const result=await proveSource(version,cfg,spec.sourceIndex,catalog,schema);sources.push(result.evidence);byId.set(version.id,result.analysis);}
 const targets=[];
 for(const id of spec.targets){
  const version=index.versions.find(v=>v.id===id),cfg=config.versions.find(v=>v.id===id);if(!version||!cfg||!id.startsWith('v'+targetVersion+'-'))throw Error('unsupported-policy-target');
  const analysis=byId.get(id)||(await proveSource(version,cfg,spec.sourceIndex,catalog,targetVersion)).analysis,consumerCatalog=targetCatalog(version,analysis,catalog,targetVersion),dir=path.join(output,'h'+targets.length);
  const run=await H.withHost({archive:cfg.archive,archiveSha256:version.archiveSha256,htmlSha256:version.buildArtifactSha256,build:spec.build,playwright:spec.playwright,output:dir},async page=>{
   const inspect=async()=>page.evaluate(async({consumerCatalog,targetVersion})=>{const c=await DBMVersionContracts.verify({catalog:consumerCatalog,version:targetVersion});if(!c.ok)throw Error(c.issues.join(';'));return {protocol:await DBMApplicationPolicy.observe({Renderer,CanvasModel}),profile:await DBMProfiles.match(),contracts:c};},{consumerCatalog,targetVersion});
   const cold=await inspect();await H.startGame(page,true);const active=await inspect();if(cold.protocol.hash!==active.protocol.hash)throw Error('protocol-changes-at-game-start');return active;
  });
  if(run.result.profile.status!=='matched'||run.result.profile.version!==targetVersion)throw Error('target-profile-unverified');targets.push({version:targetVersion,build:id,archiveSHA256:version.archiveSha256,htmlSHA256:version.buildArtifactSha256,profileHash:run.result.profile.rendererProfileHash,protocolHash:run.result.protocol.hash,consumerCatalog});
 }
 assert.deepEqual(implementations(),implementation,'policy implementation changed during compilation');
 const policy={schemaVersion:1,id:'body-head-byte-preserving-v1',policyRevision:2,partialSelection:{template:'independent-static-slots-v1',requiresExplicitSelection:true},template:'byte-preserving-slot-map',templateVersion:1,implementation,catalogId:catalog.id,catalogHash:await E.hash(JSON.stringify(catalog)),components:[{id:catalog.components[0].id,versions:catalog.versions}],sources,targets,usagePolicy:{id:'warn-and-deliver-v1',unknown:'allow-with-warning',incompatible:'block-affected-items'},scope:'Historical evidence for head and mannequin exact-size static PNG; explicit partial independent image-slot selection permitted; existing source schemas; bytes unchanged; all discovered target consumers and frozen live protocol; no whole beauty guarantee'};
 await P.validate(policy,catalog,{implementationHashes:implementation});fs.writeFileSync(path.join(output,'policy.json'),JSON.stringify(policy,null,2));return {policy,policyHash:await E.hash(JSON.stringify(policy)),sources:sources.length,targets:targets.length};
}
module.exports={selector,analyzeVersion,targetCatalog,compile,implementationFiles};
if(require.main===module){const [input,output]=process.argv.slice(2);if(!input||!output)throw Error('Usage: compile-application-policy.cjs spec.json new-output');compile(json(path.resolve(input)),path.resolve(output)).then(r=>console.log(JSON.stringify({status:'compiled-scoped-policy',policyHash:r.policyHash,sources:r.sources,targets:r.targets}))).catch(e=>{console.error(e);process.exitCode=1;});}
