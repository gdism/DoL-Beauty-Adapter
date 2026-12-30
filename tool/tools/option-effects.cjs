/* Conservative method-local option footprint. Never execute source or activate rules. */
'use strict';
const fs=require('fs'),acorn=require('../vendor/acorn/acorn.js'),S=require('./source-contracts.cjs');
const forbidden=new Set(['__proto__','prototype','constructor']);
const member=n=>n?.type==='Identifier'?n.name:n?.type==='MemberExpression'&&!n.computed&&!n.optional&&n.property.type==='Identifier'&&member(n.object)?member(n.object)+'.'+n.property.name:null;
const implementationHash=()=>S.hash(fs.readFileSync(__filename));
function analyze(text,{fields=[]}={}){
 if(typeof text!=='string'||!Array.isArray(fields)||fields.length>128||new Set(fields).size!==fields.length||fields.some(k=>typeof k!=='string'||!/^[A-Za-z_$][\w$]*$/.test(k)||forbidden.has(k)))throw Error('option-effect-input-invalid');
 const ast=acorn.parse('({'+text+'})',{ecmaVersion:2025}),object=ast.body[0]?.expression,p=object?.properties?.[0],fn=p?.value;
 if(ast.body.length!==1||object?.type!=='ObjectExpression'||object.properties.length!==1||p.type!=='Property'||!p.method||p.computed||p.kind!=='init'||fn?.type!=='FunctionExpression'||fn.async||fn.generator||fn.params.length!==1||fn.params[0].type!=='Identifier')throw Error('option-effect-method-unreviewed');
 const parameter=fn.params[0].name,effects=[],calls=[],hazards=[],reads=new Set(),assumptions=new Set(['ordinary data properties; no getters or proxies','method-local syntax only; caller aliases and global dependencies unproved']);
 const hazard=(kind,n,detail=null)=>hazards.push({kind,offset:n.start-2,detail});
 function path(n){
  if(n?.type==='Identifier'&&n.name===parameter)return [];
  if(n?.type!=='MemberExpression')return null;const base=path(n.object);if(!base)return null;
  const key=!n.computed&&n.property.type==='Identifier'?n.property.name:n.computed&&n.property.type==='Literal'&&typeof n.property.value==='string'?n.property.value:null;
  return [...base,key];
 }
 function contains(n){if(!n||typeof n!=='object')return false;if(n.type==='Identifier'&&n.name===parameter)return true;return Object.entries(n).some(([k,v])=>!['start','end','loc','raw'].includes(k)&&(Array.isArray(v)?v.some(contains):v&&typeof v==='object'&&contains(v)));}
 function write(n,kind,origin){const parts=path(n);if(parts===null){hazard('other-write-or-alias-effects',origin);return;}effects.push({kind,path:parts,offset:origin.start-2,targetSource:text.slice(n.start-2,n.end-2)});if(!parts.length)hazard('parameter-reassignment',origin);else if(parts.includes(null)||parts.some(k=>forbidden.has(k)))hazard('dynamic-or-prototype-write',origin);}
 function visit(n,parent,key){
  if(!n||typeof n!=='object')return;
  if(['FunctionExpression','FunctionDeclaration','ArrowFunctionExpression','ClassDeclaration','ClassExpression','WithStatement','CatchClause'].includes(n.type)){hazard('nested-or-shadowing-scope',n);return;}
  if(['AwaitExpression','YieldExpression','NewExpression','TaggedTemplateExpression','SpreadElement'].includes(n.type))hazard('unreviewed-effect-syntax',n,n.type);
  if(n.type==='MemberExpression'){
   const parts=path(n);if(parts){if(parts[0])reads.add(parts[0]);if(parts.includes(null)||parts.some(k=>forbidden.has(k)))hazard('dynamic-or-prototype-access',n);}
  }
  if(n.type==='AssignmentExpression'){
   write(n.left,n.operator==='='?'assign':'read-modify-write',n);
   if(contains(n.right)&&path(n.left)===null)hazard('option-value-escapes-via-assignment',n);
  }
  if(n.type==='UpdateExpression')write(n.argument,'update',n);
  if(n.type==='UnaryExpression'&&n.operator==='delete')write(n.argument,'delete',n);
  if(n.type==='VariableDeclarator'){if(contains(n.init))hazard('option-value-local-alias',n);if(contains(n.id))hazard('parameter-local-rebinding',n);if(n.id.type!=='Identifier'||n.id.name==='Math')hazard('unreviewed-local-binding',n);}
  if(n.type==='ReturnStatement'&&contains(n.argument)&&path(n.argument)===null)hazard('option-value-escapes-via-return-expression',n);
  if(n.type==='CallExpression'){
   const name=member(n.callee),math=/^Math\.(min|max|floor|ceil|round|abs|trunc|sign)$/.test(name||''),array=n.callee?.type==='MemberExpression'&&!n.callee.computed&&!n.callee.optional&&n.callee.property.name==='includes'&&n.callee.object.type==='ArrayExpression'&&n.callee.object.elements.every(e=>e?.type==='Literal'&&['string','number','boolean'].includes(typeof e.value))&&n.arguments.length===1;
   const safe=!n.optional&&!n.arguments.some(a=>a.type==='SpreadElement')&&(math&&parameter!=='Math'||array);
   calls.push({name:name||n.callee.type,offset:n.start-2,calleeSource:text.slice(n.callee.start-2,n.callee.end-2),reviewedPrimitiveCall:safe});
   if(!safe)hazard('unknown-call-effects',n,name||n.callee.type);
   else assumptions.add(math?'unmodified native Math functions and primitive numeric arguments':'unmodified Array.prototype.includes on literal arrays');
   if(n.arguments.some(a=>{const p=path(a);return p&&p.length===0;}))hazard('whole-option-object-passed',n,name);
  }
  // A bare object reference is an escape unless it is a member base, an ordinary
  // return, a local binding already flagged, or the target of a flagged write.
  if(n.type==='Identifier'&&n.name===parameter){
   const allowed=parent?.type==='MemberExpression'&&key==='object'||parent?.type==='ReturnStatement'&&key==='argument'||parent?.type==='VariableDeclarator'&&key==='init'||parent?.type==='AssignmentExpression'&&key==='left';
   if(!allowed)hazard('bare-option-object-use',n,parent?.type||null);
  }
  for(const [k,v]of Object.entries(n))if(!['start','end','loc','raw'].includes(k)){if(Array.isArray(v))v.forEach(x=>visit(x,n,k));else if(v&&typeof v==='object')visit(v,n,k);}
 }
 visit(fn.body,null,null);
 const unique=rows=>[...new Map(rows.map(r=>[S.hash(r),r])).values()],uncertainties=unique(hazards),writes=unique(effects);
 const result={schemaVersion:1,kind:'method-local-option-effects',method:p.key.name||p.key.value,parameter,sourceSha256:S.hash(text),implementationSha256:implementationHash(),reads:[...reads].sort(),writes,calls:unique(calls),uncertainties,assumptions:[...assumptions],protectedFields:fields.map(field=>{
  const directWrites=writes.filter(w=>w.path[0]===field),potentialWrites=writes.filter(w=>!w.path.length||w.path[0]===null);return {field,directWrites,potentialWrites,status:directWrites.length?'direct-write-present':potentialWrites.length?'dynamic-write-unresolved':uncertainties.length?'indirect-effects-unresolved':'no-direct-write-in-reviewed-method'};
 }),methodLocalAnalysisComplete:!uncertainties.length,sourceClosureProven:false,runtimeVerified:false,rulesCreated:0,defaultAdmissionChanged:false,readyToApply:false};
 result.contentSha256=S.hash(result);return result;
}
module.exports={analyze,implementationHash};
