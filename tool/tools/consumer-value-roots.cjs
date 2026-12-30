/* Syntax-only return-value dependency classes; no value/domain or binding proof. */
'use strict';
const crypto=require('crypto'),A=require('../vendor/acorn/acorn.js'),D=require('./direct-layer-fields.cjs'),F=require('./layer-factories.cjs');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex'),normalize=s=>s.replace(/\r\n?/g,'\n').trim(),isFunction=n=>['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(n?.type);
function analyze(source,{sourcePath='synthetic.js',sourceSha256=hash(source),maxRecords=4096,maxNodes=500000}={}){
 if(typeof source!=='string'||Buffer.byteLength(source)>4*1024*1024||hash(source)!==sourceSha256||typeof sourcePath!=='string'||!sourcePath||sourcePath.length>4096)throw Error('consumer-roots-source-binding');
 if(!Number.isSafeInteger(maxRecords)||maxRecords<1||maxRecords>8192||!Number.isSafeInteger(maxNodes)||maxNodes<1||maxNodes>2000000)throw Error('consumer-roots-budget');
 let visited=0;const tick=()=>{if(++visited>maxNodes)throw Error('consumer-roots-node-budget');},functions=new Map();
 function walk(n,parent){if(!n||typeof n!=='object')return;tick();if(isFunction(n)){const start=parent?.type==='Property'&&parent.method?parent.start:n.start;functions.set(start+':'+n.end,{node:n,hash:hash(normalize(source.slice(start,n.end)))});}for(const[k,v]of Object.entries(n))if(!['start','end','raw','loc'].includes(k)&&v&&typeof v==='object')Array.isArray(v)?v.forEach(c=>walk(c,n)):walk(v,n);}
 walk(A.parse(source,{ecmaVersion:2025}),null);
 const direct=D.analyze(source,{sourcePath,sourceSha256}),factory=F.analyze(source,{sourcePath,sourceSha256}),records=[],seen=new Set();
 const reference=n=>({start:n.start,end:n.end,sha256:hash(normalize(source.slice(n.start,n.end)))});
 function member(n){if(n?.type==='Identifier')return {root:n.name,parts:[]};if(n?.type!=='MemberExpression'||n.optional)return null;const base=member(n.object);if(!base)return null;const part=n.computed?n.property.type==='Literal'&&typeof n.property.value==='string'?n.property.value:'*':n.property.name;return {...base,parts:[...base.parts,part]};}
 for(const p of [...direct.consumers,...factory.consumers]){
  const key=JSON.stringify([p.id,p.range,p.closureBindings]);if(seen.has(key))continue;seen.add(key);if(records.length>=maxRecords)throw Error('consumer-roots-record-budget');
  const record={id:p.id,sourcePath,sourceSha256,range:p.range,functionHash:p.functionSourceHash,closureBindings:p.closureBindings||{},projectionConditions:p.conditions||[],roots:[],selectors:[],issues:[],bindingProven:false,valueDomainProven:false,readyToApply:false};records.push(record);
  if(!p.functionSourceHash){record.literal=p.literal;record.issues.push('non-function-projection-retained');continue;}
  const fn=functions.get(p.range.start+':'+p.range.end);if(!fn||fn.hash!==p.functionSourceHash){record.issues.push('function-range-or-hash-unresolved');continue;}
  record.functionSyntax={async:!!fn.node.async,generator:!!fn.node.generator,parameterKinds:fn.node.params.map(p=>p.type)};
  const params=fn.node.params.map(p=>p.type==='Identifier'?p.name:null),roots=new Map(),selectors=new Map(),unstable=new Set(),declarations=[];let dynamicScope=false;
  function names(n){if(!n)return [];if(n.type==='Identifier')return [n.name];if(n.type==='AssignmentPattern')return names(n.left);if(n.type==='RestElement')return names(n.argument);if(n.type==='ArrayPattern')return n.elements.flatMap(names);if(n.type==='ObjectPattern')return n.properties.flatMap(p=>names(p.type==='RestElement'?p.argument:p.value));return [];}
  for(const name of params)if(name&&params.filter(p=>p===name).length>1)unstable.add(name);
  function bindings(n){if(!n||typeof n!=='object')return;tick();let found=[];
   if(n.type==='VariableDeclarator')found=names(n.id);else if(n.type==='CatchClause')found=names(n.param);else if(isFunction(n)){found=[...(n.id?[n.id.name]:[]),...n.params.flatMap(names)];}
   for(const name of found){declarations.push({name,...reference(n)});if(params.includes(name))unstable.add(name);}
   const target=n.type==='AssignmentExpression'?n.left:n.type==='UpdateExpression'?n.argument:null;if(target?.type==='Identifier'&&params.includes(target.name))unstable.add(target.name);
   if(n.type==='WithStatement'||n.type==='CallExpression'&&n.callee.type==='Identifier'&&n.callee.name==='eval')dynamicScope=true;
   for(const[k,v]of Object.entries(n))if(!['start','end','raw','loc'].includes(k)&&v&&typeof v==='object')Array.isArray(v)?v.forEach(bindings):bindings(v);
  }
  bindings(fn.node.body);if(dynamicScope)for(const name of params)if(name)unstable.add(name);
  record.nameAnalysis={scope:'conservative name candidates only; nested scopes may cause extra ambiguity, no actual binding proof',ambiguousParameterNames:[...unstable],dynamicScope,declarations};
  function atom(kind,label,node,extra={}){const k=kind+':'+label;if(!roots.has(k))roots.set(k,{kind,label,occurrences:[]});roots.get(k).occurrences.push({...reference(node),...extra});}
  function value(n){if(!n)return;tick();
   if(n.type==='Literal'){atom('literal',typeof n.value==='string'?n.value:JSON.stringify(n.value),n);return;}
   if(n.type==='Identifier'){const i=params.indexOf(n.name),ambiguous=i>=0&&unstable.has(n.name);atom(ambiguous?'ambiguous-name':i>=0?'parameter':'unresolved-identifier',i>=0&&!ambiguous?'argument'+i:n.name,n);return;}
   if(n.type==='MemberExpression'){const m=member(n),i=m?params.indexOf(m.root):-1,ambiguous=i>=0&&unstable.has(m.root);atom(m?(ambiguous?'ambiguous-name-member':i>=0?'parameter-member':'unresolved-member'):'unknown-member',m?(i>=0&&!ambiguous?'argument'+i:m.root)+'.'+m.parts.join('.'):'computed-receiver',n);return;}
   if(n.type==='CallExpression'){const callee=member(n.callee);atom('call',callee?[callee.root,...callee.parts].join('.'):'dynamic-callee',n,{arguments:n.arguments.map(a=>({...reference(a),kind:a.type}))});return;}
   if(n.type==='ConditionalExpression'){selectors.set(n.test.start,reference(n.test));value(n.consequent);value(n.alternate);return;}
   if(n.type==='LogicalExpression'){selectors.set(n.left.start,reference(n.left));value(n.left);value(n.right);return;}
   if(n.type==='TemplateLiteral'){for(const q of n.quasis)if(q.value.cooked)atom('literal-fragment',q.value.cooked,q);n.expressions.forEach(value);return;}
   if(n.type==='BinaryExpression'&&n.operator==='+'){value(n.left);value(n.right);return;}
   atom('unknown-value',n.type,n);
  }
  function returns(n){if(!n)return;tick();if(n.type==='ReturnStatement'){value(n.argument);return;}if(isFunction(n)||['ClassDeclaration','ClassExpression'].includes(n.type))return;for(const[k,v]of Object.entries(n))if(!['start','end','raw','loc'].includes(k)&&v&&typeof v==='object')Array.isArray(v)?v.forEach(returns):returns(v);}
  if(fn.node.body.type==='BlockStatement')returns(fn.node.body);else value(fn.node.body);
  record.roots=[...roots.values()];record.selectors=[...selectors.values()];if(!record.roots.length)record.issues.push('no-explicit-return-data-roots');
 }
 const grouped=new Map();for(const record of records)for(const root of record.roots){const key=root.kind+':'+root.label;if(!grouped.has(key))grouped.set(key,{kind:root.kind,label:root.label,consumers:[]});grouped.get(key).consumers.push({id:record.id,sourcePath,sourceSha256,functionHash:record.functionHash});}
 return {template:'consumer-return-data-roots-v1',templateVersion:1,sourcePath,sourceSha256,records,groups:[...grouped.values()],projectionIssues:[...direct.issues,...factory.issues],scope:'all supplied direct/factory projections accounted for; syntax-only return data roots, selectors and argument ranges; call names, parameters and captures do not prove actual bindings, final values, reachability or complete dependencies; nested functions are separate scopes',sourceClosureProven:false,valueDomainProven:false,readyToApply:false,newApplicationAdmissions:0};
}
module.exports={analyze};
