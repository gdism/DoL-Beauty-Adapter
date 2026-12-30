/* Syntax-only indirect source references. No call/binding or runtime closure proof. */
'use strict';
const acorn=require('../vendor/acorn/acorn.js'),crypto=require('crypto');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const key=n=>n?.type==='Identifier'?n.name:n?.type==='Literal'&&typeof n.value==='string'?n.value:null;
function member(n){
 if(n?.type==='ThisExpression')return 'this';if(n?.type==='Identifier')return n.name;
 if(n?.type!=='MemberExpression')return null;const a=member(n.object),b=n.computed?(n.property.type==='Literal'?String(n.property.value):null):key(n.property);return a&&b!==null?a+'.'+b:null;
}
function analyze(source,{sourcePath='synthetic.js',sourceSha256=hash(source)}={}){
 const ast=acorn.parse(source,{ecmaVersion:2025,sourceType:'script',allowReturnOutsideFunction:true}),references=[],calls=[],functions=[];
 for(const n of ast.body)if(n.type==='FunctionDeclaration')functions.push(n);
 const counts=new Map();for(const f of functions)counts.set(f.id.name,(counts.get(f.id.name)||0)+1);
 function visit(n,stack=[]){
  if(!n||typeof n!=='object')return;
  if(['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(n.type))stack=[...stack,n];
  if(n.type==='CallExpression'&&n.callee.type==='Identifier')calls.push(n);
  const layers=n.type==='MemberExpression'?n.object:null;
  if(n.type==='MemberExpression'&&['src','masksrc'].includes(n.computed?(n.property.type==='Literal'?n.property.value:null):key(n.property))&&layers?.type==='MemberExpression'&&layers.object?.type==='MemberExpression'&&member(layers.object)?.endsWith('.layers')){
   const value=layers.computed?layers.property:null,selector=!layers.computed?{kind:'literal',value:key(layers.property)}:value?.type==='Literal'&&typeof value.value==='string'?{kind:'literal',value:value.value}:{kind:'dynamic',expression:source.slice(layers.property.start,layers.property.end)};
   const factory=stack.find(f=>functions.includes(f)),parameter=value?.type==='Identifier'?factory?.params.findIndex(p=>p.type==='Identifier'&&p.name===value.name):-1;
   const shadowed=parameter>=0&&stack.slice(stack.indexOf(factory)+1).some(f=>f.params.some(p=>p.type==='Identifier'&&p.name===value.name));
   references.push({sourcePath,sourceSha256,offset:n.start,expressionSha256:hash(source.slice(n.start,n.end)),receiver:source.slice(layers.object.start,layers.object.end),field:n.computed?n.property.value:key(n.property),selector,...(factory&&parameter>=0&&!shadowed&&counts.get(factory.id.name)===1?{factoryCandidate:{name:factory.id.name,parameterIndex:parameter,parameterName:value.name}}:{}),bindingProven:false,runtimeDomainProven:false});
  }
  for(const[k,v]of Object.entries(n))if(!['start','end','raw','loc'].includes(k)){if(Array.isArray(v))v.forEach(x=>visit(x,stack));else if(v&&typeof v==='object')visit(v,stack);}
 }
 visit(ast);
 for(const r of references)if(r.factoryCandidate){
  const {name,parameterIndex}=r.factoryCandidate;r.callCandidates=calls.filter(c=>c.callee.name===name).map(c=>({offset:c.start,callSha256:hash(source.slice(c.start,c.end)),selectorLiteral:c.arguments[parameterIndex]?.type==='Literal'&&typeof c.arguments[parameterIndex].value==='string'?c.arguments[parameterIndex].value:null,bindingProven:false}));
 }
 return {sourcePath,sourceSha256,references,scope:'syntactic references and call candidates only; aliases, writes, closures and dynamic factories remain unresolved',runtimeDomainProven:false};
}
module.exports={analyze};
