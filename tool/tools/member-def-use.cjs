/* Same-block source assignment/use relation. Calls and alias effects stay open. */
'use strict';
const A=require('../vendor/acorn/acorn.js'),E=require('./source-expression-envelopes.cjs'),crypto=require('crypto');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex'),norm=s=>s.replace(/\r\n?/g,'\n').trim(),functions=new Set(['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression']);
function analyze({source,sourcePath='synthetic.js',sourceSha256,range,functionHash,read,maxNodes=200000}={}){
 if(typeof source!=='string'||Buffer.byteLength(source)>4*1024*1024||hash(source)!==sourceSha256||typeof sourcePath!=='string'||!sourcePath||!range||!read||![range.start,range.end,read.start,read.end].every(Number.isSafeInteger)||range.start<0||range.start>=range.end||range.end>source.length||read.start<range.start||read.end>range.end||read.start>=read.end||hash(norm(source.slice(range.start,range.end)))!==functionHash||read.sha256&&hash(norm(source.slice(read.start,read.end)))!==read.sha256)throw Error('member-def-use-source-binding');
 if(!Number.isSafeInteger(maxNodes)||maxNodes<1||maxNodes>1000000)throw Error('member-def-use-budget');
 let budget=maxNodes;const tick=()=>{if(--budget<0)throw Error('member-def-use-budget');},nodes=[],parents=new Map(),matches=[];
 function children(n,visit){for(const[k,v]of Object.entries(n))if(!['start','end','raw','loc'].includes(k)&&v&&typeof v==='object')Array.isArray(v)?v.forEach(c=>visit(c,n)):visit(v,n);}
 function walk(n,parent){if(!n||typeof n!=='object')return;tick();nodes.push(n);parents.set(n,parent);if(functions.has(n.type)&&(parent?.type==='Property'&&parent.method?parent.start:n.start)===range.start&&n.end===range.end)matches.push(n);children(n,walk);}
 walk(A.parse(source,{ecmaVersion:2025}),null);if(matches.length!==1)throw Error('member-def-use-function-range');const fn=matches[0];
 if(fn.async||fn.generator||fn.params.length!==1||fn.params[0].type!=='Identifier'||fn.body.type!=='BlockStatement')throw Error('member-def-use-function-shape');
 const parameter=fn.params[0].name,ref=n=>({start:n.start,end:n.end,sha256:hash(norm(source.slice(n.start,n.end)))}),path=n=>{if(n?.type==='Identifier')return [n.name];if(n?.type!=='MemberExpression'||n.optional)return null;const base=path(n.object);return base?[...base,n.computed?n.property.type==='Literal'&&typeof n.property.value==='string'?n.property.value:null:n.property.name]:null;};
 const found=nodes.filter(n=>n.start===read.start&&n.end===read.end);if(found.length!==1)throw Error('member-def-use-read-range');const target=found[0],parts=path(target);
 if(target.type!=='MemberExpression'||!parts||parts.length!==2||parts[0]!==parameter||typeof parts[1]!=='string'||['__proto__','prototype','constructor'].includes(parts[1]))throw Error('member-def-use-read-shape');const field=parts[1];
 for(let n=target;n&&n!==fn;n=parents.get(n))if(n!==target&&functions.has(n.type))throw Error('member-def-use-nested-read');
 const gaps=[],seenGaps=new Set(),callCandidates=new Map(),gap=(code,n)=>{const key=code+':'+n.start;if(!seenGaps.has(key)){seenGaps.add(key);gaps.push({code,...ref(n)});}};
 function names(n){if(!n)return [];if(n.type==='Identifier')return [n.name];if(n.type==='RestElement')return names(n.argument);if(n.type==='AssignmentPattern')return names(n.left);if(n.type==='ArrayPattern')return n.elements.flatMap(names);if(n.type==='ObjectPattern')return n.properties.flatMap(p=>names(p.type==='RestElement'?p.argument:p.value));return [];}
 if(fn.id?.name===parameter)gap('parameter-name-shadowed',fn.id);
 for(const n of nodes.filter(n=>n.start>=fn.body.start&&n.end<=fn.body.end)){
  if(n.type==='WithStatement'||n.type==='CallExpression'&&n.callee.type==='Identifier'&&n.callee.name==='eval')gap('dynamic-scope',n);
  if(n.type==='Identifier'&&n.name==='arguments')gap('arguments-alias-unreviewed',n);
  if(n.type==='AssignmentExpression'&&n.left.type==='Identifier'&&n.left.name===parameter||n.type==='UpdateExpression'&&n.argument.type==='Identifier'&&n.argument.name===parameter)gap('parameter-binding-written',n);
  if(n.type==='VariableDeclarator'&&names(n.id).includes(parameter)||functions.has(n.type)&&(n.id?.name===parameter||n.params.some(p=>names(p).includes(parameter)))||n.type==='CatchClause'&&names(n.param).includes(parameter)||['ClassDeclaration','ClassExpression'].includes(n.type)&&n.id?.name===parameter)gap('parameter-name-shadowed',n);
 }
 let statement=target;while(parents.get(statement)&&!(parents.get(statement).type==='BlockStatement'&&parents.get(statement).body.includes(statement)))statement=parents.get(statement);
 const block=parents.get(statement);if(!block||block.type!=='BlockStatement')throw Error('member-def-use-block');
 // The selected occurrence must be a read, not an assignment/delete/update target.
 for(let n=target;n&&n!==statement;n=parents.get(n)){const p=parents.get(n);if(p?.type==='AssignmentExpression'&&p.left===n||p?.type==='UpdateExpression'||p?.type==='UnaryExpression'&&p.operator==='delete')gap('selected-occurrence-not-read',target);}
 const between=[],index=block.body.indexOf(statement);let origin=null;
 for(let i=index-1;i>=0;i--){tick();const s=block.body[i],a=s.type==='ExpressionStatement'?s.expression:null,p=a?.type==='AssignmentExpression'?path(a.left):null;if(a?.operator==='='&&p?.length===2&&p[0]===parameter&&p[1]===field){origin=a;break;}between.unshift(s);}
 if(!origin)gap('no-same-block-preceding-assignment',target);
 function inspect(n,parent=null,prefix=false){if(!n||typeof n!=='object')return;tick();if(prefix&&n.start>=target.start)return;
  if(functions.has(n.type)||['ClassDeclaration','ClassExpression'].includes(n.type)){gap('nested-scope-between',n);return;}
  // Calls surrounding the read have not executed yet. Completed earlier calls
  // in the same statement (including earlier arguments) must still be retained.
  const complete=!prefix||n.end<=target.start;
  if(complete){
   if(['CallExpression','NewExpression','TaggedTemplateExpression'].includes(n.type)){
    gap('call-effect-unverified',n);const p=path(n.callee);
    if(n.type==='CallExpression'&&!n.optional&&!n.callee.optional&&p?.length===3&&p[0]===parameter&&typeof p[1]==='string'&&p[1]!==field&&!['__proto__','prototype','constructor'].includes(p[1])&&p[2]==='push'&&field!=='length'&&!/^(0|[1-9]\d*)$/.test(field)&&!n.arguments.some(a=>a.type==='SpreadElement'||a.type==='Identifier'&&a.name===parameter))callCandidates.set(n.start,{template:'ordinary-other-member-array-push-v1',templateVersion:1,call:ref(n),receiver:ref(n.callee.object),receiverField:p[1],arguments:n.arguments.map(ref),requires:['ordinary data properties without accessors/proxies','receiver is an ordinary array with unchanged native Array.push','argument evaluation has no additional unresolved effects'],verified:false});
   }
   if(['IfStatement','SwitchStatement','TryStatement','ForStatement','ForInStatement','ForOfStatement','WhileStatement','DoWhileStatement','ReturnStatement','ThrowStatement','BreakStatement','ContinueStatement','WithStatement'].includes(n.type))gap('control-flow-between',n);
   const t=n.type==='AssignmentExpression'?n.left:n.type==='UpdateExpression'||n.type==='UnaryExpression'&&n.operator==='delete'?n.argument:null;
   if(t){const p=path(t);if(p?.[0]===parameter){if(p.length===1||p[1]===null||p[1]===field)gap('possible-selected-member-write',n);}else gap('other-write-effect-unverified',n);}
   if(n.type==='Identifier'&&n.name===parameter&&!(parent?.type==='MemberExpression'&&parent.object===n)&&!(parent?.type==='Property'&&!parent.computed&&!parent.shorthand&&parent.key===n&&parent.value!==n))gap('parameter-escape-between',n);
  }
  children(n,(c,p)=>inspect(c,p,prefix));
 }
 if(origin){inspect(origin.right);for(const s of between)inspect(s);inspect(statement,null,true);}
 let value=null;if(origin)try{value=E.analyze({source,sourcePath,sourceSha256,range,functionHash,expression:ref(origin.right),maxNodes});}catch(error){gap('assignment-value-envelope-unresolved',origin.right);}
 return {template:'same-block-member-assignment-use-v1',templateVersion:2,sourcePath,sourceSha256,range,functionHash,parameter,field,read:ref(target),block:ref(block),statement:ref(statement),origin:origin?{assignment:ref(origin),target:ref(origin.left),value:ref(origin.right)}:null,betweenStatements:between.map(ref),valueProjection:value,gaps,callEffectCandidates:[...callCandidates.values()],matchedLocalTemplate:!!origin&&!gaps.length,matchedOnlyWithUnverifiedCallPremises:!!origin&&gaps.length>0&&gaps.every(g=>g.code==='call-effect-unverified'&&callCandidates.has(g.start)),premises:[{name:'ordinary data properties and unchanged parameter object identity',verified:false},{name:'no external alias, accessor, proxy or reentrant mutation',verified:false},{name:'exact source function is the actual executing binding',verified:false}],scope:'same-block explicit assignment/read syntax and original RHS string bounds only; no value recomputation at use, actual binding, lifecycle, final domain or image proof',finalValueDomainProven:false,sourceClosureProven:false,runtimeVerified:false,readyToApply:false,newApplicationAdmissions:0};
}
module.exports={analyze};
