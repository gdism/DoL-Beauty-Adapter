/* Planning inventory only. No claim in an imported report grants execution permission. */
'use strict';
const HASH=/^[0-9a-f]{64}$/;
function assetPath(value){
 if(typeof value!=='string'||!value.startsWith('img/')||value.includes('\\')||value.split('/').some(p=>!p||p==='.'||p==='..')||value.includes('\0'))throw Error('unsafe-asset-path');
 return value;
}
function index(rows,label){
 if(!Array.isArray(rows))throw Error(label+'-rows-required');const result=new Map();
 for(const row of rows){assetPath(row.path);if(result.has(row.path))throw Error(label+'-duplicate-path');result.set(row.path,row);}
 return result;
}
function collisions(rows){const map=new Map();for(const row of rows){const key=row.path.toLowerCase();if(!map.has(key))map.set(key,[]);map.get(key).push(row.path);}return [...map.values()].filter(a=>a.length>1);}
function layout(a,b){
 if(!a||!b||a.format!=='PNG'||b.format!=='PNG'||a.animated||b.animated)return 'unresolved';
 return a.width===b.width&&a.height===b.height?'same-nominal-size':'different-nominal-size';
}
function classify({inventory,hypotheses,target,domains=[]}){
 if(!inventory||!target||typeof target.build!=='string')throw Error('classification-input-required');
 const source=index(inventory.files,'input'),prior=index(hypotheses?.rows,'hypotheses'),destination=index(target.files,'target');
 if(source.size!==prior.size)throw Error('hypotheses-input-set-changed');
 const sourceCollisions=collisions(inventory.files),targetCollisions=collisions(target.files);
 const collisionPaths=new Set([...sourceCollisions,...targetCollisions].flat());
 for(const row of source.values()){if(!HASH.test(row.sha256)||prior.get(row.path)?.sha256!==row.sha256)throw Error('hypotheses-input-hash-changed');}
 const rows=[];
 for(const file of source.values()){
  const historical=prior.get(file.path),candidates=historical.candidates||[];
  if(!Array.isArray(candidates)||candidates.some(c=>c.to!==target.build))throw Error('hypothesis-target-mismatch');
  for(const c of candidates)assetPath(c.targetPath);
  const allTargets=[...new Set(candidates.map(c=>c.targetPath))].sort();
  // Endpoint-backed hypotheses remain hypotheses: matching fixtures do not prove natural state transport.
  const endpointTargets=[...new Set(candidates.filter(c=>c.sourceOriginal?.present&&c.targetOriginal?.present&&destination.has(c.targetPath)).map(c=>c.targetPath))].sort();
  const direct=destination.get(file.path),domainMatches=[];
  for(const domain of domains){
   assetPath(domain.from);assetPath(domain.to);
   if(domain.from!==file.path||domain.targetBuild!==target.build)continue;
   if(file.inspection==='decoded-png'&&!file.dimensions?.animated&&file.dimensions?.width===domain.width&&file.dimensions?.height===domain.height&&destination.has(domain.to))domainMatches.push({...domain});
  }
  const blockers=[],signals=[];
  if(file.inspection==='png-unresolved')blockers.push('input-png-decode-unresolved');
  if(file.inspection==='animated-png')blockers.push('animated-container-needs-contract');
  const code=/\.(?:[cm]?js|twee|tw|css|html?)$/i.test(file.path);
  if(code)blockers.push('possible-code-dependency-not-executed');
  else if(file.inspection==='non-png')blockers.push('non-png-file-needs-classification');
  if(collisionPaths.has(file.path)||allTargets.some(p=>collisionPaths.has(p)))blockers.push('case-alias-needs-resolution');
  if(endpointTargets.length>1)blockers.push('several-endpoint-backed-targets');
  if(candidates.some(c=>c.readSetsEqual===false))blockers.push('option-read-contract-difference');
  if(candidates.some(c=>c.sourceOnlyNode))signals.push('includes-source-only-node');
  if(direct)signals.push('target-original-path-present');
  if(candidates.length)signals.push('fixture-path-hypothesis-only');
  const destinations=endpointTargets.map(p=>({path:p,nominalLayout:layout(file.dimensions,destination.get(p).dimensions)}));
  if(destinations.some(d=>d.nominalLayout==='different-nominal-size'))signals.push('nominal-layout-review-not-automatic-conversion');
  if(domainMatches.length)signals.push('inside-declared-policy-slot-domain');
  else blockers.push('outside-current-declared-slot-domain');
  let category='unknown-correspondence';
  if(code)category='code-dependency-review';
  else if(file.inspection!=='decoded-png')category='input-format-review';
  else if(endpointTargets.length>1)category='ambiguous-endpoint-hypotheses';
  else if(endpointTargets.length===1)category=endpointTargets[0]===file.path?'same-path-hypothesis':'rename-hypothesis';
  else if(direct)category='target-path-present-only';
  else if(candidates.length)category='hypotheses-without-confirmed-endpoints';
  rows.push({path:file.path,sha256:file.sha256,inspection:file.inspection,inspectionError:file.inspectionError||null,dimensions:file.dimensions||null,category,
   targetOriginalAtInputPath:direct?{path:direct.path,nominalLayout:layout(file.dimensions,direct.dimensions)}:null,
   hypotheses:{count:candidates.length,allTargets,endpointTargets,destinations,missingTargetPaths:allTargets.filter(p=>!destination.has(p))},
   declaredPolicyDomains:domainMatches,signals,blockers,
   mappingProven:false,dependenciesClosed:false,runtimeVerified:false,readyToApply:false});
 }
 const outputClaims=new Map();for(const row of rows)for(const p of row.hypotheses.endpointTargets){if(!outputClaims.has(p))outputClaims.set(p,[]);outputClaims.get(p).push(row.path);}
 const outputCollisions=[...outputClaims].filter(([,paths])=>paths.length>1).map(([targetPath,inputs])=>({targetPath,inputs}));
 for(const collision of outputCollisions)for(const p of collision.inputs)rows.find(r=>r.path===p).blockers.push('hypothesized-output-collision');
 const count=predicate=>rows.filter(predicate).length;
 const categories=Object.fromEntries([...new Set(rows.map(r=>r.category))].sort().map(k=>[k,count(r=>r.category===k)]));
 return {schemaVersion:1,kind:'input-execution-gap-classification',targetBuild:target.build,
  inventoryComplete:inventory.inventoryComplete===true&&(inventory.issues||[]).length===0,
  inputIssues:inventory.issues||[],sourceCaseCollisions:sourceCollisions,targetCaseCollisions:targetCollisions,outputCollisions,rows,
  summary:{inputFiles:rows.length,categories,targetPathPresent:count(r=>r.targetOriginalAtInputPath!==null),withAnyHypothesis:count(r=>r.hypotheses.count>0),
   withEndpointHypothesis:count(r=>r.hypotheses.endpointTargets.length>0),withSeveralEndpointTargets:count(r=>r.hypotheses.endpointTargets.length>1),
   insideDeclaredPolicyDomain:count(r=>r.declaredPolicyDomains.length>0),outsideDeclaredPolicyDomain:count(r=>!r.declaredPolicyDomains.length),
   filesNeedingNominalLayoutReview:count(r=>r.signals.includes('nominal-layout-review-not-automatic-conversion')),possibleCodeFiles:count(r=>r.category==='code-dependency-review'),
   outputCollisionTargets:outputCollisions.length,newExecutableMappings:0,gradePromotions:0},
  readyToApply:false,scope:'input and target accounting for prioritization; path existence, endpoint hypotheses and declared policy domains are not semantic, dependency or runtime admission proofs'};
}
module.exports={assetPath,classify,layout};
