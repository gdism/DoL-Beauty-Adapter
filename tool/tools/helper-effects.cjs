/* Source-bound helper footprints. Projection is syntax only, never a closure grant. */
'use strict';
const fs=require('fs'),acorn=require('../vendor/acorn/acorn.js'),S=require('./source-contracts.cjs'),O=require('./option-effects.cjs');
const implementationHash=()=>S.hash(fs.readFileSync(__filename));
const parse=text=>acorn.parse(text,{ecmaVersion:2025});
const member=n=>n?.type==='Identifier'?n.name:n?.type==='MemberExpression'&&!n.computed&&!n.optional&&n.property.type==='Identifier'&&member(n.object)?member(n.object)+'.'+n.property.name:null;
function walk(n,fn){if(!n||typeof n!=='object')return;fn(n);for(const [k,v]of Object.entries(n))if(!['start','end','loc','raw'].includes(k)){if(Array.isArray(v))v.forEach(x=>walk(x,fn));else if(v&&typeof v==='object')walk(v,fn);}}
function project(text,{parameter='options',fields=[]}={}){
 if(typeof text!=='string'||typeof parameter!=='string')throw Error('helper-source-required');
 const ast=parse(text),fn=ast.body[0];
 if(ast.body.length!==1||fn?.type!=='FunctionDeclaration'||!fn.id||fn.async||fn.generator||!fn.params.length||fn.params.some(p=>p.type!=='Identifier')||new Set(fn.params.map(p=>p.name)).size!==fn.params.length)throw Error('helper-function-shape-unreviewed');
 const parameterIndex=fn.params.findIndex(p=>p.name===parameter);if(parameterIndex<0)throw Error('helper-parameter-not-found');
 const prefix='__dbm_effect('+parameter+'){',body=text.slice(fn.body.start+1,fn.body.end-1),projection=prefix+body+'}',footprint=O.analyze(projection,{fields}),delta=fn.body.start+1-prefix.length;
 const mapped=structuredClone(footprint),positioned=new WeakSet(),mapOffset=row=>{if(!positioned.has(row)){row.offset+=delta;positioned.add(row);}};
 for(const key of ['writes','calls','uncertainties'])mapped[key].forEach(mapOffset);
 for(const field of mapped.protectedFields)for(const key of ['directWrites','potentialWrites'])field[key].forEach(mapOffset);
 if(fn.params.some((p,i)=>i!==parameterIndex&&p.name==='Math'))for(const call of mapped.calls)if(call.reviewedPrimitiveCall&&call.name?.startsWith('Math.')){
  call.reviewedPrimitiveCall=false;mapped.uncertainties.push({kind:'native-helper-shadowed-by-other-parameter',offset:call.offset,detail:call.name});
  for(const field of mapped.protectedFields)if(field.status==='no-direct-write-in-reviewed-method')field.status='indirect-effects-unresolved';
 }
 walk(fn.body,n=>{if(n.type==='ThisExpression'||n.type==='Identifier'&&n.name==='arguments')mapped.uncertainties.push({kind:'implicit-function-context-unproved',offset:n.start,detail:n.type==='Identifier'?'arguments':'this'});});
 if(mapped.uncertainties.length)for(const field of mapped.protectedFields)if(field.status==='no-direct-write-in-reviewed-method')field.status='indirect-effects-unresolved';
 const result={schemaVersion:1,kind:'source-bound-helper-footprint',name:fn.id.name,parameter,parameterIndex,otherParameters:fn.params.filter(p=>p.name!==parameter).map(p=>p.name),sourceSha256:S.hash(text),bodyAstSha256:S.hash(S.canonical(fn.body)),functionAstSha256:S.hash(S.canonical(fn)),implementationSha256:implementationHash(),effectImplementationSha256:O.implementationHash(),projectionSha256:S.hash(projection),footprint:{reads:mapped.reads,writes:mapped.writes,calls:mapped.calls,uncertainties:mapped.uncertainties,protectedFields:mapped.protectedFields},assumptions:[...mapped.assumptions,'other arguments and globals are not proven disjoint from the selected parameter','return values and nested callees are not proven detached or free of side effects'],sourceClosureProven:false,runtimeVerified:false,defaultAdmissionChanged:false,readyToApply:false};
 result.contentSha256=S.hash(result);return result;
}
function analyzeModule(text,{helpers=['lookupColour','setClothingFilter'],parameter='options',fields=[]}={}){
 if(!Array.isArray(helpers)||!helpers.length||helpers.length>32||new Set(helpers).size!==helpers.length||helpers.some(n=>typeof n!=='string'||!/^[A-Za-z_$][\w$]*$/.test(n)||['__proto__','constructor','prototype'].includes(n)))throw Error('helper-selection-invalid');
 const ast=parse(text),wanted=new Set(helpers),definitions=new Map(helpers.map(n=>[n,[]])),bindings=new Map(helpers.map(n=>[n,[]])),methods=[],callsByOffset=new Map();
 walk(ast,n=>{
  if(n.type==='FunctionDeclaration'&&wanted.has(n.id?.name))definitions.get(n.id.name).push(n);
  if(n.type==='VariableDeclarator'||n.type==='CatchClause')walk(n.type==='VariableDeclarator'?n.id:n.param,p=>{if(p?.type==='Identifier'&&wanted.has(p.name))bindings.get(p.name).push(n.start);});
  if(['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(n.type))for(const p of n.params)walk(p,x=>{if(x?.type==='Identifier'&&wanted.has(x.name))bindings.get(x.name).push(p.start);});
  if(n.type==='AssignmentExpression'||n.type==='UpdateExpression'||n.type==='UnaryExpression'&&n.operator==='delete'){
   const node=n.type==='AssignmentExpression'?n.left:n.argument,target=member(node);for(const name of helpers)if([name,'window.'+name,'globalThis.'+name].includes(target))bindings.get(name).push(n.start);
   if(['ArrayPattern','ObjectPattern'].includes(node.type))walk(node,x=>{if(x.type==='Identifier'&&wanted.has(x.name))bindings.get(x.name).push(n.start);});
   if(node.type==='MemberExpression'&&['window','globalThis'].includes(node.object?.name)&&node.computed)for(const name of helpers)bindings.get(name).push(n.start);
  }
  if(n.type==='Property'&&!n.computed&&(n.key.name||n.key.value)==='preprocess')methods.push(n);
  if(n.type==='CallExpression'){
   callsByOffset.set(n.start,n);
   if(['eval','Function'].includes(member(n.callee))||n.arguments.some(a=>a.type==='Identifier'&&['window','globalThis'].includes(a.name)))for(const name of helpers)bindings.get(name).push(n.start);
  }
  if(n.type==='NewExpression'&&member(n.callee)==='Function')for(const name of helpers)bindings.get(name).push(n.start);
 });
 const contracts=[],gaps=[];
 for(const name of helpers){const candidates=definitions.get(name);if(candidates.length!==1||!ast.body.includes(candidates[0])||bindings.get(name).length){gaps.push({name,reason:'helper-binding-not-unique-unmodified-top-level',definitions:candidates.length,bindingWrites:bindings.get(name)});continue;}
  const n=candidates[0];try{contracts.push({...project(text.slice(n.start,n.end),{parameter,fields}),moduleOffset:n.start});}catch(e){gaps.push({name,reason:String(e.message)});}
 }
 const links=[];let method=null;
 if(methods.length!==1)gaps.push({name:'preprocess',reason:'method-not-unique'});
 else{const n=methods[0];try{
  method=O.analyze(text.slice(n.start,n.end),{fields});const byName=new Map(contracts.map(c=>[c.name,c]));
  for(const call of method.calls){const helper=byName.get(call.name),original=callsByOffset.get(n.start+call.offset);if(!helper||!original)continue;
   const argument=original.arguments[helper.parameterIndex];if(original.optional||original.callee.type!=='Identifier'||argument?.type!=='Identifier'||argument.name!==method.parameter){gaps.push({name:helper.name,reason:'whole-parameter-call-not-bound',offset:original.start});continue;}
   const directRoots=[...new Set(helper.footprint.writes.map(w=>w.path[0]).filter(v=>typeof v==='string'))].sort(),dynamicRoot=helper.footprint.writes.some(w=>!w.path.length||w.path[0]===null);
   links.push({callee:helper.name,offset:original.start,helperSourceSha256:helper.sourceSha256,helperBodyAstSha256:helper.bodyAstSha256,directWriteRoots:directRoots,dynamicRoot,protectedDirectWrites:helper.footprint.protectedFields.filter(f=>f.directWrites.length||f.potentialWrites.length).map(f=>f.field),pendingCalls:[...new Set(helper.footprint.calls.filter(c=>!c.reviewedPrimitiveCall).map(c=>c.name))].sort(),status:'direct-helper-footprint-linked-not-closed'});
  }
 }catch(e){gaps.push({name:'preprocess',reason:String(e.message)});}}
 const names=new Set(contracts.map(c=>c.name)),frontier=new Map();for(const c of contracts)for(const call of c.footprint.calls.filter(c=>!c.reviewedPrimitiveCall)){
  if(!frontier.has(call.name))frontier.set(call.name,{callee:call.name,usedBy:[],sourceFootprintAvailable:names.has(call.name),effectClosureProven:false});const dependency=frontier.get(call.name);if(!dependency.usedBy.includes(c.name))dependency.usedBy.push(c.name);
 }
 const result={schemaVersion:1,kind:'module-helper-effect-diagnostics',sourceSha256:S.hash(text),implementationSha256:implementationHash(),effectImplementationSha256:O.implementationHash(),contracts,links,gaps,method,dependencyFrontier:[...frontier.values()],preconditions:['ordinary data properties and unmodified primitives','other arguments and global objects must not alias the selected object','live helper bindings must match recorded source','nested callee effects and return-value ownership must be checked'].map(condition=>({condition,status:'unverified'})),scope:'direct effects only; gaps lists binding/projection failures, not all proof gaps; no model selection or runtime binding proof',rulesCreated:0,diagnosticsResolved:0,gradePromotions:0,sourceClosureProven:false,runtimeVerified:false,defaultAdmissionChanged:false,readyToApply:false};
 result.contentSha256=S.hash(result);return result;
}
module.exports={project,analyzeModule,implementationHash};
