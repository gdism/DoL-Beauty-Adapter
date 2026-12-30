/* Plain scalar filter contracts. Unknown source and gradient objects stay outside. */
'use strict';
const fs=require('fs'),a=require('../vendor/acorn/acorn.js'),S=require('./source-contracts.cjs');
const MERGE_AST='c83922e12932a064a26048ca31cbeede2c8bea550186c89f84799b1fe040073c';
const forbidden=new Set(['__proto__','prototype','constructor']);
const implementationHash=()=>S.hash(fs.readFileSync(__filename));
function oneFunction(text){const ast=a.parse(text,{ecmaVersion:2025}),fn=ast.body[0];if(ast.body.length!==1||fn?.type!=='FunctionDeclaration'||fn.async||fn.generator)throw Error('filter-function-unreviewed');return fn;}
function factory(text){
 const fn=oneFunction(text),value=fn.body.body[0]?.argument;
 if(fn.params.length||fn.body.body.length!==1||fn.body.body[0].type!=='ReturnStatement'||value?.type!=='ObjectExpression'||value.properties.length>64)throw Error('filter-factory-shape-unreviewed');
 const entries=[];for(const p of value.properties){const key=p.key?.name??p.key?.value;if(p.type!=='Property'||p.kind!=='init'||p.method||p.computed||typeof key!=='string'||forbidden.has(key)||entries.some(e=>e[0]===key)||p.value?.type!=='Literal'||!(p.value.value===null||['string','number','boolean'].includes(typeof p.value.value)))throw Error('filter-factory-property-unreviewed');entries.push([key,p.value.value]);}
 const expected=Object.fromEntries(entries);scalarMap(expected);return {template:'fresh-scalar-object-literal-v1',sourceSha256:S.hash(text),functionAstSha256:S.hash(S.canonical(fn)),expected,scope:'fresh own data properties per call; prototypes and live binding remain prerequisites'};
}
function merge(text){const fn=oneFunction(text),digest=S.hash(S.canonical(fn));if(digest!==MERGE_AST)throw Error('filter-merge-source-unreviewed');return {template:'scalar-filter-merge-v1',sourceSha256:S.hash(text),functionAstSha256:digest,scope:'plain disjoint scalar maps only; gradient and object-valued fields excluded',sourceClosureProven:false};}
function scalarMap(value,{mutable=false}={}){
 if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw Error('filter-record-required');
 if(mutable&&!Object.isExtensible(value))throw Error('filter-mutable-target-required');const keys=Reflect.ownKeys(value);if(keys.length>64)throw Error('filter-field-limit');
 for(const key of keys){if(typeof key!=='string'||!/^[A-Za-z_$][\w$]{0,127}$/.test(key)||forbidden.has(key)||key in Object.prototype)throw Error('filter-key-unreviewed');const d=Object.getOwnPropertyDescriptor(value,key);if(!d||!Object.hasOwn(d,'value')||!d.enumerable||mutable&&(!d.writable||!d.configurable))throw Error('filter-data-property-required');
  const v=d.value;if(!(v===null||typeof v==='boolean'||typeof v==='string'&&v.length<=1024||typeof v==='number'&&Number.isFinite(v)))throw Error('filter-scalar-value-required');if(['brightness','contrast'].includes(key)&&!(typeof v==='number'&&Number.isFinite(v)))throw Error('filter-numeric-field-required');
 }return true;
}
function referenceMerge(target,source,overwrite=false){
 scalarMap(target,{mutable:true});scalarMap(source);if(target===source)throw Error('filter-input-alias');if(typeof overwrite!=='boolean')throw Error('filter-overwrite-boolean-required');const out=Object.fromEntries(Object.entries(target));
 for(const [key,value]of Object.entries(source)){const has=Object.hasOwn(out,key);if(key==='brightness'&&has)out[key]=out[key]+value;else if(key==='contrast'&&has)out[key]=out[key]*value;else if(overwrite||!has)out[key]=value;}
 scalarMap(out);return out;
}
function cases(){const targets=[{},{brightness:0,contrast:1,blend:''},{brightness:-.5,contrast:0,blend:'a'},{brightness:.25,contrast:.5,enabled:false},{contrast:2,alpha:1},{brightness:1,enabled:true,other:null}],sources=[{},{brightness:0,contrast:1},{brightness:.5,contrast:2,blend:'b'},{brightness:-.25,contrast:0,enabled:true},{blend:'',other:null},{alpha:.5,enabled:false}];return targets.flatMap((target,ti)=>sources.flatMap((source,si)=>[false,true].map(overwrite=>({id:ti+'-'+si+'-'+Number(overwrite),target,source,overwrite,expected:referenceMerge(target,source,overwrite)}))));}
function cloneCases(){return [null,true,false,0,-1,.25,'','colour',[],[1,{a:null,b:[2]}],{},{filters:{brightness:.25,contrast:1,flags:[]}},{text:'测试',escaped:'a\\b"c',nested:[{value:0}]}];}
function extractModule(text){
 const ast=a.parse(text,{ecmaVersion:2025}),wanted=['emptyLayerFilter','mergeLayerData'],found=new Map(wanted.map(n=>[n,[]])),exports=new Map(wanted.map(n=>[n,[]]));
 function walk(n){if(!n||typeof n!=='object')return;if(n.type==='FunctionDeclaration'&&found.has(n.id?.name))found.get(n.id.name).push(n);
  if(n.type==='AssignmentExpression'&&n.operator==='='&&n.left?.type==='MemberExpression'&&!n.left.computed&&n.left.object.name==='Renderer'&&wanted.includes(n.left.property.name)&&n.right.type==='Identifier'&&n.right.name===n.left.property.name)exports.get(n.right.name).push(n);
  for(const [k,v]of Object.entries(n))if(!['start','end','loc','raw'].includes(k)){if(Array.isArray(v))v.forEach(walk);else if(v&&typeof v==='object')walk(v);}}
 walk(ast);const functions={};for(const name of wanted){if(found.get(name).length!==1||exports.get(name).length!==1)throw Error('filter-export-not-unique:'+name);const fn=found.get(name)[0],source=text.slice(fn.start,fn.end);functions[name]=name==='emptyLayerFilter'?factory(source):merge(source);}
 return {sourceSha256:S.hash(text),implementationSha256:implementationHash(),functions,scope:'source function and explicit export syntax; actual live binding and plain-data domain must be checked',defaultAdmissionChanged:false};
}
module.exports={factory,merge,scalarMap,referenceMerge,cases,cloneCases,extractModule,implementationHash};
