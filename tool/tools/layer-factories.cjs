/* Conditional source projections for indirect layer factories. Never execute source. */
'use strict';
const A=require('../vendor/acorn/acorn.js'),crypto=require('crypto');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex'),normalize=s=>s.replace(/\r\n?/g,'\n').trim(),fn=n=>['FunctionExpression','ArrowFunctionExpression'].includes(n?.type);
function key(p){return !p.computed&&p.key?.type==='Identifier'?p.key.name:p.key?.type==='Literal'&&typeof p.key.value==='string'?p.key.value:null;}
function member(n){if(n?.type==='Identifier')return n.name;if(n?.type!=='MemberExpression'||n.optional)return null;const root=member(n.object),part=n.computed?n.property.type==='Literal'&&typeof n.property.value==='string'?n.property.value:null:n.property.name;return root&&part!==null?root+'.'+part:null;}
function analyze(source,{sourcePath='synthetic.js',sourceSha256=hash(source),maxDepth=24,maxInstances=2048}={}){
 if(typeof source!=='string'||Buffer.byteLength(source)>4*1024*1024||!Number.isSafeInteger(maxDepth)||maxDepth<1||maxDepth>64||!Number.isSafeInteger(maxInstances)||maxInstances<1||maxInstances>8192)throw Error('factory-source-budget');
 if(hash(source)!==sourceSha256)throw Error('factory-source-hash-mismatch');
 const ast=A.parse(source,{ecmaVersion:2025}),definitions=new Map(),unstable=new Set(),assignments=[],instances=[],consumers=[],issues=[];let objectUnstable=false;
 for(const n of ast.body)if(n.type==='FunctionDeclaration'){if(!definitions.has(n.id.name))definitions.set(n.id.name,[]);definitions.get(n.id.name).push(n);}
 function walk(n,visit){if(!n||typeof n!=='object')return;visit(n);for(const [k,v]of Object.entries(n))if(!['start','end','raw','loc'].includes(k)&&v&&typeof v==='object')Array.isArray(v)?v.forEach(x=>walk(x,visit)):walk(v,visit);}
 walk(ast,n=>{
  if(n.type==='AssignmentExpression'||n.type==='UpdateExpression'){const target=n.type==='AssignmentExpression'?n.left:n.argument,name=member(target);if(name==='Object'||name?.startsWith('Object.'))objectUnstable=true;if(target.type==='Identifier'&&definitions.has(target.name))unstable.add(target.name);if(n.type==='AssignmentExpression')assignments.push(n);}
  if(n.type==='VariableDeclarator'||['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(n.type)){
   const names=n.type==='VariableDeclarator'?[n.id]:n.params;for(const p of names){const id=p?.type==='AssignmentPattern'?p.left:p;if(id?.type==='Identifier'){if(id.name==='Object')objectUnstable=true;if(definitions.has(id.name))unstable.add(id.name);}else if(id)walk(id,x=>{if(x.type==='Identifier'){if(x.name==='Object')objectUnstable=true;if(definitions.has(x.name))unstable.add(x.name);}});}
  }
 });
 const reference=n=>({start:n.start,end:n.end,sha256:hash(normalize(source.slice(n.start,n.end)))}),undefinedValue={kind:'undefined'};
 function value(node,env){if(!node)return undefinedValue;if(node.type==='Identifier'&&env.has(node.name))return env.get(node.name);if(node.type==='Literal'&&!node.regex&&['string','number','boolean'].includes(typeof node.value)||node.type==='Literal'&&node.value===null)return {kind:'literal',value:node.value};return {kind:'expression',node,env};}
 function describe(v){return v.kind==='expression'?{kind:v.kind,...reference(v.node)}:{...v};}
 function object(v,stack,trace,depth=0,emptyAllowed=false){
  if(depth>maxDepth)throw Error('factory-depth-budget');if(emptyAllowed&&(v.kind==='undefined'||v.kind==='literal'&&v.value===null))return new Map();if(v.kind!=='expression')throw Error('factory-object-argument-not-known');const {node,env}=v;
  if(node.type==='ObjectExpression'){
   const fields=new Map();for(const p of node.properties){const name=p.type==='Property'&&p.kind==='init'?key(p):null;if(name===null||['__proto__','prototype','constructor'].includes(name)||fields.has(name))throw Error('factory-object-spread-accessor-dynamic-or-duplicate');fields.set(name,{node:p.value,property:p,env});}return fields;
  }
  if(node.type!=='CallExpression'||node.optional||node.arguments.some(a=>a.type==='SpreadElement'))throw Error('factory-object-expression-unsupported');
  const name=member(node.callee);
  if(name==='Object.assign'){
   if(objectUnstable||env.has('Object'))throw Error('factory-assign-binding-unstable');if(!node.arguments.length)throw Error('factory-assign-no-fresh-target');
   const first=value(node.arguments[0],env);if(first.kind!=='expression'||!['ObjectExpression','CallExpression'].includes(first.node.type))throw Error('factory-assign-target-not-fresh');
   const result=object(first,stack,trace,depth+1);
   for(const arg of node.arguments.slice(1)){const fields=object(value(arg,env),stack,trace,depth+1,true);for(const [k,v]of fields){if(result.has(k))trace.push({kind:'field-override',field:k,before:reference(result.get(k).property),after:reference(v.property)});result.set(k,v);}}return result;
  }
  if(node.callee.type!=='Identifier'||env.has(name)||unstable.has(name))throw Error('factory-callee-binding-unstable');const defs=definitions.get(name);if(defs?.length!==1)throw Error('factory-definition-unknown-or-ambiguous');if(stack.includes(name))throw Error('factory-recursion-unsupported');const def=defs[0],body=def.body.body;
  if(def.async||def.generator||body.length!==1||body[0].type!=='ReturnStatement')throw Error('factory-body-not-single-return');
  if(node.arguments.length>def.params.length)throw Error('factory-extra-arguments-unsupported');
  const local=new Map();for(let i=0;i<def.params.length;i++){const param=def.params[i],id=param.type==='AssignmentPattern'?param.left:param;if(id.type!=='Identifier'||local.has(id.name))throw Error('factory-parameters-unsupported');let supplied=value(node.arguments[i],env);if(supplied.kind==='undefined'&&param.type==='AssignmentPattern')supplied=value(param.right,new Map());local.set(id.name,supplied);}
  trace.push({kind:'factory-call',name,call:reference(node),definition:reference(def),parameters:Object.fromEntries([...local].map(([k,v])=>[k,describe(v)]))});return object(value(body[0].argument,local),[...stack,name],trace,depth+1,emptyAllowed);
 }
 function project(model,layer,node,geometry){
  if(instances.length>=maxInstances)throw Error('factory-instance-budget');const trace=[],instance={model,layer,expression:reference(node),status:'unresolved',conditions:['original definitions and lexical bindings unchanged','ordinary unchanged Object.assign and prototypes','opaque construction expressions have no relevant side effects'],bindingProven:false,constructionEffectsProven:false,runtimeVerified:false,sourceReviewEligible:false};instances.push(instance);
  try{
   const fields=object(value(node,new Map()),[],trace);instance.status='conditional-static-projection';instance.trace=trace;instance.fields=[...fields.keys()];
   for(const field of ['src','srcfn','masksrc','masksrcfn']){const entry=fields.get(field);if(!entry)continue;const v=value(entry.node,entry.env),method=fn(entry.node);
    if(!method&&!(v.kind==='literal'&&typeof v.value==='string')&&v.kind!=='undefined'&&!(v.kind==='literal'&&v.value===null)){issues.push({model,layer,field,code:'projected-source-field-unresolved',...reference(entry.property)});continue;}
    const start=entry.property.method?entry.property.start:entry.node.start,end=entry.node.end,shadowed=new Set();
    // Over-reject captures shadowed anywhere in the method, including inner scopes.
    // Removing a possible capture is safer than attributing a local identifier to it.
    if(method)walk(entry.node,n=>{const patterns=n.type==='VariableDeclarator'?[n.id]:['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(n.type)?[n.id,...n.params]:n.type==='CatchClause'?[n.param]:[];for(const p of patterns)walk(p,x=>{if(x.type==='Identifier')shadowed.add(x.name);});});
    consumers.push({id:model+'.'+layer+'.'+field,model,layer,field,sourcePath,sourceSha256,range:{start,end},functionSourceHash:method?hash(normalize(source.slice(start,end))):null,literal:method?null:describe(v),closureBindings:Object.fromEntries([...entry.env].filter(([k])=>!shadowed.has(k)).map(([k,v])=>[k,describe(v)])),excludedShadowedCaptures:[...entry.env.keys()].filter(k=>shadowed.has(k)),geometry,instance:instances.length-1,conditions:instance.conditions,bindingProven:false,constructionEffectsProven:false,runtimeVerified:false,sourceReviewEligible:false});
   }
  }catch(e){instance.code=String(e.message);instance.trace=trace;issues.push({model,layer,code:instance.code,...reference(node)});}
 }
 for(const assignment of assignments){const parts=member(assignment.left)?.split('.');if(assignment.operator!=='='||!parts||parts.length!==3||parts[0]!=='Renderer'||parts[1]!=='CanvasModels'||assignment.right.type!=='ObjectExpression')continue;
  const model=parts[2],props=assignment.right.properties,layerProps=props.filter(p=>p.type==='Property'&&key(p)==='layers');if(layerProps.length!==1||layerProps[0].value.type!=='ObjectExpression')continue;const geometry=Object.fromEntries(props.filter(p=>p.type==='Property'&&['width','height','frames','scale'].includes(key(p))).map(p=>[key(p),describe(value(p.value,new Map()))]));
  for(const p of layerProps[0].value.properties){if(p.type!=='Property'||p.kind!=='init'||key(p)===null){issues.push({model,code:'dynamic-layer-name-or-spread',...reference(p)});continue;}if(p.value.type==='CallExpression')project(model,key(p),p.value,geometry);}
 }
 const ids=new Map();for(const c of consumers)ids.set(c.id,(ids.get(c.id)||0)+1);for(const [id,count]of ids)if(count>1)issues.push({id,count,code:'ambiguous-projected-consumer'});
 return {schemaVersion:1,sourcePath,sourceSha256,instances,consumers,issues,summary:{factoryInstances:instances.length,conditionalInstances:instances.filter(i=>i.status==='conditional-static-projection').length,unresolvedInstances:instances.filter(i=>i.status==='unresolved').length,projectedSourceFields:consumers.length,issues:issues.length},scope:'conditional AST source projections only; no function execution, call/effect closure, source-version conclusion, conversion or application admission',newRules:0,gradePromotions:0};
}
function main(indexFile,output){
 const fs=require('fs'),path=require('path');if(fs.existsSync(output))throw Error('factory-output-exists');const ledger=[];
 const read=(file,kind)=>{const real=fs.realpathSync(file);if(!fs.lstatSync(file).isFile()||fs.lstatSync(file).isSymbolicLink())throw Error('factory-input-not-regular');const bytes=fs.readFileSync(real);ledger.push({path:real,kind,sha256:hash(bytes)});return bytes;};
 const input=read(indexFile,'source-index'),index=JSON.parse(input.toString('utf8').replace(/^\uFEFF/,'')),base=fs.realpathSync(path.dirname(indexFile)),implementation={tool:hash(read(__filename,'implementation')),parser:hash(read(path.join(__dirname,'../vendor/acorn/acorn.js'),'implementation'))};
 if(!Array.isArray(index.versions)||new Set(index.versions.map(v=>v.id)).size!==index.versions.length)throw Error('factory-index-versions');const versions=[],errors=[];
 for(const version of index.versions){const modules=[],seen=new Set();if(!Array.isArray(version.modules))throw Error('factory-index-modules');for(const m of version.modules){
  const name=path.resolve(base,m.file);if(!name.startsWith(base+path.sep)||!fs.realpathSync(name).startsWith(base+path.sep))throw Error('factory-source-path-escape');if(seen.has(m.sourcePath))throw Error('factory-duplicate-source-module');seen.add(m.sourcePath);const bytes=read(name,'source-module');if(hash(bytes)!==m.sha256)throw Error('factory-index-module-mismatch');
  try{modules.push(analyze(bytes.toString('utf8'),{sourcePath:m.sourcePath,sourceSha256:m.sha256}));}catch(e){errors.push({version:version.id,sourcePath:m.sourcePath,error:String(e.message)});}
 }versions.push({id:version.id,modules});}
 for(const entry of ledger)if(hash(fs.readFileSync(entry.path))!==entry.sha256)throw Error('factory-input-changed-during-analysis');
 const summaries=versions.map(v=>({version:v.id,modules:v.modules.length,factoryInstances:v.modules.reduce((n,m)=>n+m.summary.factoryInstances,0),conditionalInstances:v.modules.reduce((n,m)=>n+m.summary.conditionalInstances,0),unresolvedInstances:v.modules.reduce((n,m)=>n+m.summary.unresolvedInstances,0),projectedSourceFields:v.modules.reduce((n,m)=>n+m.summary.projectedSourceFields,0)}));
 const result={schemaVersion:1,status:'conditional-source-projection-diagnostics',scope:'original indexed modules parsed without evaluation; hypotheses retain binding and construction-effect conditions; no runtime closure, image rules or admission',implementation,sourceIndexSHA256:hash(input),sourceParseComplete:errors.length===0,errors,summaries,versions,newRules:0,gradePromotions:0};fs.mkdirSync(output,{recursive:false});fs.writeFileSync(path.join(output,'projections.json'),JSON.stringify(result,null,2),{flag:'wx'});fs.writeFileSync(path.join(output,'input-ledger.json'),JSON.stringify(ledger,null,2),{flag:'wx'});return result;
}
module.exports={analyze,main};
if(require.main===module){const args=process.argv.slice(2);if(args.length!==4||args[0]!=='--source-index'||args[2]!=='--output')throw Error('Usage: --source-index local-index.json --output new-directory');const result=main(require('path').resolve(args[1]),require('path').resolve(args[3]));console.log(JSON.stringify({status:result.status,sourceParseComplete:result.sourceParseComplete,errors:result.errors.length,summaries:result.summaries,newRules:0,gradePromotions:0}));}
