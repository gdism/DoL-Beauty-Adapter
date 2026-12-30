/* Source-local fresh array/push templates. External effects remain unproved. */
'use strict';
const crypto=require('crypto'),A=require('../vendor/acorn/acorn.js'),P=require('./path-expressions.cjs'),C=require('./preserving-consumer-audit.cjs'),L=require('./local-constant-expression.cjs');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex'),norm=s=>s.replace(/\r\n?/g,'\n').trim(),fnTypes=new Set(['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression']);
function analyze({source,sourcePath='synthetic.js',sourceSha256,range,functionHash,field,maxNodes=200000}={}){
 if(typeof source!=='string'||Buffer.byteLength(source)>4*1024*1024||hash(source)!==sourceSha256||typeof sourcePath!=='string'||!sourcePath||!range||!Number.isSafeInteger(range.start)||!Number.isSafeInteger(range.end)||range.start<0||range.end<=range.start||range.end>source.length||hash(norm(source.slice(range.start,range.end)))!==functionHash||!/^[$A-Za-z_][$\w]*$/.test(field||'')||['__proto__','prototype','constructor'].includes(field))throw Error('array-member-source-binding');
 if(!Number.isSafeInteger(maxNodes)||maxNodes<1||maxNodes>1000000)throw Error('array-member-node-budget');
 let budget=maxNodes;const tick=()=>{if(--budget<0)throw Error('array-member-node-budget');},matches=[];
 function find(n,parent){if(!n||typeof n!=='object')return;tick();if(fnTypes.has(n.type)){const start=parent?.type==='Property'&&parent.method?parent.start:n.start;if(start===range.start&&n.end===range.end)matches.push(n);}for(const[k,v]of Object.entries(n))if(!['start','end','raw','loc'].includes(k)&&v&&typeof v==='object')Array.isArray(v)?v.forEach(c=>find(c,n)):find(v,n);}
 find(A.parse(source,{ecmaVersion:2025}),null);if(matches.length!==1)throw Error('array-member-function-range');const fn=matches[0];if(fn.async||fn.generator||fn.params.length!==1||fn.params[0].type!=='Identifier'||fn.body.type!=='BlockStatement')throw Error('array-member-function-shape');
 const parameter=fn.params[0].name,ref=n=>({start:n.start,end:n.end,sha256:hash(norm(source.slice(n.start,n.end)))}),path=n=>{if(n?.type==='Identifier')return [n.name];if(n?.type!=='MemberExpression'||n.optional)return null;const root=path(n.object);return root?[...root,n.computed?n.property.type==='Literal'&&typeof n.property.value==='string'?n.property.value:null:n.property.name]:null;},owns=n=>{const p=path(n);return p&&p[0]===parameter&&p[1]===field;};
 const nodes=[],parents=new Map();function walk(n,parent,depth=0){if(!n||typeof n!=='object')return;tick();nodes.push({node:n,depth});parents.set(n,parent);const next=depth+(fnTypes.has(n.type)?1:0);for(const[k,v]of Object.entries(n))if(!['start','end','raw','loc'].includes(k)&&v&&typeof v==='object')Array.isArray(v)?v.forEach(c=>walk(c,n,next)):walk(v,n,next);}
 function boundNames(n){if(!n)return [];if(n.type==='Identifier')return [n.name];if(n.type==='AssignmentPattern')return boundNames(n.left);if(n.type==='RestElement')return boundNames(n.argument);if(n.type==='ArrayPattern')return n.elements.flatMap(boundNames);if(n.type==='ObjectPattern')return n.properties.flatMap(p=>boundNames(p.type==='RestElement'?p.argument:p.value));return [];}
 walk(fn.body,null);const resets=nodes.filter(({node:n})=>n.type==='AssignmentExpression'&&n.operator==='='&&owns(n.left)&&path(n.left).length===2&&n.right.type==='ArrayExpression'&&!n.right.elements.length),gaps=[],pushes=[],externalCalls=[],allowed=new Set(),disjointKeys=new Map();
 function maySelectField(n){let root=n;while(root?.type==='MemberExpression'&&root.object.type==='MemberExpression')root=root.object;if(root?.type!=='MemberExpression'||!root.computed)return true;
  const argument={type:'TemplateLiteral',quasis:[{type:'TemplateElement',value:{cooked:'',raw:''},tail:false},{type:'TemplateElement',value:{cooked:'',raw:''},tail:true}],expressions:[root.property]},wrapper={type:'FunctionExpression',params:[],body:{type:'BlockStatement',body:[{type:'ReturnStatement',argument}]}};
  const envelopes=C.pathEnvelopes(wrapper),possible=C.couldRead(envelopes,field);if(!possible)disjointKeys.set(root.start,{...ref(root.property),envelopes});return possible;
 }
 function gap(code,n,details={}){gaps.push({code,...ref(n),...details});}
 const reset=resets.length===1?resets[0].node:null;
 if(!reset)gap('not-one-empty-array-reset',fn.body);
 if(reset){const statement=parents.get(reset);if(resets[0].depth||statement?.type!=='ExpressionStatement'||parents.get(statement)!==fn.body)gap('reset-not-unconditional-top-level',reset);allowed.add(reset.left);}
 for(const {node:n,depth}of nodes){
  if(n.type==='WithStatement'||n.type==='CallExpression'&&n.callee.type==='Identifier'&&n.callee.name==='eval')gap('dynamic-scope',n);
  if(n.type==='VariableDeclarator'&&boundNames(n.id).includes(parameter)||fnTypes.has(n.type)&&(n.id?.name===parameter||n.params.some(p=>boundNames(p).includes(parameter)))||n.type==='CatchClause'&&boundNames(n.param).includes(parameter))gap('parameter-name-shadowed',n);
  if(!reset)continue;const after=n.start>reset.end;
  if(n.type==='AssignmentExpression'||n.type==='UpdateExpression'||n.type==='UnaryExpression'&&n.operator==='delete'){
   const target=n.left||n.argument,p=path(target);if(p?.length===1&&p[0]===parameter)gap('parameter-rebound',n);if(after&&owns(target))gap('target-rewritten-after-reset',n);if(after&&p?.[0]===parameter&&p[1]===null&&maySelectField(target))gap('dynamic-root-write',n);
  }
  if(n.type==='CallExpression'){
   const p=path(n.callee),ownPush=p?.length===3&&p[0]===parameter&&p[1]===field&&p[2]==='push';
   if(ownPush&&after){allowed.add(n.callee.object);if(depth)gap('nested-target-mutation',n);if(!n.arguments.length||n.arguments.some(a=>a.type==='SpreadElement'))gap('unsupported-push-arguments',n);
    const elements=[];for(const arg of n.arguments)try{if(arg.type==='SpreadElement')throw Error('spread');const generated='function __array_member_value('+parameter+'){return ('+source.slice(arg.start,arg.end)+');}',program=P.compile({source:generated}),parsed=A.parse(generated,{ecmaVersion:2025}).body[0];elements.push({expression:ref(arg),generatedSource:generated,programProof:program.proof,programProofHash:program.proofHash,envelopes:C.pathEnvelopes(parsed)});}catch(e){let projection;try{projection=L.project({source,sourcePath,sourceSha256,range,functionHash,expression:ref(arg),maxNodes});}catch(error){projection={projected:false,error:error.message};}if(projection.projected)elements.push({expression:ref(arg),generatedSource:projection.generatedSource,programProof:projection.programProof,programProofHash:projection.programProofHash,envelopes:C.pathEnvelopes(A.parse(projection.generatedSource,{ecmaVersion:2025}).body[0]),localConstantProjection:projection});else gap('element-expression-unresolved:'+e.message,arg,{localConstantProjection:projection});}
    pushes.push({call:ref(n),elements});
   }else externalCalls.push({...ref(n),afterReset:after,wholeParameterArgument:n.arguments.some(a=>a.type==='Identifier'&&a.name===parameter)});
  }
  if(after&&n.type==='MemberExpression'){
   const p=path(n);if(p?.length===2&&p[0]===parameter&&p[1]===null&&maySelectField(n))gap('dynamic-root-read',n);
   if(p?.length===2&&owns(n)&&!allowed.has(n)){const parent=parents.get(n);if(!(parent?.type==='MemberExpression'&&parent.object===n&&!parent.computed&&parent.property.name==='length'))gap('target-array-alias-or-escape',n);if(depth)gap('nested-target-reference',n);}
  }
  if(after&&n.type==='Identifier'&&n.name===parameter){const parent=parents.get(n);if(!(parent?.type==='MemberExpression'&&parent.object===n)&&!(parent?.type==='Property'&&!parent.computed&&!parent.shorthand&&parent.key===n&&parent.value!==n))gap('whole-parameter-use-after-reset',n,{context:parent?{kind:parent.type,...ref(parent),target:path(parent.left||parent.id),callee:path(parent.callee)}:null});}
 }
 return {template:'fresh-member-array-append-v1',templateVersion:2,sourcePath,sourceSha256,range,functionHash,field,parameter,reset:reset?ref(reset):null,pushes,gaps,disjointDynamicKeys:[...disjointKeys.values()],localSyntaxMatched:gaps.length===0,externalCalls,premises:[{name:'ordinary data properties and unchanged native array push',verified:false},{name:'external calls and prior aliases preserve the selected field',verified:false},{name:'source function and parameter are the actual live bindings',verified:false}],scope:'source-local reset/push and pure element projections only; no final array domain, invocation, call effects, URL aliases, state lifecycle or consumer exclusion proof',finalValueDomainProven:false,sourceClosureProven:false,runtimeVerified:false,readyToApply:false,newApplicationAdmissions:0};
}
module.exports={analyze};
