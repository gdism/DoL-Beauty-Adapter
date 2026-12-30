/* Source-bound pure RHS projections of selected direct option writes. Never assign. */
'use strict';
const A=require('../vendor/acorn/acorn.js'),P=require('./path-expressions.cjs'),crypto=require('crypto');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex'),bad=new Set(['__proto__','prototype','constructor','undefined','arguments','eval']),functions=new Set(['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression']);
function member(n){if(n?.type==='Identifier')return [n.name];if(n?.type!=='MemberExpression'||n.optional)return null;const base=member(n.object);if(!base)return null;return [...base,!n.computed&&n.property.type==='Identifier'?n.property.name:n.computed&&n.property.type==='Literal'&&typeof n.property.value==='string'?n.property.value:null];}
function analyze(source,{sourcePath='synthetic.js',sourceSha256=hash(source),targetRoot='T.modeloptions',contextRoot='V',maxRecords=2048}={}){
 if(typeof source!=='string'||Buffer.byteLength(source)>4*1024*1024||hash(source)!==sourceSha256||typeof sourcePath!=='string'||sourcePath.length>4096)throw Error('option-value-source-binding');
 if(typeof targetRoot!=='string'||!/^[$A-Za-z_][$\w]*(?:\.[$A-Za-z_][$\w]*)*$/.test(targetRoot)||typeof contextRoot!=='string'||!/^[$A-Za-z_][$\w]*$/.test(contextRoot)||targetRoot.split('.').length>8||[...targetRoot.split('.'),contextRoot].some(k=>bad.has(k)))throw Error('option-value-roots');
 if(!Number.isSafeInteger(maxRecords)||maxRecords<1||maxRecords>8192)throw Error('option-value-record-budget');
 const root=targetRoot.split('.'),ast=A.parse(source,{ecmaVersion:2025}),writes=[],gaps=[],programs=new Map();let count=0;
 const ref=n=>({start:n.start,end:n.end,sha256:hash(source.slice(n.start,n.end).replace(/\r\n?/g,'\n').trim())});
 function tick(){if(++count>maxRecords)throw Error('option-value-record-budget');}
 function visit(n,owner=null){if(!n||typeof n!=='object')return;if(functions.has(n.type))owner=n;
  const left=n.type==='AssignmentExpression'?n.left:n.type==='UpdateExpression'?n.argument:n.type==='UnaryExpression'&&n.operator==='delete'?n.argument:null,target=member(left);
  if(target&&target[0]===root[0]&&root.every((part,i)=>i>=target.length||target[i]===part||target[i]===null)){
   tick();const range=ref(n),relative=target.slice(root.length);
   try{
    if(target.length<=root.length)throw Error('option-value-root-or-ancestor-write');
    if(root.some((part,i)=>target[i]!==part)||relative.some(k=>typeof k!=='string'||!k||bad.has(k))||relative.length>8)throw Error('option-value-dynamic-or-unsafe-target');
    if(n.type!=='AssignmentExpression'||n.operator!=='=')throw Error('option-value-direct-assignment-required');
    const rhs=ref(n.right),projectionSource='function __dbm_option_value('+contextRoot+'){return ('+source.slice(n.right.start,n.right.end)+');}',program=P.compile({source:projectionSource});
    const row={id:hash(JSON.stringify([sourcePath,sourceSha256,n.start])),template:'pure-direct-option-write-value-v1',templateVersion:1,sourcePath,sourceSha256,range,rhs,owner:owner?{...ref(owner),kind:owner.type,async:owner.async,generator:owner.generator}:null,targetRoot:root.slice(),target:relative,projectionParameter:contextRoot,projectionSource,projectionHash:hash(projectionSource),programProof:program.proof,programProofHash:program.proofHash,actualWriteProven:false,ownerBindingProven:false,contextBindingProven:false,rootIdentityProven:false,executionReachabilityProven:false,precedingAndFollowingWritesProven:false,fieldFinalDomainProven:false,runtimeVerified:false,readyToApply:false};
    writes.push(row);programs.set(row.id,program);
   }catch(e){gaps.push({sourcePath,sourceSha256,range,target,code:String(e.message)});}
  }
  for(const [k,v]of Object.entries(n))if(!['start','end','raw','loc'].includes(k)&&v&&typeof v==='object')Array.isArray(v)?v.forEach(c=>visit(c,owner)):visit(v,owner);
 }
 visit(ast);return {report:{sourcePath,sourceSha256,targetRoot,contextRoot,writes,gaps,scope:'selected syntactically direct RHS projections under supplied root/context binding; not write execution, branch reachability, aliases, escapes, earlier/later effects, lifetime or images',localSyntaxOnly:true,aliasesAccountedFor:false,newRules:0,gradePromotions:0},programs};
}
module.exports={analyze};
