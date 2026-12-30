/* Finite table relabeling. Syntax only; never execute game source or admit rules. */
'use strict';
const fs=require('fs'),acorn=require('../vendor/acorn/acorn.js'),S=require('./source-contracts.cjs');
const TEMPLATE=Object.freeze({id:'finite-label-bijection',version:1,proofScope:'pointwise for the same selector input; live producer dependencies remain unverified'});
const SELECT_HASH='1c02de59e48a45ee4eed764612c8d52a92f2225b6bcf3273521d2a1276492e5d';
const fail=m=>{throw Error(m);},digest=x=>S.hash(S.canonical(x));
function walk(node,visit){if(!node||typeof node!=='object')return;visit(node);for(const value of Object.values(node)){if(Array.isArray(value))value.forEach(n=>walk(n,visit));else if(value&&typeof value==='object')walk(value,visit);}}
const parse=text=>acorn.parse(text,{ecmaVersion:2025,sourceType:'script'});
const member=(n,name)=>n?.type==='MemberExpression'&&!n.computed&&!n.optional&&n.property.type==='Identifier'&&n.property.name===name;
function root(n){if(n?.type==='Identifier')return n.name;if(n?.type==='MemberExpression'&&!n.computed&&!n.optional){const r=root(n.object);if(r&&n.property.type==='Identifier')return r+'.'+n.property.name;}return null;}
function literals(node,min=2){
 if(node?.type!=='ArrayExpression'||node.elements.length<min||node.elements.length>64)return null;
 const values=[];for(const n of node.elements){if(n?.type!=='Literal'||!(n.value===null||typeof n.value==='string'&&n.value.length>0&&n.value.length<128))return null;values.push(n.value);}return values;
}
function tableOf(node){
 if(node?.type!=='ObjectExpression'||!node.properties.length||node.properties.length>64)return null;
 const table=Object.create(null);for(const p of node.properties){const key=p.key?.name??p.key?.value;
  if(p.type!=='Property'||p.computed||p.method||p.kind!=='init'||typeof key!=='string'||['__proto__','constructor','prototype'].includes(key)||Object.hasOwn(table,key))return null;
  const values=literals(p.value);if(!values)return null;table[key]=values;
 }return table;
}
function countIdentifier(ast,name){let count=0;walk(ast,n=>{if(n.type==='Identifier'&&n.name===name)count++;});return count;}
function selectProfile(text){
 const ast=parse(text),found=[];let definitions=0;walk(ast,n=>{if(n.type!=='CallExpression'||root(n.callee)!=='Object.defineProperty'||root(n.arguments[0])!=='Array.prototype'||n.arguments[1]?.value!=='select')return;
  definitions++;if(n.arguments.length!==3)return;
  const d=n.arguments[2];if(d.type!=='ObjectExpression'||d.properties.some(p=>p.type!=='Property'||p.computed||p.kind!=='init'||p.method&&(p.key.name??p.key.value)!=='value'))return;
  const props=d.properties,keys=props.map(p=>p.key.name??p.key.value);if(keys.length!==3||new Set(keys).size!==3||!['configurable','writable','value'].every(k=>keys.includes(k)))return;
  const get=k=>props[keys.indexOf(k)].value;if(get('configurable').value!==true||get('writable').value!==true)return;
  found.push(digest(get('value')));
 });
 if(definitions!==1||found.length!==1||found[0]!==SELECT_HASH)fail('unreviewed-select-helper');
 return {id:'array-select-clamped-index-v1',functionAstSha256:found[0],sourceSha256:S.hash(text),scope:'reviewed definition only; later global mutations are a runtime prerequisite'};
}
function recognize(text,source={}){
 const ast=parse(text),producers=[],gaps=[];
 walk(ast,block=>{if(!['Program','BlockStatement'].includes(block.type))return;const declarations=new Map();
  for(const stmt of block.body)if(stmt.type==='VariableDeclaration'&&stmt.kind==='const'&&stmt.declarations.length===1){const d=stmt.declarations[0];if(d.id.type==='Identifier')declarations.set(d.id.name,{stmt,node:d});}
  for(const stmt of block.body){const call=stmt.type==='ExpressionStatement'?stmt.expression:null;
   if(call?.type!=='CallExpression'||!member(call.callee,'forEach')||call.callee.object.type!=='Identifier'||call.arguments.length!==1)continue;
   const keysName=call.callee.object.name,keysDecl=declarations.get(keysName),keys=keysDecl&&literals(keysDecl.node.init,1),fn=call.arguments[0];
   if(!keys||keys.some(k=>typeof k!=='string')||new Set(keys).size!==keys.length||fn.type!=='ArrowFunctionExpression'||fn.async||fn.params.length!==1||fn.params[0].type!=='Identifier'||fn.body.type!=='BlockStatement'||fn.body.body.length!==2)continue;
   const [indexStmt,writeStmt]=fn.body.body,param=fn.params[0].name,indexDecl=indexStmt.type==='VariableDeclaration'&&indexStmt.kind==='const'&&indexStmt.declarations.length===1?indexStmt.declarations[0]:null;
   const write=writeStmt.type==='ExpressionStatement'?writeStmt.expression:null;
   if(indexDecl?.id.type!=='Identifier'||write?.type!=='AssignmentExpression'||write.operator!=='='||write.left.type!=='MemberExpression'||!write.left.computed||write.left.optional)continue;
   const indexName=indexDecl.id.name,lhs=write.left.property,rhs=write.right,targetRoot=root(write.left.object);
   if(!targetRoot||lhs.type!=='BinaryExpression'||lhs.operator!=='+'||lhs.left.type!=='Literal'||typeof lhs.left.value!=='string'||lhs.right.type!=='Identifier'||lhs.right.name!==param||rhs.type!=='CallExpression'||!member(rhs.callee,'select')||rhs.arguments.length!==1||rhs.arguments[0].type!=='Identifier'||rhs.arguments[0].name!==indexName)continue;
   const lookup=rhs.callee.object;if(lookup.type!=='MemberExpression'||!lookup.computed||lookup.optional||lookup.object.type!=='Identifier'||lookup.property.type!=='Identifier'||lookup.property.name!==param)continue;
   const tableName=lookup.object.name,tableDecl=declarations.get(tableName),table=tableDecl&&tableOf(tableDecl.node.init);if(!table)continue;
   const reason=JSON.stringify(Object.keys(table).sort())!==JSON.stringify([...keys].sort())?'table-key-domain-mismatch':
    !(tableDecl.stmt.end<=keysDecl.stmt.start&&keysDecl.stmt.end<=stmt.start)?'declaration-order-unproved':
    countIdentifier(ast,tableName)!==2||countIdentifier(ast,keysName)!==2?'table-or-key-binding-escapes':
    tableName===keysName||new Set([tableName,keysName,param,indexName]).size!==4?'ambiguous-local-bindings':null;
   if(reason){gaps.push({reason,sourcePath:source.sourcePath||null,offset:stmt.start});continue;}
   // Keep identifiers and member names exact; do not confuse a property with a bound variable.
   const proof={shapeSha256:digest(fn),targetRoot,prefix:lhs.left.value,selectorExpressionSha256:digest(indexDecl.init)};
   producers.push({id:S.hash([proof,keys]).slice(0,24),keys,table,proof,sourcePath:source.sourcePath||null,sourceSha256:S.hash(text),offset:tableDecl.node.start});
  }
 });return {producers,gaps};
}
function bijection(before,after){
 if(!Array.isArray(before)||!Array.isArray(after)||before.length<2||before.length!==after.length||before.length>64)fail('table-length-mismatch');
 const forward=new Map(),inverse=new Map(),groups=new Map();
 for(let i=0;i<before.length;i++){const a=before[i],b=after[i];if(a===null||b===null){if(a!==b)fail('null-partition-changed');continue;}
  if(typeof a!=='string'||typeof b!=='string'||!a||!b||/[\\/\0]/.test(a+b))fail('unsupported-path-label');
  if(forward.has(a)&&forward.get(a)!==b||inverse.has(b)&&inverse.get(b)!==a)fail('non-bijective-partition-change');
  forward.set(a,b);inverse.set(b,a);if(!groups.has(a))groups.set(a,[]);groups.get(a).push(i);
 }return [...forward].map(([from,to])=>({from,to,indices:groups.get(from)}));
}
function instantiate(before,after,selectorBefore,selectorAfter){
 if(selectorBefore?.functionAstSha256!==SELECT_HASH||selectorAfter?.functionAstSha256!==SELECT_HASH)fail('unreviewed-select-helper');
 if(digest(before.proof)!==digest(after.proof)||JSON.stringify(before.keys)!==JSON.stringify(after.keys))fail('producer-shape-changed');
 return before.keys.flatMap(key=>bijection(before.table[key],after.table[key]).map(m=>({field:before.proof.prefix+key,key,...m})));
}
function implementationHash(){return S.hash(fs.readFileSync(__filename));}
module.exports={TEMPLATE,SELECT_HASH,digest,selectProfile,recognize,bijection,instantiate,implementationHash};
