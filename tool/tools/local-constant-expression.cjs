/* Static primitive const bindings only. Never re-read a stateful initializer at use. */
'use strict';
const A=require('../vendor/acorn/acorn.js'),P=require('./path-expressions.cjs'),crypto=require('crypto');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex'),norm=s=>s.replace(/\r\n?/g,'\n').trim();
const functions=new Set(['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression']);
function project({source,sourcePath='synthetic.js',sourceSha256,range,functionHash,expression,maxNodes=200000}={}){
 if(typeof source!=='string'||Buffer.byteLength(source)>4*1024*1024||hash(source)!==sourceSha256||typeof sourcePath!=='string'||!sourcePath||!range||!expression||![range.start,range.end,expression.start,expression.end].every(Number.isSafeInteger)||range.start<0||range.end>source.length||range.start>=range.end||expression.start<range.start||expression.end>range.end||expression.start>=expression.end||hash(norm(source.slice(range.start,range.end)))!==functionHash||expression.sha256&&hash(norm(source.slice(expression.start,expression.end)))!==expression.sha256)throw Error('local-constant-source-binding');
 if(!Number.isSafeInteger(maxNodes)||maxNodes<1||maxNodes>1000000)throw Error('local-constant-node-budget');
 let remaining=maxNodes;const parents=new Map(),nodes=[],matches=[];
 function walk(n,parent){if(!n||typeof n!=='object')return;if(--remaining<0)throw Error('local-constant-node-budget');parents.set(n,parent);nodes.push(n);if(functions.has(n.type)&&(parent?.type==='Property'&&parent.method?parent.start:n.start)===range.start&&n.end===range.end)matches.push(n);for(const[k,v]of Object.entries(n))if(!['start','end','raw','loc'].includes(k)&&v&&typeof v==='object')Array.isArray(v)?v.forEach(c=>walk(c,n)):walk(v,n);}
 walk(A.parse(source,{ecmaVersion:2025}),null);if(matches.length!==1)throw Error('local-constant-function-range');const fn=matches[0];
 if(fn.async||fn.generator||fn.params.length!==1||fn.params[0].type!=='Identifier'||fn.body.type!=='BlockStatement')throw Error('local-constant-function-shape');
 const parameter=fn.params[0].name,inside=n=>n.start>=fn.body.start&&n.end<=fn.body.end,local=nodes.filter(inside),targets=local.filter(n=>n.start===expression.start&&n.end===expression.end);
 if(targets.length!==1)throw Error('local-constant-expression-range');const target=targets[0];
 const ref=n=>({start:n.start,end:n.end,sha256:hash(norm(source.slice(n.start,n.end)))}),ancestor=(a,n)=>{for(;n;n=parents.get(n))if(a===n)return true;return false;};
 for(let n=parents.get(target);n&&n!==fn;n=parents.get(n))if(functions.has(n.type))throw Error('local-constant-nested-use');
 if(local.some(n=>n.type==='WithStatement'||n.type==='CallExpression'&&n.callee.type==='Identifier'&&n.callee.name==='eval'))throw Error('local-constant-dynamic-scope');
 function names(n){if(!n)return [];if(n.type==='Identifier')return [n.name];if(n.type==='RestElement')return names(n.argument);if(n.type==='AssignmentPattern')return names(n.left);if(n.type==='ArrayPattern')return n.elements.flatMap(names);if(n.type==='ObjectPattern')return n.properties.flatMap(p=>names(p.type==='RestElement'?p.argument:p.value));return [];}
 const definitions=new Map();function define(name,node){if(!definitions.has(name))definitions.set(name,[]);definitions.get(name).push(node);}
 define(parameter,fn.params[0]);
 for(const n of local){if(n.type==='VariableDeclarator')for(const name of names(n.id))define(name,n);if(functions.has(n.type)){if(n.id)define(n.id.name,n);for(const p of n.params)for(const name of names(p))define(name,p);}if(n.type==='CatchClause')for(const name of names(n.param))define(name,n.param);if(n.type==='ClassDeclaration'&&n.id)define(n.id.name,n);}
 const records=new Map(),active=new Set(),gaps=[];
 function reject(code,n,name){const error=Error(code+(name?':'+name:''));error.record={code,...ref(n),...(name?{name}:{})};throw error;}
 function resolve(name,use){
  if(records.has(name)){const saved=records.get(name);if(!ancestor(saved.block,use)||saved.node.end>use.start)reject('constant-does-not-dominate',use,name);return;}
  const defs=definitions.get(name)||[];if(defs.length!==1)reject('constant-binding-not-unique',use,name);const d=defs[0],declaration=parents.get(d),block=parents.get(declaration);
  if(d.type!=='VariableDeclarator'||d.id.type!=='Identifier'||declaration?.type!=='VariableDeclaration'||declaration.kind!=='const'||block?.type!=='BlockStatement'||!d.init)reject('not-plain-block-const',use,name);
  // The complete declaration must precede the use. For-loop/switch/catch scopes are not inferred.
  if(!ancestor(block,use)||declaration.end>use.start)reject('constant-does-not-dominate',use,name);
  for(let n=block;n&&n!==fn;n=parents.get(n))if(functions.has(n.type))reject('constant-cross-function',use,name);
  if(active.has(name))reject('constant-cycle',use,name);active.add(name);
  try{staticExpression(d.init);const rec={name,node:d,block,declaration:ref(declaration),initializer:ref(d.init)};records.set(name,rec);}catch(e){if(e.record&&!e.record.pendingBinding)e.record.pendingBinding={name,declaration:ref(declaration),initializer:ref(d.init),requiresOriginalDeclarationState:true};throw e;}finally{active.delete(name);}
 }
 function staticExpression(n){switch(n.type){
  case 'Literal':if(n.regex||n.value!==null&&!['string','number','boolean'].includes(typeof n.value)||typeof n.value==='number'&&!Number.isFinite(n.value))reject('non-primitive-constant',n);return;
  case 'Identifier':if(n.name===parameter)reject('state-dependent-initializer',n,n.name);return resolve(n.name,n);
  case 'TemplateLiteral':for(const e of n.expressions)staticExpression(e);return;
  case 'UnaryExpression':if(!['!','+','-','~','typeof','void'].includes(n.operator))reject('non-static-initializer',n);return staticExpression(n.argument);
  case 'BinaryExpression':case 'LogicalExpression':staticExpression(n.left);staticExpression(n.right);return;
  case 'ConditionalExpression':staticExpression(n.test);staticExpression(n.consequent);staticExpression(n.alternate);return;
  default:reject('stateful-or-unsupported-initializer',n);
 }}
 function references(n,parent){if(!n||typeof n!=='object')return;if(functions.has(n.type))reject('nested-expression-function',n);if(n.type==='Identifier'){
   if(parent?.type==='MemberExpression'&&parent.property===n&&!parent.computed||parent?.type==='Property'&&parent.key===n&&!parent.computed&&!parent.shorthand)return;
   if(n.name===parameter){if((definitions.get(parameter)||[]).length!==1)reject('parameter-shadowed',n);return;}
   resolve(n.name,n);return;
  }for(const[k,v]of Object.entries(n))if(!['start','end','raw','loc'].includes(k)&&v&&typeof v==='object')Array.isArray(v)?v.forEach(c=>references(c,n)):references(v,n);
 }
 try{references(target,null);}catch(e){if(!e.record)throw e;gaps.push(e.record);}
 if(gaps.length)return {template:'source-local-constant-expression-v1',templateVersion:1,sourcePath,sourceSha256,range,functionHash,expression:ref(target),gaps,projected:false,sourceClosureProven:false,runtimeVerified:false,readyToApply:false};
 const ordered=[...records.values()].sort((a,b)=>a.node.start-b.node.start),declarations=ordered.map(r=>'const '+r.name+'=('+source.slice(r.node.init.start,r.node.init.end)+');').join('');
 const generatedSource='function __local_constant_value('+parameter+'){'+declarations+'return ('+source.slice(target.start,target.end)+');}',program=P.compile({source:generatedSource});
 // A second pure program evaluates each constant with no state parameter at all.
 const constants=ordered.map(r=>{const generated='function __static_constant(){'+declarations+'return '+r.name+';}',value=P.compile({source:generated}).evaluate(undefined).value;if(value!==null&&!['undefined','string','number','boolean'].includes(typeof value))throw Error('local-constant-value-domain');return {name:r.name,declaration:r.declaration,initializer:r.initializer,value:{type:value===null?'null':typeof value,...(value===undefined?{}:{value:Object.is(value,-0)?'-0':value})}};});
 return {template:'source-local-constant-expression-v1',templateVersion:1,sourcePath,sourceSha256,range,functionHash,expression:ref(target),parameter,constants,generatedSource,programProof:program.proof,programProofHash:program.proofHash,gaps:[],projected:true,scope:'static primitive block const projection; invocation, live bindings, mutable options and publication effects remain separate',sourceClosureProven:false,runtimeVerified:false,readyToApply:false};
}
module.exports={project};
