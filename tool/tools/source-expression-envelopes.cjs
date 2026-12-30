/* Source-conditional string coercion bounds; unknown selectors need no guessed value. */
'use strict';
const A=require('../vendor/acorn/acorn.js'),C=require('./preserving-consumer-audit.cjs'),crypto=require('crypto');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex'),norm=s=>s.replace(/\r\n?/g,'\n').trim(),functions=new Set(['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression']);
function analyze({source,sourcePath='synthetic.js',sourceSha256,range,functionHash,expression,maxNodes=200000}={}){
 if(typeof source!=='string'||Buffer.byteLength(source)>4*1024*1024||hash(source)!==sourceSha256||typeof sourcePath!=='string'||!sourcePath||!range||!expression||![range.start,range.end,expression.start,expression.end].every(Number.isSafeInteger)||range.start<0||range.end>source.length||range.start>=range.end||expression.start<range.start||expression.end>range.end||expression.start>=expression.end||hash(norm(source.slice(range.start,range.end)))!==functionHash||expression.sha256&&hash(norm(source.slice(expression.start,expression.end)))!==expression.sha256)throw Error('expression-envelope-source-binding');
 if(!Number.isSafeInteger(maxNodes)||maxNodes<1||maxNodes>1000000)throw Error('expression-envelope-budget');
 let budget=maxNodes;const nodes=[],parents=new Map(),matches=[];
 function walk(n,parent){if(!n||typeof n!=='object')return;if(--budget<0)throw Error('expression-envelope-budget');nodes.push(n);parents.set(n,parent);if(functions.has(n.type)&&(parent?.type==='Property'&&parent.method?parent.start:n.start)===range.start&&n.end===range.end)matches.push(n);for(const[k,v]of Object.entries(n))if(!['start','end','raw','loc'].includes(k)&&v&&typeof v==='object')Array.isArray(v)?v.forEach(c=>walk(c,n)):walk(v,n);}
 walk(A.parse(source,{ecmaVersion:2025}),null);if(matches.length!==1)throw Error('expression-envelope-function-range');const fn=matches[0];
 const ref=n=>({start:n.start,end:n.end,sha256:hash(norm(source.slice(n.start,n.end)))}),within=n=>n.start>=fn.body.start&&n.end<=fn.body.end,local=nodes.filter(within),targets=local.filter(n=>n.start===expression.start&&n.end===expression.end),ancestor=(a,n)=>{for(;n;n=parents.get(n))if(n===a)return true;return false;};
 if(targets.length!==1)throw Error('expression-envelope-expression-range');const target=targets[0];for(let n=parents.get(target);n&&n!==fn;n=parents.get(n))if(functions.has(n.type))throw Error('expression-envelope-nested-use');
 const gaps=[],definitions=new Map(),selected=new Map(),seen=new Set();
 function names(n){if(!n)return [];if(n.type==='Identifier')return [n.name];if(n.type==='RestElement')return names(n.argument);if(n.type==='AssignmentPattern')return names(n.left);if(n.type==='ArrayPattern')return n.elements.flatMap(names);if(n.type==='ObjectPattern')return n.properties.flatMap(p=>names(p.type==='RestElement'?p.argument:p.value));return [];}
 function define(name,node){if(!definitions.has(name))definitions.set(name,[]);definitions.get(name).push(node);}
 for(const p of fn.params)for(const name of names(p))define(name,p);
 if(fn.id)define(fn.id.name,fn);
 for(const n of local){if(n.type==='VariableDeclarator')for(const name of names(n.id))define(name,n);if(functions.has(n.type)){if(n.id)define(n.id.name,n);for(const p of n.params)for(const name of names(p))define(name,p);}if(n.type==='CatchClause')for(const name of names(n.param))define(name,n.param);if(['ClassDeclaration','ClassExpression'].includes(n.type)&&n.id)define(n.id.name,n);}
 let dynamic=fn.async||fn.generator||fn.params.some(p=>p.type!=='Identifier');
 for(const n of local)if(n.type==='WithStatement'||n.type==='CallExpression'&&n.callee.type==='Identifier'&&n.callee.name==='eval')dynamic=true;
 function references(n,parent){if(!n||typeof n!=='object'||functions.has(n.type))return;if(n.type==='Identifier'){
   if(parent?.type==='MemberExpression'&&parent.property===n&&!parent.computed||parent?.type==='Property'&&parent.key===n&&!parent.computed&&!parent.shorthand)return;
   const name=n.name,defs=definitions.get(name)||[];if(defs.length!==1)return;const d=defs[0],decl=parents.get(d),block=parents.get(decl);
   if(d.type!=='VariableDeclarator'||d.id.type!=='Identifier'||decl?.type!=='VariableDeclaration'||decl.kind!=='const'||block?.type!=='BlockStatement'||!d.init)return;
   if(!ancestor(block,n)||decl.end>n.start){gaps.push({code:'constant-not-dominating',name,...ref(n)});return;}
   for(let p=block;p&&p!==fn;p=parents.get(p))if(functions.has(p.type))return;
   // Const identity does not make object data immutable. These are shape bounds,
   // not substitution for evaluation. Unsupported initializer shapes become wild.
   if(seen.has(name))return;seen.add(name);selected.set(name,{name,declarator:d,declaration:ref(decl),initializer:ref(d.init)});references(d.init,null);return;
  }for(const[k,v]of Object.entries(n))if(!['start','end','raw','loc'].includes(k)&&v&&typeof v==='object')Array.isArray(v)?v.forEach(c=>references(c,n)):references(v,n);
 }
 references(target,null);
 // Unknown identifiers must remain unknown even when named undefined: shadowing
 // outside the selected function is not established by this source-local scan.
 const unknownUndefined={type:'Identifier',name:'undefined'};
 const coercions=new Map();
 function terminal(n,active=new Set()){
  if(--budget<0)throw Error('expression-envelope-budget');
  if(n.type==='Literal'&&!n.regex&&(n.value===null||['string','number','boolean','bigint'].includes(typeof n.value))){const value=String(n.value);coercions.set(n.start,{...ref(n),inputType:n.value===null?'null':typeof n.value,stringValue:value});return {...n,value,raw:JSON.stringify(value)};}
  if(n.type==='ConditionalExpression')return {...n,consequent:terminal(n.consequent,active),alternate:terminal(n.alternate,active)};
  if(n.type==='LogicalExpression')return {...n,left:terminal(n.left,active),right:terminal(n.right,active)};
  if(n.type==='Identifier'&&selected.has(n.name)&&!active.has(n.name))return terminal(selected.get(n.name).declarator.init,new Set([...active,n.name]));
  // Never push primitive conversion through binary +: it may perform numeric
  // addition before the outer string conversion. Other shapes remain unknown.
  return n;
 }
 const data=terminal(target);
 const statements=[...selected.values()].sort((a,b)=>a.declarator.start-b.declarator.start).map(r=>({type:'VariableDeclaration',kind:'const',declarations:[r.declarator]}));
 const wrapper={type:'FunctionExpression',params:[...fn.params,unknownUndefined],async:false,generator:false,body:{type:'BlockStatement',body:[...statements,{type:'ReturnStatement',argument:{type:'TemplateLiteral',quasis:[{type:'TemplateElement',value:{cooked:'',raw:''},tail:false},{type:'TemplateElement',value:{cooked:'',raw:''},tail:true}],expressions:[data]}}]}};
 const envelopes=dynamic?[[null]]:C.pathEnvelopes(wrapper);
 return {template:'source-string-expression-envelopes-v1',templateVersion:2,sourcePath,sourceSha256,range,functionHash,expression:ref(target),constants:[...selected.values()].map(({name,declaration,initializer})=>({name,declaration,initializer})),terminalPrimitiveCoercions:[...coercions.values()],envelopes,gaps:[...gaps,...(dynamic?[{code:'dynamic-or-nonordinary-scope'}]:[])],scope:'overapproximation of string coercion when this exact source expression executes; unknown branches/calls remain wild; not binding, invocation, alias, lifecycle or application proof',sourceClosureProven:false,runtimeVerified:false,readyToApply:false};
}
module.exports={analyze};
