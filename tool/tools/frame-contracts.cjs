/* Declaration diagnostics only. Never a proof of all runtime frame selection. */
'use strict';
const crypto=require('crypto'),acorn=require('../vendor/acorn/acorn.js');
const hash=text=>crypto.createHash('sha256').update(text).digest('hex');
const LIMIT=4096;
const key=n=>n?.type==='Identifier'?n.name:n?.type==='Literal'&&typeof n.value==='string'?n.value:null;
function member(n){
 if(n?.type==='Identifier')return n.name;
 if(n?.type!=='MemberExpression')return null;
 const a=member(n.object),b=n.computed?(n.property.type==='Literal'?String(n.property.value):null):key(n.property);
 return a&&b!==null?a+'.'+b:null;
}
function walk(n,fn){
 if(!n||typeof n!=='object')return;fn(n);
 for(const [k,v]of Object.entries(n))if(!['start','end','loc','raw'].includes(k)){
  if(Array.isArray(v))v.forEach(x=>walk(x,fn));else if(v&&typeof v==='object')walk(v,fn);
 }
}
function properties(n){
 if(n?.type!=='ObjectExpression')return null;
 const result=new Map();
 for(const p of n.properties){
  if(p.type!=='Property'||p.computed||p.kind!=='init'||p.method||!key(p.key)||result.has(key(p.key)))return null;
  result.set(key(p.key),p.value);
 }
 return result;
}
const uint=n=>n?.type==='Literal'&&Number.isSafeInteger(n.value)&&n.value>=0?n.value:null;
function indices(n){
 if(n?.type!=='ArrayExpression'||!n.elements.length||n.elements.length>LIMIT)return null;
 const out=n.elements.map(uint);return out.some(x=>x===null)?null:out;
}
function specification(n){
 const p=properties(n);if(!p)return {status:'unresolved',reason:'nonliteral-or-ambiguous-specification'};
 if(p.has('frames')&&p.has('keyframes'))return {status:'unresolved',reason:'multiple-frame-specifications'};
 if(p.has('frames')){
  const count=uint(p.get('frames'));
  if(count===null||count<1||count>LIMIT)return {status:'unresolved',reason:'nonliteral-or-unbounded-frame-count'};
  return {status:'literal-declaration',form:'count',frameIndices:Array.from({length:count},(_,i)=>i)};
 }
 const frames=p.get('keyframes');
 if(frames?.type!=='ArrayExpression'||!frames.elements.length||frames.elements.length>LIMIT)return {status:'unresolved',reason:'nonliteral-or-unbounded-keyframes'};
 const values=[];
 for(const frame of frames.elements){
  const fields=properties(frame),value=fields&&uint(fields.get('frame'));
  if(value===null)return {status:'unresolved',reason:'nonliteral-or-ambiguous-keyframe'};
  values.push(value);
 }
 return {status:'literal-declaration',form:'keyframes',frameIndices:[...new Set(values)].sort((a,b)=>a-b),keyframeCount:values.length};
}
function analyze(source,{sourcePath='synthetic.js',sourceSha256=hash(source)}={}){
 const ast=acorn.parse(source,{ecmaVersion:2025,sourceType:'script',allowReturnOutsideFunction:true});
 const top=new Set(ast.body.filter(n=>n.type==='ExpressionStatement').map(n=>n.expression)),declarations=[],providers=[];
 walk(ast,n=>{
  if(n.type!=='AssignmentExpression')return;
  const name=member(n.left);
  if(name==='Renderer.AnimationProvider')providers.push({sourcePath,sourceSha256,offset:n.start,topLevel:top.has(n),operator:n.operator,expressionSha256:hash(source.slice(n.right.start,n.right.end))});
  if(!name?.startsWith('Renderer.Animations.')||name.split('.').length!==3)return;
  const result=n.operator==='='&&top.has(n)?specification(n.right):{status:'unresolved',reason:'nested-conditional-or-compound-write'};
  declarations.push({name:name.slice('Renderer.Animations.'.length),sourcePath,sourceSha256,offset:n.start,declarationSha256:hash(source.slice(n.start,n.end)),...result});
 });
 return {declarations,providers};
}
function registry(reports){
 const declarations=reports.flatMap(r=>r.declarations),counts=new Map();
 for(const d of declarations)counts.set(d.name,(counts.get(d.name)||0)+1);
 return {scope:'literal declarations only; aliases, registry mutation, provider overrides and scheduling are not closed',declarations:declarations.map(d=>counts.get(d.name)>1?{...d,status:'unresolved',reason:'multiple-declarations'}:d),providers:reports.flatMap(r=>r.providers),runtimeDomainProven:false};
}
function selection(props){
 const relevant=props.filter(p=>['animation','animationfn','frames','framesfn'].includes(key(p.key))),names=relevant.map(p=>key(p.key));
 if(new Set(names).size!==names.length)return {status:'unresolved',reason:'duplicate-selector-properties'};
 const p=new Map(relevant.map(p=>[key(p.key),p.value]));
 if(p.has('animationfn')||p.has('framesfn'))return {status:'unresolved',reason:'dynamic-selector'};
 const a=p.get('animation'),frames=p.get('frames');
 if(a&&!(a.type==='Literal'&&(typeof a.value==='string'||a.value===null)))return {status:'unresolved',reason:'nonliteral-animation-name'};
 const explicit=frames?indices(frames):null;
 if(frames&&!explicit)return {status:'unresolved',reason:'nonliteral-explicit-frames'};
 return {status:'literal-selector',animation:a?.value||null,...(explicit?{explicitFrames:explicit}:{}),runtimeDomainProven:false};
}
function diagnose(version,assetPath,layout){
 if(!version)return null;
 const declarations=version.frameRegistry.declarations,consumers=[...(version.uses.get(assetPath)||[])].map(id=>{
  const row=version.rows.get(id),selector=row.sampling;
  const declaration=selector?.animation?declarations.find(d=>d.name===selector.animation):null;
  const declared=declaration?.status==='literal-declaration'?declaration.frameIndices:[];
  // This is a risk diagnostic, NOT an exhaustive model or scheduler domain.
  const outside=layout?declared.filter(i=>i>=layout.nativeFrames):[];
  return {id,sourcePath:row.sourcePath,sourceSha256:row.sourceSha256,modelFrames:row.geometry.frames,selector,declaration:declaration?{name:declaration.name,status:declaration.status,...(declaration.reason?{reason:declaration.reason}:{}),sourcePath:declaration.sourcePath,sourceSha256:declaration.sourceSha256,declarationSha256:declaration.declarationSha256,...(declared.length?{frameIndices:declared}:{})}:null,...(outside.length?{declaredIndicesBeyondCompleteFrames:outside}:{})};
 });
 return {version:version.id,path:assetPath,layout,rendererSemanticsHash:version.rendererSemanticsHash||null,possibleUnsupported:version.possibleUnsupported.has(assetPath),consumers,runtimeDomainProven:false};
}
function pendingAudit(versions,pending){
 const byId=new Map(versions.map(v=>[v.id,v]));
 return pending.filter(p=>p.path&&p.targetPath&&['layout-or-animation-needs-converter','renderer-semantics-unverified','shared-strip-layout-unverified'].includes(p.reason)).map(p=>{
  const a=p.before,b=p.after;
  let change='unresolved-image-layout';
  if(a&&b){
   if((a.trailingWidth||0)!==(b.trailingWidth||0))change='trailing-columns-change';
   else if(a.nativeFrames!==b.nativeFrames)change='complete-frame-count-change';
   else if(BigInt(a.frameWidth)*BigInt(b.frameHeight)!==BigInt(b.frameWidth)*BigInt(a.frameHeight))change='frame-aspect-change';
   else if(a.width!==b.width||a.height!==b.height)change='resolution-change';
   else change='same-layout-unverified-rendering';
  }
  return {reason:p.reason,change,source:diagnose(byId.get(p.source),p.path,a),target:diagnose(byId.get(p.target),p.targetPath,b),ruleEligible:false,nextProof:'consumer closure, renderer effects, actual frame selection and explicit loss/inverse policy remain required'};
 });
}
module.exports={analyze,registry,selection,pendingAudit,specification};
