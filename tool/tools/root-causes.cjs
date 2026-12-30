/* Diagnostic attribution and impact ranking. No source evaluation or rule promotion. */
'use strict';
const fs=require('fs'),path=require('path');
const A=require('./rule-audit.cjs'),S=require('./source-contracts.cjs'),V=require('../src/version-chain.js');
const B=require('./beauty-inventory.cjs');
const hash=A.hash,unique=a=>[...new Set(a)].sort(),count=a=>unique(a).length;
function safeModule(root,name){const file=path.resolve(root,name);if(!file.startsWith(path.resolve(root)+path.sep))throw Error('unsafe-module-reference');return file;}
function indexVersion(id,reports){
 const rows=new Map(),helpers=new Map();
 for(const report of reports){for(const r of report.consumers){if(!rows.has(r.id))rows.set(r.id,[]);rows.get(r.id).push(r);}for(const h of report.helpers)helpers.set(h.name,h);}
 return {id,rows,helpers};
}
function helperShape(row,version){return unique(row.purity.calls||[]).map(name=>{const h=version.helpers.get(name);return {name,logicHash:h?.logicHash||null,sourceHash:h?.sourceHash||null,reasons:h?.purity?.reasons||[],calls:h?.purity?.calls||[]};});}
function sourceWitness(row,version){
 return {consumer:row.id,model:row.model,layer:row.layer,field:row.field,sourcePath:row.sourcePath,sourceSha256:row.sourceSha256,functionSourceHash:row.functionSourceHash,logicHash:row.functionLogicHash,layerLogicHash:row.layerLogicHash,geometry:row.geometry,layerGeometry:row.layerGeometry,modelFunctions:row.modelFunctionHashes,patterns:row.patterns,purity:row.purity,dependencies:helperShape(row,version)};
}
function expressionShape(row,version){
 const helpers=helperShape(row,version).map(({sourceHash,...r})=>r);
 return {logic:row.functionLogicHash,layer:row.layerLogicHash,geometry:row.geometry,layerGeometry:row.layerGeometry,modelFunctions:row.modelFunctionHashes,purity:row.purity,helpers};
}
function helperCompatible(left,right,a,b){
 const calls=unique([...(left.purity.calls||[]),...(right.purity.calls||[])]);
 return calls.every(n=>{const x=a.helpers.get(n),y=b.helpers.get(n);return x&&y&&x.logicHash===y.logicHash&&!x.purity.reasons.length&&!y.purity.reasons.length&&!x.purity.calls.length&&!y.purity.calls.length;});
}
function attribute(d,a,b){
 if(!a)return [];
 const pairs=[];
 if(d.consumer){
  for(const l of a.rows.get(d.consumer)||[]){const rights=b?.rows.get(d.consumer)||[];if(rights.length)for(const r of rights)pairs.push({left:l,right:r});else pairs.push({left:l,right:null});}
 }else if(d.path&&b){
  for(const [id,ls]of a.rows){if(ls.length!==1)continue;const rs=b.rows.get(id);if(rs?.length!==1)continue;const l=ls[0],r=rs[0];if(!S.matchConsumers(l,r).compatible||!helperCompatible(l,r,a,b))continue;
   for(const pattern of l.patterns){const binding=S.matchPattern(pattern,d.path);if(!binding)continue;const options=S.optionBindings(pattern,binding);if(S.visibility(l,options,a.helpers)===false||S.pathReachability(l,pattern,options,a.helpers)===false)continue;
    try{if(S.renderPattern(r.patterns[pattern.index],binding)!==(d.expected||d.targetPath||d.path))continue;}catch{continue;}
    pairs.push({left:l,right:r,pattern:pattern.index,binding});
   }
  }
 }
 return pairs;
}
function changeKind(d){
 if(d.reason==='target-asset-missing')return 'target-path-unresolved';
 if(d.reason==='infeasible-consumer-binding')return 'binding-rejected-by-static-guard';
 if(d.reason==='layout-or-animation-needs-converter'){
  if(!d.before||!d.after)return 'geometry-unresolved';
  if(d.before.nativeFrames!==d.after.nativeFrames)return 'frame-count-transition-candidate';
  if((d.before.trailingWidth||0)!==(d.after.trailingWidth||0))return 'tail-width-transition-candidate';
  return 'sampling-layout-transition-candidate';
 }
 if(d.reason==='renderer-semantics-unverified')return 'renderer-or-shared-consumer-proof-gap';
 return 'consumer-analysis-gap';
}
function verifyExclusion(d,pairs,version){
 if(d.reason!=='infeasible-consumer-binding')return null;
 const matches=[];
 for(const {left}of pairs)for(const pattern of left.patterns){const binding=S.matchPattern(pattern,d.path||'');if(!binding)continue;const options=S.optionBindings(pattern,binding);matches.push({consumer:left.id,pattern:pattern.index,visibility:S.visibility(left,options,version.helpers),reachability:S.pathReachability(left,pattern,options,version.helpers)});}
 return {status:matches.length&&matches.every(m=>m.visibility===false||m.reachability===false)?'recomputed-exclusion':'reported-only',matches};
}
function routeGaps(catalog,beauties,targets){
 const graph=V.create(catalog),cases=[];
 for(const pack of beauties){
  const identified=graph.identify(pack.files.map(f=>({path:f.path,dimensions:f.dimensions})));const components=identified.components.filter(c=>c.paths.length);
  for(const item of components)for(const to of targets){
   const routes=item.candidates.map(from=>{try{return {from,steps:graph.route(from,to,item.component),available:true};}catch(e){return {from,available:false,reason:String(e.message)};}});
   cases.push({id:hash([pack.label,item.component,to]),pack:pack.label,component:item.component,target:to,sourceCandidates:item.candidates,status:!routes.length?'source-version-unresolved':routes.every(r=>!r.available)?'no-route-for-identified-candidates':'some-catalog-route-exists',routes,paths:item.paths,scope:'catalog graph only; source candidates are not confirmed historical versions; no pixel or game-state proof'});
  }
 }
 return cases;
}
function overlaps(d,pairs,beauties,versions){
 const out=[];
 for(const pack of beauties)for(const file of pack.files){
  let relation=d.path===file.path?'source-path':null;
  if(!relation&&d.consumer){
   const a=versions.get(d.version||d.source);
   if(a&&pairs.some(({left})=>left.patterns.some(pattern=>{
    if(!S.mayMatchPattern(pattern,file.path))return false;
    const binding=S.matchPattern(pattern,file.path);if(!binding)return true;
    const options=S.optionBindings(pattern,binding);return S.visibility(left,options,a.helpers)!==false&&S.pathReachability(left,pattern,options,a.helpers)!==false;
   })))relation='consumer-envelope';
  }
  if(!relation&&(d.expected===file.path||d.targetPath===file.path))relation='target-path-only';
  if(relation)out.push({pack:pack.label,path:file.path,relation,conditionsVerified:false});
 }
 return out;
}
function analyze({pending,versions,catalog,beauties=[],targetVersions=[]}){
 if(!Array.isArray(pending))throw Error('pending-must-be-array');
 if(new Set(beauties.map(p=>p.label)).size!==beauties.length)throw Error('duplicate-beauty-label');
 if(targetVersions.some(v=>!catalog.versions.includes(v)))throw Error('unknown-planning-target');
 const graphGaps=routeGaps(catalog,beauties,targetVersions),componentMap=new Map(catalog.components.map(c=>[c.id,c])),witnesses={},diagnostics=[],byDiagnostic=new Map(),groups=new Map();
 for(const [i,d]of pending.entries()){
  const fingerprint=hash(d);if(byDiagnostic.has(fingerprint)){byDiagnostic.get(fingerprint).occurrences.push('/'+i);continue;}
  const a=versions.get(d.version||d.source),b=d.target?versions.get(d.target):null,pairs=attribute(d,a,b),candidateFamilies=[],refs=[];
  for(const pair of pairs){
   const left=sourceWitness(pair.left,a),lid=hash(left);witnesses[lid]=left;let rid=null;
   if(pair.right){const right=sourceWitness(pair.right,b);rid=hash(right);witnesses[rid]=right;}
   const shape={left:expressionShape(pair.left,a),right:pair.right?expressionShape(pair.right,b):null};
   candidateFamilies.push(hash(shape));refs.push({left:lid,right:rid,pattern:pair.pattern??null,binding:pair.binding||null});
  }
  const families=unique(candidateFamilies),reason=typeof d.reason==='string'?d.reason:'unknown',exclusionVerification=verifyExclusion(d,pairs,a),kind=exclusionVerification?.status==='reported-only'?'exclusion-proof-unresolved':changeKind(d);
  // Without source attribution, only identical diagnostics deduplicate; unrelated
  // unknowns never merge just because they share an error name or directory.
  const rootSignature={kind,reasons:reason.split(',').sort(),families,layout:kind.includes('transition')||kind==='renderer-or-shared-consumer-proof-gap'?{before:d.before||null,after:d.after||null}:null,unattributed:families.length?null:fingerprint};
  const groupId=hash(rootSignature),scope={source:d.source||d.version||null,target:d.target||null};
  const intersections=overlaps(d,pairs,beauties,versions);
  const relatedGaps=graphGaps.filter(g=>{
   if(kind==='binding-rejected-by-static-guard'||g.status!=='no-route-for-identified-candidates'||!scope.target||!g.sourceCandidates.includes(scope.source)||!intersections.some(x=>x.relation==='source-path'&&x.pack===g.pack&&g.paths.includes(x.path)))return false;
   const component=componentMap.get(g.component),slots=Object.values(component?.contracts[scope.source]?.slots||{});
   if(!slots.some(s=>s.path===d.path))return false;
   const a=catalog.versions.indexOf(scope.source),b=catalog.versions.indexOf(scope.target),goal=catalog.versions.indexOf(g.target);
   if(a<0||b<0||goal<0||(b>a?goal<b:goal>b))return false;
   // Do not blame this diagnostic for a different missing step later in a route.
   return !catalog.edges.some(e=>e.component===g.component&&(e.from===scope.source&&e.to===scope.target||e.to===scope.source&&e.from===scope.target));
  }).map(g=>g.id);
  const row={id:fingerprint,original:d,occurrences:['/'+i],group:groupId,scope,kind,exclusionVerification,attribution:!families.length?'unattributed':families.length===1?'one-expression-family':'multiple-expression-families',sourceCandidates:refs,beautyIntersections:intersections,catalogRouteGaps:relatedGaps};
  byDiagnostic.set(fingerprint,row);diagnostics.push(row);
  if(!groups.has(groupId))groups.set(groupId,{id:groupId,signature:rootSignature,diagnostics:[],sourceWitnesses:[],rootCauseProven:false,workClass:kind==='binding-rejected-by-static-guard'?'expected-exclusion':'adaptation-research',action:kind==='binding-rejected-by-static-guard'?'retain the compiler rejection and its source trace; this record does not establish an adaptation blocker':'research shared expression/dependency or sampling mode; do not generate an executable rule from this grouping'});
  const group=groups.get(groupId);group.diagnostics.push(row.id);group.sourceWitnesses.push(...refs.flatMap(x=>[x.left,x.right].filter(Boolean)));
 }
 const queue=[];
 for(const group of groups.values()){
  const rows=group.diagnostics.map(id=>byDiagnostic.get(id)),hits=rows.flatMap(r=>r.beautyIntersections),direct=hits.filter(x=>x.relation==='source-path'),other=hits.filter(x=>x.relation!=='source-path');
  const impacts={catalogRouteGaps:count(rows.flatMap(r=>r.catalogRouteGaps)),directBeautyFiles:count(direct.map(x=>x.pack+'\0'+x.path)),otherPotentialBeautyFiles:count(other.map(x=>x.pack+'\0'+x.path)),beautyPacks:count(hits.map(x=>x.pack)),independentSourcePaths:count(rows.map(r=>r.original.path).filter(Boolean)),consumerBindings:count(group.sourceWitnesses),versionScopes:count(rows.map(r=>A.canonical(r.scope)))};
  group.sourceWitnesses=unique(group.sourceWitnesses);group.impact=impacts;group.uniqueDiagnostics=rows.length;group.occurrences=rows.reduce((n,r)=>n+r.occurrences.length,0);group.scopes=[...new Map(rows.map(r=>[A.canonical(r.scope),r.scope])).values()];
  group.priorityTuple=[group.workClass==='expected-exclusion'?0:1,...Object.values(impacts)];group.priorityExplanation='descending: research before expected exclusions, missing graph routes linked to source-path overlaps, direct beauty files, other possible files, packs, independent source paths, source bindings, version scopes; raw diagnostic count is not a rank key';
  queue.push(group);
 }
 queue.sort((a,b)=>{for(let i=0;i<a.priorityTuple.length;i++){const d=b.priorityTuple[i]-a.priorityTuple[i];if(d)return d;}return a.id.localeCompare(b.id,'en');});
 return {schemaVersion:1,scope:'source-attributed root-cause candidates and catalog/path impact; not runtime blockage proof or rule certification',diagnostics,groups:queue,witnesses,graphGaps,summary:{inputDiagnostics:pending.length,uniqueDiagnostics:diagnostics.length,duplicateOccurrences:pending.length-diagnostics.length,rootCandidateGroups:queue.length,researchCandidateGroups:queue.filter(g=>g.workClass==='adaptation-research').length,expectedExclusionGroups:queue.filter(g=>g.workClass==='expected-exclusion').length,expectedExclusionDiagnostics:diagnostics.filter(r=>r.kind==='binding-rejected-by-static-guard').length,unattributedDiagnostics:diagnostics.filter(r=>r.attribution==='unattributed').length,ambiguousFamilyDiagnostics:diagnostics.filter(r=>r.attribution==='multiple-expression-families').length,beautyPacks:beauties.length,beautyFiles:beauties.reduce((n,p)=>n+p.files.length,0),beautyInventoriesComplete:beauties.every(p=>p.inventoryComplete&&p.caseExactMappingSafe),diagnosticsWithBeautyOverlap:diagnostics.filter(r=>r.beautyIntersections.length).length,catalogRouteGapCases:graphGaps.filter(g=>g.status==='no-route-for-identified-candidates').length,planningTargets:targetVersions,sourceOrTargetHostDetected:false,newRules:0,gradePromotions:0}};
}
function main(manifestFile,output){
 if(fs.existsSync(output))throw Error('output-already-exists');
 const base=path.dirname(path.resolve(manifestFile)),ledger=[],sourceErrors=[];
 function read(file,kind){const absolute=path.resolve(base,file);if(!fs.lstatSync(absolute).isFile()||fs.lstatSync(absolute).isSymbolicLink())throw Error('input-must-be-regular-file');const bytes=fs.readFileSync(absolute);ledger.push({path:absolute,kind,sha256:hash(bytes)});return {bytes,path:absolute};}
 const toolFiles=['tools/root-causes.cjs','tools/beauty-inventory.cjs','tools/rule-audit.cjs','tools/source-contracts.cjs','tools/frame-contracts.cjs','src/version-chain.js','src/version-contracts.js','src/engine.js','vendor/acorn/acorn.js','vendor/pngjs/browser.js'];
 const implementation=Object.fromEntries(toolFiles.map(n=>{const file=path.resolve(__dirname,'..',n);return [n,hash(read(file,'implementation').bytes)];}));
 const manifest=JSON.parse(read(manifestFile,'manifest').bytes);if(manifest.schemaVersion!==1)throw Error('unknown-manifest-version');
 const pendingFile=read(manifest.pending,'pending'),catalogFile=read(manifest.catalog,'catalog'),indexFile=read(manifest.sourceIndex,'source-index');
 const pending=JSON.parse(pendingFile.bytes),catalog=JSON.parse(catalogFile.bytes),index=JSON.parse(indexFile.bytes),versions=new Map();V.validate(catalog);
 if(A.canonical(index.versions.map(v=>v.id))!==A.canonical(catalog.versions))throw Error('source-and-catalog-version-order-mismatch');
 for(const v of index.versions){const reports=[];
  for(const m of v.modules){const artifact=read(safeModule(path.dirname(indexFile.path),m.file),'source-module');if(hash(artifact.bytes)!==m.sha256)throw Error('module-integrity-mismatch');try{reports.push(S.analyze(artifact.bytes.toString('utf8'),m));}catch(e){sourceErrors.push({version:v.id,sourcePath:m.sourcePath,error:String(e.message)});}}
  versions.set(v.id,indexVersion(v.id,reports));console.error(JSON.stringify({phase:'source-index',version:v.id,consumers:versions.get(v.id).rows.size}));
 }
 for(const e of catalog.evidence||[]){const v=index.versions.find(v=>v.id===e.version),m=v?.modules.find(m=>m.sourcePath===e.source);if(!m||m.sha256!==e.sourceSha256||v.archiveSha256!==e.archiveSha256)throw Error('catalog-source-evidence-mismatch');}
 const beauties=(manifest.beauties||[]).map(spec=>B.scanBeauty(path.resolve(base,spec.root),{label:spec.label}));
 const result=analyze({pending,versions,catalog,beauties,targetVersions:manifest.targetVersions||[]});result.sourceErrors=sourceErrors;result.summary.sourceParseErrors=sourceErrors.length;result.summary.pendingSha256=hash(pendingFile.bytes);result.summary.catalogSha256=hash(catalogFile.bytes);
 result.implementation=implementation;
 for(const e of ledger)if(hash(fs.readFileSync(e.path))!==e.sha256)throw Error('input-changed-during-analysis');for(const b of beauties)B.verifyInventory(b);
 result.summary.inputLedgerDigest=hash(ledger);result.summary.implementationDigest=hash(result.implementation);
 fs.mkdirSync(output,{recursive:false});
 for(const [name,value]of Object.entries({...result,beauties, 'input-ledger':ledger}))fs.writeFileSync(path.join(output,name+'.json'),JSON.stringify(value,null,2),{flag:'wx'});
 fs.writeFileSync(path.join(output,'REPORT.md'),renderReport(result,beauties),{flag:'wx'});console.log(JSON.stringify(result.summary));return result;
}
function renderReport(result,beauties){
 const s=result.summary,lines=['# 源码根因候选与美化影响队列','','本报告不确认根因已被证明，也不代表真实游戏状态阻塞或规则放行。',`输入${s.inputDiagnostics}条；去重${s.uniqueDiagnostics}条；重复${s.duplicateOccurrences}次；根因候选组${s.rootCandidateGroups}；未归因${s.unattributedDiagnostics}条；多表达式家族歧义${s.ambiguousFamilyDiagnostics}条。`,
  `其中研究候选${s.researchCandidateGroups}组；正常静态排除${s.expectedExclusionDiagnostics}条/${s.expectedExclusionGroups}组，保留追溯但不当作适配阻塞。`,
  `美化${s.beautyPacks}份/${s.beautyFiles}文件；完整可读且无大小写冲突：${s.beautyInventoriesComplete}；规划目标：${s.planningTargets.join('、')}。目标是配置的分析范围，不是检测到的当前宿主。`,
  '', '研究队列与正常排除分开；排序考虑已识别候选范围内的目录路线缺口、实际源路径重叠、其他潜在重叠、包数及独立影响范围；诊断原始条数不参与排序。',
  '', '| 排序 | 模式候选 | 唯一诊断/原始次数 | 直接美化文件 | 其他潜在文件 | 关联目录路线缺口 | 归因状态 |','|---|---|---:|---:|---:|---:|---|'];
 result.groups.slice(0,20).forEach((g,i)=>{const attributed=g.signature.families.length;lines.push(`| ${i+1} | ${g.signature.kind} | ${g.uniqueDiagnostics}/${g.occurrences} | ${g.impact.directBeautyFiles} | ${g.impact.otherPotentialBeautyFiles} | ${g.impact.catalogRouteGaps} | ${!attributed?'未归因':attributed===1?'单表达式家族候选':'多家族歧义'} |`);});
 lines.push('','每条输入指针、完整原诊断、源码候选/依赖及包路径关系见diagnostics.json；候选队列与区间见groups.json；源码定位见witnesses.json；目录路线候选范围见graphGaps.json。');
 for(const b of beauties)lines.push(`\n${b.label}：${b.files.length}文件，读取问题${b.issues.length}，大小写冲突${b.caseCollisions.length}；原件未改。`);
 lines.push('','全部规则等级和默认准入未改变；未知、歧义、未读取或无法解码情况保留。','');return lines.join('\n');
}
module.exports={safeModule,indexVersion,attribute,changeKind,routeGaps,analyze,main};
if(require.main===module){const a=process.argv.slice(2);if(a.length!==4||a[0]!=='--manifest'||a[2]!=='--output')throw Error('Usage: --manifest inputs.json --output new-directory');main(path.resolve(a[1]),path.resolve(a[3]));}
