/* Batch source-reader diagnostics for preserving recipes. Never application authority. */
'use strict';
const S=require('./source-contracts.cjs'),D=require('./direct-layer-fields.cjs'),F=require('./layer-factories.cjs'),A=require('../vendor/acorn/acorn.js'),V=require('../src/version-chain.js');
const hash=x=>S.hash(typeof x==='string'?x:JSON.stringify(x));
const WILD=null;
const key=p=>p?.type==='Property'&&!p.computed?(p.key.type==='Identifier'?p.key.name:p.key.value):null;
function walk(n,fn){if(!n||typeof n!=='object')return;fn(n);for(const [k,v]of Object.entries(n))if(!['start','end','raw','loc'].includes(k)&&v&&typeof v==='object')Array.isArray(v)?v.forEach(x=>walk(x,fn)):walk(v,fn);}
function member(n){if(n?.type==='Identifier')return n.name;if(n?.type!=='MemberExpression'||n.optional)return null;const p=n.computed?n.property.type==='Literal'?n.property.value:null:n.property.name,a=member(n.object);return a&&typeof p==='string'?a+'.'+p:null;}
// Overapproximate every returned path, including branches the recipe extractor
// does not recognize. Unknown means any path, never an exclusion proof.
function pathEnvelopes(fn){
 let budget=20000;const locals=new Map(),definitions=new Set(),shadowed=new Set(),result=[];if(fn.async||fn.generator||fn.params.some(p=>p.type!=='Identifier'))return [[WILD]];
 const body=fn.body?.body||[];for(const s of body)if(s.type==='VariableDeclaration'&&s.kind==='const')for(const d of s.declarations)if(d.id.type==='Identifier'){locals.set(d.id.name,d.init);definitions.add(d);}
 walk(fn.body,n=>{if(n.type==='AssignmentExpression'||n.type==='UpdateExpression'){const name=(n.left||n.argument)?.name;if(name)shadowed.add(name);}if(n.type==='VariableDeclarator'&&!definitions.has(n)&&n.id.type==='Identifier')shadowed.add(n.id.name);if(n.type==='CatchClause'&&n.param?.type==='Identifier')shadowed.add(n.param.name);if(n.type==='WithStatement'||n.type==='VariableDeclarator'&&n.id.type!=='Identifier'||n.type==='CatchClause'&&n.param&&n.param.type!=='Identifier')for(const name of locals.keys())shadowed.add(name);if(['FunctionExpression','ArrowFunctionExpression','FunctionDeclaration'].includes(n.type))for(const p of n.params||[]){if(p.type==='Identifier')shadowed.add(p.name);else for(const name of locals.keys())shadowed.add(name);}});
 const cap=v=>v.length>128?[[WILD]]:v,join=(a,b)=>cap(a.flatMap(x=>b.map(y=>[...x,...y])));
 function terms(n,seen=new Set(),concat=false){
  if(--budget<0)return [[WILD]];if(!n)return concat?[[WILD]]:[];
  if(n.type==='Literal'){if(typeof n.value==='string')return [[n.value]];return concat?[[WILD]]:[];}
  if(n.type==='Identifier'){if(n.name==='undefined'&&!fn.params.some(p=>p.name==='undefined')&&!locals.has(n.name))return concat?[[WILD]]:[];if(locals.has(n.name)&&!shadowed.has(n.name)&&!seen.has(n.name))return terms(locals.get(n.name),new Set([...seen,n.name]),concat);return [[WILD]];}
  if(n.type==='TemplateLiteral'){let values=[[n.quasis[0].value.cooked??'']];for(let i=0;i<n.expressions.length;i++)values=join(join(values,terms(n.expressions[i],seen,true)),[[n.quasis[i+1].value.cooked??'']]);return values;}
  if(n.type==='BinaryExpression'&&n.operator==='+')return join(terms(n.left,seen,true),terms(n.right,seen,true));
  if(n.type==='ConditionalExpression')return cap([...terms(n.consequent,seen,concat),...terms(n.alternate,seen,concat)]);
  if(n.type==='LogicalExpression')return cap([...terms(n.left,seen,concat),...terms(n.right,seen,concat)]);
  if(n.type==='ArrayExpression')return [[WILD]];
  return [[WILD]];
 }
 function returns(n){if(!n||--budget<0)return;if(n.type==='ReturnStatement'){result.push(...terms(n.argument));return;}if(['FunctionExpression','FunctionDeclaration','ArrowFunctionExpression','ClassExpression','ClassDeclaration'].includes(n.type))return;for(const [k,v]of Object.entries(n))if(!['start','end','raw','loc'].includes(k)&&v&&typeof v==='object')Array.isArray(v)?v.forEach(returns):returns(v);}
 if(fn.body.type==='BlockStatement')returns(fn.body);else result.push(...terms(fn.body));return budget<0||result.length>128?[[WILD]]:result;
}
function couldRead(envelopes,path){return envelopes.some(tokens=>{const quasis=[''];let parameters=[];for(const token of tokens){if(token===WILD){parameters.push({simple:false});quasis.push('');}else quasis[quasis.length-1]+=token;}return S.mayMatchPattern({quasis,parameters},path);});}
// Eligibility of an exact returned path need not inherit a complex expression
// in a disjoint branch. Every possibly matching return must still be covered.
// URL normalization/aliases and live function binding remain separate gaps.
function pathReview(row,path){
 if(!row.geometryStatic||!row.purity||row.purity.reasons.length)return null;
 const selected=row.patterns.filter(p=>S.mayMatchPattern(p,path));
 if(!selected.length||selected.some(p=>p.parameters.some(x=>!x.simple)))return null;
 const matching=row.envelopes.filter(e=>couldRead([e],path));if(!matching.length)return null;
 for(const tokens of matching){const quasis=[''];for(const token of tokens){if(token===WILD)quasis.push('');else quasis[quasis.length-1]+=token;}
  if(!selected.some(p=>JSON.stringify(p.quasis)===JSON.stringify(quasis)))return null;
 }
 return {template:'matched-return-envelopes-v1',templateVersion:1,path,matchingEnvelopes:matching.length,matchingPatterns:selected.length,excludedEnvelopes:row.envelopes.length-matching.length,scope:'exact returned path only; all possibly matching return envelopes have simple patterns; not URL alias exclusion, live binding or complete consumer closure'};
}
function functions(source){const map=new Map();walk(A.parse(source,{ecmaVersion:2025}),n=>{if(n.type!=='Property'||!['FunctionExpression','ArrowFunctionExpression'].includes(n.value?.type))return;const text=source.slice(n.method?n.start:n.value.start,n.value.end).replace(/\r\n?/g,'\n').trim();map.set(hash(text),pathEnvelopes(n.value));});return map;}
function layerEffects(source){
 const ast=A.parse(source,{ecmaVersion:2025}),objects=new Map(),effects=new Map();
 walk(ast,n=>{if(n.type==='VariableDeclarator'&&n.id.type==='Identifier'&&n.init?.type==='ObjectExpression')objects.set(n.id.name,n.init);});
 walk(ast,n=>{if(n.type!=='AssignmentExpression'||n.operator!=='=')return;const name=member(n.left);if(!name?.startsWith('Renderer.CanvasModels.')||name.split('.').length!==3)return;const model=n.right.type==='Identifier'?objects.get(n.right.name):n.right,layers=model?.properties?.find(p=>key(p)==='layers')?.value;if(layers?.type!=='ObjectExpression')return;
  for(const p of layers.properties){if(!key(p)||p.value?.type!=='ObjectExpression')continue;const id=name.split('.').at(-1)+'.'+key(p),selected=p.value.properties.filter(q=>!['src','srcfn','width','height','scale','frames'].includes(key(q)));const effect={hash:hash(S.canonical({...p.value,properties:selected})),fields:selected.map(key).filter(Boolean).sort(),masks:selected.filter(q=>/^mask/i.test(key(q)||'')).map(q=>({field:key(q),hash:hash(S.canonical(q.value))}))};if(effects.has(id))effects.set(id,null);else effects.set(id,effect);}
 });return effects;
}
function analyzeVersion(version){
 if(!version?.id||!Array.isArray(version.modules)||!version.modules.length||version.modules.length>4096)throw Error('preserving-consumer-version');
 const rows=[],projected=[],issues=[],effects=new Map(),modulePaths=new Set(),moduleEnvelopes=new Map();
 for(const m of version.modules){
  if(typeof m.source!=='string'||hash(m.source)!==m.sourceSha256||typeof m.sourcePath!=='string'||modulePaths.has(m.sourcePath))throw Error('preserving-consumer-source-binding');modulePaths.add(m.sourcePath);
  try{
   const report=S.analyze(m.source,m),direct=D.analyze(m.source,m),factory=F.analyze(m.source,m),envelopes=functions(m.source);moduleEnvelopes.set(m.sourcePath,envelopes);rows.push(...report.consumers.map(r=>({...r,envelopes:envelopes.get(r.functionSourceHash)||[[WILD]]})));projected.push(...direct.consumers,...factory.consumers);issues.push(...report.unsupported.map(i=>({sourcePath:m.sourcePath,origin:'source-analysis',...i})),...direct.issues.map(i=>({sourcePath:m.sourcePath,origin:'direct-projection',...i})),...factory.issues.map(i=>({sourcePath:m.sourcePath,origin:'factory-projection',...i})));
   for(const [id,e]of layerEffects(m.source)){if(effects.has(id))effects.set(id,null);else effects.set(id,e);}
  }catch(error){issues.push({sourcePath:m.sourcePath,origin:'parse-or-projection',reason:String(error.message)});}
 }
 const counts=new Map();for(const row of rows)counts.set(row.id,(counts.get(row.id)||0)+1);
 const known=new Set(rows.map(r=>r.id)),unknown=[];
 for(const p of projected){if(known.has(p.id))continue;const m=version.modules.find(m=>m.sourcePath===p.sourcePath);let envelopes=[[WILD]];
  if(p.literal)envelopes=p.literal.kind==='literal'&&typeof p.literal.value==='string'?[[p.literal.value]]:[];
  else envelopes=moduleEnvelopes.get(m.sourcePath)?.get(p.functionSourceHash)||[[WILD]];
  unknown.push({id:p.id,sourcePath:p.sourcePath,sourceSha256:p.sourceSha256,envelopes,reason:'projected-reader-binding-or-construction-unproven'});
 }
 return {id:version.id,rows,counts,unknown,issues,effects,moduleCount:version.modules.length};
}
function layout(slot,row){
 const g=row.layerGeometry;if(!row.geometryStatic||!Number.isSafeInteger(g.width)||g.width<1||!Number.isSafeInteger(g.height)||g.height<1||!Number.isSafeInteger(g.frames)||g.frames<1)return null;
 if(typeof g.scale!=='boolean'&&(Object.hasOwn(g,'scale')||slot.height!==g.height))return null;
 const frameWidth=g.width*(g.scale?slot.height/g.height:1);if(!Number.isSafeInteger(frameWidth)||frameWidth<1||slot.width<frameWidth)return null;
 return {width:slot.width,height:slot.height,frameWidth,frameHeight:slot.height,nativeFrames:Math.floor(slot.width/frameWidth),trailingWidth:slot.width%frameWidth};
}
function audit({catalog,versions}){
 V.validate(catalog);if(!Array.isArray(versions)||versions.length!==catalog.versions.length||JSON.stringify(versions.map(v=>v.id))!==JSON.stringify(catalog.versions))throw Error('preserving-consumer-version-order');
 const analyses=versions.map(analyzeVersion),checks=[],byKey=new Map();
 for(const version of analyses)for(const component of catalog.components){const contract=component.contracts[version.id];if(!contract)continue;
  for(const [slotId,slot]of Object.entries(contract.slots)){
   const readers=version.rows.filter(r=>couldRead(r.envelopes,slot.path)).map(r=>{const scoped=pathReview(r,slot.path),reading=layout(slot,r);return {id:r.id,field:r.field,sourcePath:r.sourcePath,sourceSha256:r.sourceSha256,functionHash:r.functionSourceHash,logicHash:r.functionLogicHash,geometry:r.layerGeometry,sampling:r.sampling,layout:reading,eligible:!!scoped&&version.counts.get(r.id)===1,ambiguous:version.counts.get(r.id)!==1,effects:version.effects.get(r.model+'.'+r.layer)||null,...(scoped&&!r.sourceReviewEligible?{pathScopedReview:scoped}:{}),...(reading&&!Object.hasOwn(r.layerGeometry,'scale')?{layoutCondition:{template:'equal-height-scale-independent-v1',inputHeight:slot.height,modelHeight:r.layerGeometry.height,scope:'frame width equal with scale enabled or disabled at this exact height; omitted scale has not been assigned a default; raw declaration differences remain recorded'}}:{})};}),unknown=version.unknown.filter(r=>couldRead(r.envelopes,slot.path)).map(({envelopes,...r})=>r),gaps=[],knownReaderGaps=[],known=readers.filter(r=>r.eligible);
   if(!readers.length)gaps.push('no-discovered-reader');if(readers.some(r=>r.ambiguous))gaps.push('ambiguous-reader-definition');if(readers.some(r=>!r.eligible))gaps.push('unsupported-discovered-reader');if(readers.some(r=>!r.layout))gaps.push('reading-layout-unresolved');if(new Set(readers.filter(r=>r.layout).map(r=>JSON.stringify(r.layout))).size>1)gaps.push('shared-reader-layout-disagreement');if(unknown.length)gaps.push('unproven-projected-reader-may-share-path');
   if(version.issues.some(i=>i.origin==='parse-or-projection'))gaps.push('source-parse-or-projection-failed');
   if(!known.length)knownReaderGaps.push('no-supported-bound-reader');if(known.some(r=>!r.layout))knownReaderGaps.push('known-reading-layout-unresolved');if(new Set(known.filter(r=>r.layout).map(r=>JSON.stringify(r.layout))).size>1)knownReaderGaps.push('known-shared-reader-layout-disagreement');
   const check={version:version.id,component:component.id,slot:slotId,path:slot.path,readers,unprovenReaders:unknown,gaps,knownReaderGaps,status:gaps.length?'gaps-retained':'discovered-readers-layout-compatible',sourceClosureProven:false};checks.push(check);byKey.set(JSON.stringify([version.id,component.id,slotId]),check);
  }
 }
 const edges=catalog.edges.map(edge=>{
  const gaps=[],knownReaderGaps=[],nativeEffects=[],component=catalog.components.find(c=>c.id===edge.component);if(edge.operation!=='preserve-layout'){gaps.push('outside-preserve-layout-template');knownReaderGaps.push('outside-preserve-layout-template');}
  for(const slotId of Object.keys(component.contracts[edge.from].slots)){const a=byKey.get(JSON.stringify([edge.from,component.id,slotId])),b=byKey.get(JSON.stringify([edge.to,component.id,slotId]));if(!a||!b){gaps.push('slot-endpoint-missing');continue;}if(a.gaps.length||b.gaps.length)gaps.push('endpoint-reader-gaps');
   if(a.knownReaderGaps.length||b.knownReaderGaps.length)knownReaderGaps.push('known-endpoint-reader-gaps');
   const before=new Map(a.readers.filter(r=>r.eligible).map(r=>[r.id,r])),after=new Map(b.readers.filter(r=>r.eligible).map(r=>[r.id,r]));if(before.size!==after.size||[...before.keys()].some(id=>!after.has(id))){gaps.push('discovered-reader-set-changed');knownReaderGaps.push('known-reader-set-changed');}
   for(const [id,l]of before){const r=after.get(id);if(!r)continue;for(const field of ['logicHash','geometry','sampling','layout'])if(JSON.stringify(l[field])!==JSON.stringify(r[field])){gaps.push('reader-'+field+'-changed:'+id);knownReaderGaps.push('reader-'+field+'-changed:'+id);}if(l.effects?.hash!==r.effects?.hash)nativeEffects.push({slot:slotId,reader:id,before:l.effects,after:r.effects,scope:'target-native effects differ; requires matching destination-host validation, not an automatic artwork rewrite'});}
  }
  return {edgeId:edge.id,component:edge.component,from:edge.from,to:edge.to,gaps:[...new Set(gaps)],knownReaderGaps:[...new Set(knownReaderGaps)],nativeEffects,status:gaps.length?'gaps-retained':'discovered-reader-contracts-compatible',sourceClosureProven:false,runtimeVerified:false,readyToApply:false};
 });
 const report={schemaVersion:1,template:'preserving-discovered-consumers-v1',templateVersion:1,catalogHash:hash(catalog),sourceVersions:analyses.map(v=>({id:v.id,moduleCount:v.moduleCount,modules:versions.find(x=>x.id===v.id).modules.map(m=>({sourcePath:m.sourcePath,sourceSha256:m.sourceSha256})),unprovenProjections:v.unknown.length,issues:v.issues})),checks,edges,
  scope:'all source-analyzer-discovered readers and projected-reader path envelopes in supplied indexed modules; aliases, later mutation, dynamic construction, natural frame selection and live target dependencies remain open; no static grade or application promotion',sourceClosureProven:false,runtimeVerified:false,readyToApply:false,
  summary:{versions:analyses.length,components:catalog.components.length,slotChecks:checks.length,compatibleKnownReaderChecks:checks.filter(c=>!c.knownReaderGaps.length).length,compatibleSlotChecks:checks.filter(c=>!c.gaps.length).length,edges:edges.length,compatibleKnownReaderEdges:edges.filter(e=>!e.knownReaderGaps.length).length,compatibleEdges:edges.filter(e=>!e.gaps.length).length,edgesWithNativeEffects:edges.filter(e=>e.nativeEffects.length).length}};
 return {...report,reportHash:hash(report)};
}
function compact(report){
 const readerObjects={},unprovenReaderObjects={},effectsObjects={},readerSets={},unprovenReaderSets={},intern=(pool,value)=>{const id=hash(value);pool[id]=value;return id;};
 const checks=report.checks.map(({readers,unprovenReaders,...c})=>({...c,readerSet:intern(readerSets,readers.map(r=>intern(readerObjects,r))),unprovenReaderSet:intern(unprovenReaderSets,unprovenReaders.map(r=>intern(unprovenReaderObjects,r)))}));
 const edges=report.edges.map(e=>({...e,nativeEffects:e.nativeEffects.map(v=>intern(effectsObjects,v))}));
 return {...report,representation:'content-addressed-reader-references-v1',readerObjects,unprovenReaderObjects,effectsObjects,readerSets,unprovenReaderSets,checks,edges};
}
module.exports={audit,analyzeVersion,layout,pathEnvelopes,couldRead,compact};
