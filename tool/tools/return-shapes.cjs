/* Own-key domains of explicit fresh-object returns; not value or effect proofs. */
'use strict';
const acorn=require('../vendor/acorn/acorn.js'),crypto=require('crypto');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex'),fn=n=>['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(n?.type);
const key=p=>!p.computed&&p.key.type==='Identifier'?p.key.name:p.key.type==='Literal'&&['string','number','boolean','bigint'].includes(typeof p.key.value)?String(p.key.value):p.key.type==='Literal'&&p.key.value===null?'null':null;
function ownKeys(node,source=''){
 let fuel=4096;const reasons=new Set(),requirements=new Map();
 const unknown=reason=>{reasons.add(reason);return null;};
 const union=(a,b)=>a&&b?new Set([...a,...b]):null;
 function shape(n,spread=false,depth=0){
  if(!n||--fuel<0||depth>32)return unknown('shape-budget-or-missing-node');
  if(n.type==='ConditionalExpression')return union(shape(n.consequent,spread,depth+1),shape(n.alternate,spread,depth+1));
  if(spread&&n.type==='LogicalExpression'&&n.operator==='&&'){
   // Unknown truthiness values need a type premise; do not assume that the
   // short-circuited operand contributes no own keys in every host context.
   const primitive=x=>x?.type==='Literal'&&(x.value===null||['string','number','boolean','bigint'].includes(typeof x.value))||['UnaryExpression','BinaryExpression','UpdateExpression','TemplateLiteral'].includes(x?.type);
   if(!primitive(n.left)&&!['ObjectExpression','ArrayExpression','FunctionExpression','ArrowFunctionExpression'].includes(n.left.type)){
    const expression=source.slice(n.left.start,n.left.end),id=hash(expression+':'+n.left.start);requirements.set(id,{kind:'primitive-truthiness-value',expression,expressionOffset:n.left.start,expressionSha256:id});
   }
   return shape(n.right,true,depth+1);
  }
  if(spread&&n.type==='UnaryExpression'&&n.operator==='void')return new Set();
  if(spread&&n.type==='Literal'){
   if(typeof n.value==='string'){if(n.value.length>128)return unknown('string-spread-budget');return new Set(Array.from({length:n.value.length},(_,i)=>String(i)));}
   if(n.value===null||['number','boolean','bigint'].includes(typeof n.value))return new Set();
  }
  if(n.type!=='ObjectExpression')return unknown('nonliteral-return-or-spread:'+n.type);
  let out=new Set();
  for(const p of n.properties){
   if(--fuel<0)return unknown('shape-budget-or-missing-node');
   if(p.type==='SpreadElement'){out=union(out,shape(p.argument,true,depth+1));if(!out)return null;continue;}
   if(p.type!=='Property'||p.kind!=='init')return unknown('accessor-or-unsupported-property');
   const k=key(p);if(k===null)return unknown('dynamic-property-key');
   if(k==='__proto__'&&!p.computed&&!p.method)return unknown('prototype-setter');
   out.add(k);if(out.size>128)return unknown('own-key-budget');
  }
  return out;
 }
 const result=shape(node);return {complete:result!==null&&!requirements.size,conditional:result!==null&&!!requirements.size,keys:result?[...result].sort():[],requirements:[...requirements.values()],reasons:[...reasons].sort()};
}
function analyze(source,{sourcePath='synthetic.js',sourceSha256=hash(source),names}={}){
 const ast=acorn.parse(source,{ecmaVersion:2025,sourceType:'script',allowReturnOutsideFunction:true}),functions=[];
 function visit(n,parent){
  if(!n||typeof n!=='object')return;
  if(fn(n)){
   const name=n.id?.name||(parent?.type==='Property'?key(parent):null);
   if(!names||names.includes(name)){
    const returns=[];
    function collect(x){if(!x||typeof x!=='object'||fn(x))return;if(x.type==='ReturnStatement'){returns.push(x.argument);return;}for(const [k,v]of Object.entries(x))if(!['start','end','raw','loc'].includes(k)){if(Array.isArray(v))v.forEach(collect);else if(v&&typeof v==='object')collect(v);}}
    if(n.type==='ArrowFunctionExpression'&&n.body.type!=='BlockStatement')returns.push(n.body);else collect(n.body);
    if(returns.length){const rows=returns.map(r=>ownKeys(r,source)),complete=rows.every(r=>r.complete),conditional=!complete&&rows.every(r=>r.complete||r.conditional),start=parent?.type==='Property'&&(parent.method||parent.kind!=='init')?parent.start:n.start;
     functions.push({name,sourcePath,sourceSha256,functionSha256:hash(source.slice(start,n.end).replace(/\r\n/g,'\n').trim()),explicitReturns:rows.length,completeForExplicitReturns:complete,conditionalForExplicitReturns:conditional,keys:complete||conditional?[...new Set(rows.flatMap(r=>r.keys))].sort():[],requirements:[...new Map(rows.flatMap(r=>r.requirements).map(r=>[r.expressionSha256,r])).values()],unresolved:[...new Set(rows.flatMap(r=>r.reasons))].sort(),valuesProven:false,effectsProven:false,implicitReturnsProven:false,runtimeDomainProven:false});}
   }
  }
  for(const[k,v]of Object.entries(n))if(!['start','end','raw','loc'].includes(k)){if(Array.isArray(v))v.forEach(x=>visit(x,n));else if(v&&typeof v==='object')visit(v,n);}
 }
 visit(ast,null);return {sourcePath,sourceSha256,functions};
}
module.exports={analyze,ownKeys};
