/* Syntax-only literal producer inventory; source values are private evidence. */
'use strict';
const fs=require('fs'),a=require('../vendor/acorn/acorn.js'),S=require('./source-contracts.cjs'),D=require('./plain-data.cjs'),F=require('./filter-data.cjs');
const unsafe=new Set(['__proto__','prototype','constructor']);
const implementationHash=()=>S.hash(fs.readFileSync(__filename));
function member(n){if(n?.type==='Identifier')return n.name;if(n?.type==='MemberExpression'&&!n.computed&&n.property.type==='Identifier'){const p=member(n.object);return p?p+'.'+n.property.name:null;}return null;}
function below(n,root){if(n?.type!=='MemberExpression')return false;const parent=member(n.object);return parent===root||parent?.startsWith(root+'.')||below(n.object,root);}
function property(n,{methods=false}={}){if(n?.type!=='Property'||n.kind!=='init'||n.method&&!methods||n.computed||n.shorthand)throw Error('producer-property-unreviewed');const k=n.key.type==='Identifier'?n.key.name:n.key.type==='Literal'&&typeof n.key.value==='string'?n.key.value:null;if(k===null||k.length>128||unsafe.has(k))throw Error('producer-key-unreviewed');return k;}
function properties(n,options){if(n?.type!=='ObjectExpression')throw Error('producer-object-required');const out=new Map();for(const p of n.properties){const key=property(p,options);if(out.has(key))throw Error('producer-duplicate-key');out.set(key,p.value);}return out;}
function literal(node){
 let visits=0,strings=0;
 function walk(n,depth){
  if(depth>32||++visits>4096)throw Error('producer-literal-budget');
  if(n?.type==='Literal'&&!n.regex&&(n.value===null||['boolean','number','string'].includes(typeof n.value))){if(typeof n.value==='number'&&!Number.isFinite(n.value))throw Error('producer-number-unreviewed');if(typeof n.value==='string'){strings+=n.value.length;if(n.value.length>65536||strings>1048576)throw Error('producer-literal-budget');}return n.value;}
  if(n?.type==='UnaryExpression'&&['-','+'].includes(n.operator)&&n.argument?.type==='Literal'&&typeof n.argument.value==='number'&&Number.isFinite(n.argument.value))return n.operator==='-'?-n.argument.value:n.argument.value;
  if(n?.type==='ArrayExpression'){if(n.elements.some(x=>!x||x.type==='SpreadElement'))throw Error('producer-dense-array-required');return n.elements.map(x=>walk(x,depth+1));}
  if(n?.type==='ObjectExpression'){const out={};for(const [key,value]of properties(n))Object.defineProperty(out,key,{value:walk(value,depth+1),enumerable:true,writable:true,configurable:true});return out;}
  throw Error('producer-literal-expression-unreviewed');
 }
 return walk(node,0);
}
function domain(value){let plain,scalar;try{const d=D.inspect(value);plain={status:'in-conditional-plain-domain',signature:d.signature,visits:d.visits};}catch(e){plain={status:'outside-plain-domain',reason:e.message};}try{F.scalarMap(value);scalar={status:'in-scalar-merge-domain'};}catch(e){scalar={status:'outside-scalar-merge-domain',reason:e.message};}return {plain,scalar};}
function extract(text,{root='setup.colours'}={}){
 if(typeof text!=='string'||text.length>8*1024*1024||typeof root!=='string'||!/^[$A-Z_a-z][$\w]*(?:\.[$A-Z_a-z][$\w]*)*$/.test(root))throw Error('producer-input-unreviewed');
 const ast=a.parse(text,{ecmaVersion:2025}),assignments=[],dynamicAssignments=[],entries=[],gaps=[],mapBuildCalls=[],helpers=[],mapInitializers=[];
 function gap(reason,node,selector){gaps.push({reason,offset:node?.start??null,selector});}
 function entry(kind,selector,node,extra={}){try{const value=literal(node);entries.push({kind,selector,offset:node.start,sourceSha256:S.hash(text.slice(node.start,node.end)),astSha256:S.hash(S.canonical(node)),value,domains:domain(value),...extra});}catch(e){gap(e.message,node,selector);}}
 for(const n of ast.body){const e=n.expression,p=member(e?.left);
  if(e?.type==='AssignmentExpression'&&e.operator==='='&&(p===root||p?.startsWith(root+'.')))assignments.push({path:p,value:e.right,node:e});
  else if(e?.type==='AssignmentExpression'&&below(e.left,root))dynamicAssignments.push({path:null,offset:e.start,valueType:e.right.type,astSha256:S.hash(S.canonical(e)),reason:'computed or non-simple namespace assignment'});
  if(n.type==='FunctionDeclaration'&&n.id?.name==='buildColourMap')helpers.push({offset:n.start,astSha256:S.hash(S.canonical(n)),sourceSha256:S.hash(text.slice(n.start,n.end))});
  if(e?.type==='CallExpression'&&member(e.callee)==='buildColourMap')mapBuildCalls.push({offset:e.start,astSha256:S.hash(S.canonical(e)),arguments:e.arguments.map(x=>x.type==='Literal'&&typeof x.value==='string'?x.value:null),scope:'syntax only; binding and helper effects not proven'});
 }
 const roots=assignments.filter(x=>x.path===root);if(roots.length!==1)gap('producer-root-assignment-not-unique',roots[0]?.node,root);
 for(const x of roots){try{const props=properties(x.value,{methods:true});for(const [key,n]of props){if(key==='sprite_prefilters'){for(const [name,value]of properties(n))entry('prefilter',root+'.'+key+'.'+name,value,{accessPath:[key,name]});}else if(key.endsWith('_default'))entry('default',root+'.'+key,n,{accessPath:[key]});else if(key.endsWith('_map')){try{mapInitializers.push({key,offset:n.start,astSha256:S.hash(S.canonical(n)),value:literal(n)});}catch(e){gap(e.message,n,root+'.'+key);}}}}catch(e){gap(e.message,x.value,root);}}
 const categories=new Map();for(const x of assignments.filter(x=>x.path!==root)){if(categories.has(x.path))gap('producer-category-assignment-not-unique',x.node,x.path);categories.set(x.path,(categories.get(x.path)||0)+1);}
 for(const x of assignments.filter(x=>x.path!==root&&x.value.type==='ArrayExpression')){
  const seen=new Set();for(const [i,record]of x.value.elements.entries()){
   const selector=x.path+'['+i+'].canvasfilter';let props;try{props=properties(record);}catch(e){gap(e.message,record,selector);continue;}
   if(!props.has('canvasfilter')){gap('producer-filter-missing',record,selector);continue;}
   let variable=null;try{variable=literal(props.get('variable'));if(typeof variable!=='string'||variable.length>128||unsafe.has(variable)||variable in Object.prototype)throw Error('producer-variable-unreviewed');if(seen.has(variable))gap('producer-variable-duplicate',record,selector);seen.add(variable);}catch(e){gap(e.message,record,selector);}
   entry('colour-record',selector,props.get('canvasfilter'),{category:x.path.slice(root.length+1),variable,categoryAssignments:categories.get(x.path)});
  }
 }
 const unclassifiedAssignments=[...assignments.filter(x=>x.path!==root&&x.value.type!=='ArrayExpression').map(x=>({path:x.path,offset:x.node.start,valueType:x.value.type,astSha256:S.hash(S.canonical(x.node)),reason:'namespace assignment outside selected literal-record arrays'})),...dynamicAssignments];
 return {kind:'literal-filter-producer-inventory',sourceSha256:S.hash(text),implementationSha256:implementationHash(),guardSha256:S.hash(fs.readFileSync(require.resolve('./plain-data.cjs'))),scalarGuardSha256:F.implementationHash(),root,entries,gaps,unclassifiedAssignments,mapInitializers,recordArrays:assignments.filter(x=>x.path!==root&&x.value.type==='ArrayExpression').map(x=>({category:x.path.slice(root.length+1),offset:x.node.start,length:x.value.elements.length,assignments:categories.get(x.path)})),mapBuildCalls,mapBuilderSources:helpers,summary:{entries:entries.length,plain:entries.filter(x=>x.domains.plain.status==='in-conditional-plain-domain').length,scalar:entries.filter(x=>x.domains.scalar.status==='in-scalar-merge-domain').length,kinds:Object.fromEntries(['prefilter','default','colour-record'].map(k=>[k,entries.filter(x=>x.kind===k).length])),gaps:gaps.length,unclassifiedAssignments:unclassifiedAssignments.length},sourceClosureProven:false,runtimeValuesProven:false,defaultAdmissionChanged:false,limitations:['literal initializer values only; subsequent writes and custom/runtime producers remain unknown','unclassified assignments and initial root metadata are not silently included in the filter domain','map build calls and helper identities are syntax observations, not execution or binding proof','plain-data and scalar-merge domain prerequisites still apply; no rule promotion']};
}
module.exports={literal,extract,domain,implementationHash};
