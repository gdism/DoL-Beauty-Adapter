/* Pure, bounded AST interpretation. Never eval source or invoke a supplied function. */
'use strict';
const A=require('../vendor/acorn/acorn.js'),crypto=require('crypto'),{isProxy}=require('util').types;
const hash=v=>crypto.createHash('sha256').update(v).digest('hex'),RX=Symbol('parsed-regex'),CHAIN=Symbol('optional-chain'),TDZ=Symbol('uninitialized');
const bad=new Set(['__proto__','prototype','constructor']),methods=new Set(['replace','replaceAll','normalize','toLowerCase','toUpperCase','includes','startsWith','endsWith','slice','substring','charAt','indexOf','trim']);
const stringMethods=Object.fromEntries([...methods].map(k=>[k,String.prototype[k]])),arrayIncludes=Array.prototype.includes;
function regex(node){
 const {pattern,flags}=node.regex;if(pattern.length>128||!/^g?i?u?$/.test(flags))throw Error('path-regex-flags-or-budget');
 // One simple atom (literal sequence or character class), optionally captured
 // and repeated once with +. No alternation, lookaround, nesting or backrefs.
 const atom='(?:\\[(?:\\\\[sSwWdD]|\\\\u[0-9a-fA-F]{4}|\\\\.|[^\\]\\\\])+\\]|(?:\\\\.|[^\\\\()[\\]{}*+?|^$])+)';
 if(!new RegExp('^\\^?(?:'+atom+'|\\('+atom+'\\))\\+?\\$?$').test(pattern))throw Error('path-regex-unsupported');
 return {[RX]:{pattern,flags}};
}
function snapshot(value,{maxNodes=20000,maxDepth=16,maxString=8192}={}){
 let nodes=0;const seen=new Map(),active=new Set();function visit(v,depth){
  if(++nodes>maxNodes||depth>maxDepth)throw Error('path-input-budget');if(v===null||v===undefined||typeof v==='boolean')return v;
  if(typeof v==='string'){if(v.length>maxString)throw Error('path-input-string-budget');return v;}if(typeof v==='number'){if(!Number.isFinite(v))throw Error('path-input-number');return v;}
  if(typeof v!=='object'||isProxy(v))throw Error('path-input-data-only');if(active.has(v))throw Error('path-input-cycle');if(seen.has(v))return seen.get(v);
  const proto=Object.getPrototypeOf(v);if(![Object.prototype,Array.prototype,null].includes(proto)||Object.getOwnPropertySymbols(v).length)throw Error('path-input-prototype');
  const out=Array.isArray(v)?[]:Object.create(null);seen.set(v,out);active.add(v);
  for(const key of Object.getOwnPropertyNames(v)){if(Array.isArray(v)&&key==='length')continue;if(bad.has(key))throw Error('path-input-key');const d=Object.getOwnPropertyDescriptor(v,key);if(!Object.hasOwn(d,'value'))throw Error('path-input-accessor');out[key]=visit(d.value,depth+1);}
  if(Array.isArray(v)){if(v.length>maxNodes||Object.keys(out).some(k=>!/^\d+$/.test(k)||Number(k)>=v.length)||Object.keys(out).length!==v.length)throw Error('path-input-array');out.length=v.length;}
  active.delete(v);return out;
 }return visit(value,0);
}
function parseFunction(spec){
 if(typeof spec.source!=='string'||Buffer.byteLength(spec.source)>4*1024*1024||spec.sourceSha256&&hash(spec.source)!==spec.sourceSha256)throw Error('path-source-binding');const range=spec.range||{start:0,end:spec.source.length};if(!Number.isSafeInteger(range.start)||!Number.isSafeInteger(range.end)||range.start<0||range.end<=range.start||range.end>spec.source.length)throw Error('path-source-range');
 const text=spec.source.slice(range.start,range.end);let node;
 if(spec.name){const ast=A.parse(text,{ecmaVersion:2025});if(ast.body.length!==1||ast.body[0].type!=='FunctionDeclaration'||ast.body[0].id.name!==spec.name)throw Error('path-helper-definition');node=ast.body[0];}
 else{try{const ast=A.parse('({'+text+'})',{ecmaVersion:2025}),p=ast.body[0].expression.properties[0];if(ast.body[0].expression.properties.length!==1||p.kind!=='init')throw Error('method');node=p.value;}catch{const ast=A.parse('('+text+')',{ecmaVersion:2025});if(ast.body.length!==1)throw Error('path-function');node=ast.body[0].expression;}}
 if(!['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(node.type)||node.async||node.generator||node.params.some(p=>p.type!=='Identifier')||new Set(node.params.map(p=>p.name)).size!==node.params.length)throw Error('path-function-parameters');
 return {node,proof:{sourcePath:spec.sourcePath||'provided-source',sourceSha256:hash(spec.source),range,functionHash:hash(text.replace(/\r\n?/g,'\n').trim())}};
}
function compile(spec){
 const root=parseFunction(spec);if(root.node.params.length>1)throw Error('path-root-arity');const primitiveBindings=snapshot(spec.bindings||{}),dataBindings=snapshot(spec.dataBindings||{}),definitions=new Map(),compiled=new Map(),limits={operations:20000,depth:24,maxString:8192,...spec.limits};if(!primitiveBindings||Array.isArray(primitiveBindings)||Object.values(primitiveBindings).some(v=>v!==null&&!['undefined','string','number','boolean'].includes(typeof v)))throw Error('path-capture-primitive-domain');
 if(!dataBindings||Array.isArray(dataBindings)||Object.keys(dataBindings).some(k=>Object.hasOwn(primitiveBindings,k)))throw Error('path-capture-data-domain');
 const dataNodes=new Set();function jsonData(v){if(Object.is(v,-0))throw Error('path-capture-data-json');if(v===undefined)throw Error('path-capture-data-json');if(v&&typeof v==='object'){if(dataNodes.has(v))throw Error('path-capture-data-alias');dataNodes.add(v);for(const child of Object.values(v))jsonData(child);}}
 jsonData(dataBindings);const bindings={...primitiveBindings,...dataBindings};
 if(!Number.isSafeInteger(limits.operations)||limits.operations<1||limits.operations>100000||!Number.isSafeInteger(limits.depth)||limits.depth<1||limits.depth>64||!Number.isSafeInteger(limits.maxString)||limits.maxString<1||limits.maxString>65536)throw Error('path-limits');
 if(!Array.isArray(spec.helpers||[])||(spec.helpers||[]).length>128)throw Error('path-helper-budget');for(const h of spec.helpers||[]){if(typeof h.name!=='string'||bad.has(h.name)||definitions.has(h.name))throw Error('path-helper-ambiguous');definitions.set(h.name,h);}
 let usesReturnSwitch=false;
 function validateFunction(fn,captured,stack){
  const params=new Set(fn.params.map(p=>p.name)),outer=new Set(Object.keys(captured)),captureScope={own:outer,parent:null},selfScope={own:new Set(fn.id?[fn.id.name]:[]),parent:captureScope},scope={own:params,parent:selfScope},usedCaptures=new Set(),directHelpers=new Set(),constants=new Set();
  function owner(s,name){for(;s;s=s.parent)if(s.own.has(name))return s;return null;}
  function has(s,name){for(;s;s=s.parent)if(s.own.has(name))return true;return false;}
  function expr(n,s){if(!n)throw Error('path-expression-missing');switch(n.type){
   case 'Literal':if(n.regex)regex(n);else if(n.value!==null&&!['string','number','boolean'].includes(typeof n.value))throw Error('path-literal');return;
   case 'Identifier':{const found=owner(s,n.name);if(found===selfScope)throw Error('path-function-self-reference');if(!found&&n.name!=='undefined')throw Error('path-unbound-identifier:'+n.name);if(found===captureScope)usedCaptures.add(n.name);if(!found&&n.name==='undefined')constants.add(n.name);return;}
   case 'ChainExpression':return expr(n.expression,s);
   case 'MemberExpression':if(n.object.type==='Super'||!n.computed&&bad.has(n.property.name))throw Error('path-member-key');expr(n.object,s);if(n.computed)expr(n.property,s);return;
   case 'ArrayExpression':if(n.elements.some(x=>!x||x.type==='SpreadElement')||n.elements.length>256)throw Error('path-array-expression');for(const x of n.elements)expr(x,s);return;
   case 'ObjectExpression':{const keys=new Set();for(const p of n.properties){if(p.type!=='Property'||p.kind!=='init'||p.method)throw Error('path-object-expression');const k=!p.computed&&p.key.type==='Identifier'?p.key.name:p.key.type==='Literal'?p.key.value:null;if(k===null||typeof k!=='string'||bad.has(k)||keys.has(k))throw Error('path-object-expression');keys.add(k);expr(p.value,s);}return;}
   case 'TemplateLiteral':for(const x of n.expressions)expr(x,s);return;
   case 'UnaryExpression':if(!['!','+','-','~','typeof','void'].includes(n.operator))throw Error('path-unary-operator');return expr(n.argument,s);
   case 'BinaryExpression':if(!['+','-','*','/','%','===','!==','==','!=','<','<=','>','>='].includes(n.operator))throw Error('path-binary-operator');expr(n.left,s);expr(n.right,s);return;
   case 'LogicalExpression':expr(n.left,s);expr(n.right,s);return;
   case 'ConditionalExpression':expr(n.test,s);expr(n.consequent,s);expr(n.alternate,s);return;
   case 'CallExpression':{
    if(n.optional||n.arguments.some(a=>a.type==='SpreadElement'))throw Error('path-call-shape');for(const a of n.arguments)expr(a,s);
    if(n.callee.type==='Identifier'){
     const name=n.callee.name;if(owner(s,name)===selfScope||stack.includes(name))throw Error('path-helper-recursion');if(has(s,name)||!definitions.has(name))throw Error('path-unknown-call:'+name);directHelpers.add(name);if(!compiled.has(name)){const helper=parseFunction(definitions.get(name));compiled.set(name,helper);helper.dependencies=validateFunction(helper.node,{},[...stack,name]);}return;
    }
    if(n.callee.type!=='MemberExpression'||n.callee.computed||!methods.has(n.callee.property.name))throw Error('path-method-call');return expr(n.callee.object,s);
   }
   default:throw Error('path-unsupported-expression:'+n.type);
  }}
  function statements(body,parent){const own=new Set();for(const n of body)if(n.type==='VariableDeclaration'){if(!['const','let'].includes(n.kind))throw Error('path-declaration-kind');for(const d of n.declarations){if(d.id.type!=='Identifier'||own.has(d.id.name)||params.has(d.id.name)&&parent===scope)throw Error('path-declaration-binding');own.add(d.id.name);}}const s={own,parent};for(const n of body)statement(n,s);}
  function statement(n,s){switch(n.type){case 'ReturnStatement':if(n.argument)expr(n.argument,s);return;case 'VariableDeclaration':for(const d of n.declarations){if(!d.init&&n.kind==='const')throw Error('path-const-initializer');if(d.init)expr(d.init,s);}return;case 'IfStatement':expr(n.test,s);statement(n.consequent,s);if(n.alternate)statement(n.alternate,s);return;case 'BlockStatement':return statements(n.body,s);
   case 'SwitchStatement':{
    usesReturnSwitch=true;expr(n.discriminant,s);if(n.cases.length>128)throw Error('path-switch-budget');let defaults=0;const labels=new Set();
    for(const clause of n.cases){
     if(clause.test===null)defaults++;else{const t=clause.test;if(t.type!=='Literal'||t.regex||t.value!==null&&!['string','number','boolean'].includes(typeof t.value)||typeof t.value==='number'&&!Number.isFinite(t.value))throw Error('path-switch-literal-label');const key=typeof t.value+':'+String(t.value);if(labels.has(key))throw Error('path-switch-duplicate-label');labels.add(key);}
     if(clause.consequent.length!==1||clause.consequent[0].type!=='ReturnStatement')throw Error('path-switch-direct-return');statement(clause.consequent[0],s);
    }
    if(defaults!==1)throw Error('path-switch-total-default');return;
   }
   case 'EmptyStatement':return;default:throw Error('path-unsupported-statement:'+n.type);}}
  if(fn.body.type==='BlockStatement')statements(fn.body.body,scope);else expr(fn.body,scope);return {captures:[...usedCaptures].sort(),callees:[...directHelpers].sort(),constants:[...constants].sort()};
 }
 const rootDependencies=validateFunction(root.node,bindings,[]);
 function evaluate(input){
  const options=snapshot(input),capture=snapshot(bindings);let operations=0;const observedReads=new Set(),observedHelpers=new Set();
  const tick=()=>{if(++operations>limits.operations)throw Error('path-operation-budget');};
  const primitive=v=>v===null||['undefined','string','number','boolean'].includes(typeof v);
  const text=v=>{if(!primitive(v))throw Error('path-coercion-data-only');return String(v);};
  const bounded=v=>{if(typeof v==='string'&&v.length>limits.maxString)throw Error('path-output-string-budget');if(typeof v==='number'&&!Number.isFinite(v))throw Error('path-output-number');return v;};
  function get(object,key){if(typeof key!=='string'&&typeof key!=='number')throw Error('path-member-key-type');key=String(key);if(bad.has(key))throw Error('path-member-key');if(object===null||object===undefined)throw Error('path-null-member');if(typeof object==='string')return key==='length'?object.length:/^(0|[1-9]\d*)$/.test(key)?object[Number(key)]:undefined;if(typeof object!=='object')return undefined;const d=Object.getOwnPropertyDescriptor(object,key);if(d&&!Object.hasOwn(d,'value'))throw Error('path-member-accessor');return d?.value;}
  class Frame{constructor(parent=null){this.parent=parent;this.values=new Map();}lookup(name){for(let f=this;f;f=f.parent)if(f.values.has(name)){const v=f.values.get(name);if(v===TDZ)throw Error('path-temporal-dead-zone');return v;}if(name==='undefined')return undefined;throw Error('path-unbound-identifier:'+name);}}
  function describeRead(n){if(n.type==='Identifier')return n.name;if(n.type==='MemberExpression'){const p=n.computed?n.property.type==='Literal'?String(n.property.value):'*':n.property.name;return describeRead(n.object)+'.'+p;}return 'expression';}
  function run(fn,args,captured,depth){if(depth>limits.depth)throw Error('path-call-depth');tick();const outer=new Frame();for(const [k,v]of Object.entries(captured))outer.values.set(k,v);const frame=new Frame(outer);fn.params.forEach((p,i)=>frame.values.set(p.name,args[i]));
   function expression(n,env){tick();switch(n.type){
    case 'Literal':return n.regex?regex(n):n.value;
    case 'Identifier':return env.lookup(n.name);
    case 'ChainExpression':{const v=expression(n.expression,env);return v===CHAIN?undefined:v;}
    case 'MemberExpression':{const object=expression(n.object,env);if(object===CHAIN||n.optional&&object==null)return CHAIN;const key=n.computed?expression(n.property,env):n.property.name;observedReads.add(describeRead(n));return get(object,key);}
    case 'ArrayExpression':return n.elements.map(x=>expression(x,env));
    case 'ObjectExpression':return Object.fromEntries(n.properties.map(p=>[p.key.type==='Identifier'?p.key.name:p.key.value,expression(p.value,env)]));
    case 'TemplateLiteral':{let out=n.quasis[0].value.cooked;for(let i=0;i<n.expressions.length;i++)out=bounded(out+text(expression(n.expressions[i],env))+n.quasis[i+1].value.cooked);return out;}
    case 'UnaryExpression':{const v=expression(n.argument,env);if(n.operator==='!')return !v;if(n.operator==='typeof')return typeof v;if(n.operator==='void')return undefined;if(!primitive(v))throw Error('path-unary-coercion');return bounded(n.operator==='+'?+v:n.operator==='-'?-v:~v);}
    case 'LogicalExpression':{const a=expression(n.left,env);return n.operator==='&&'?a?expression(n.right,env):a:n.operator==='||'?a?a:expression(n.right,env):a==null?expression(n.right,env):a;}
    case 'ConditionalExpression':return expression(expression(n.test,env)?n.consequent:n.alternate,env);
    case 'BinaryExpression':{const a=expression(n.left,env),b=expression(n.right,env);if(n.operator==='===')return a===b;if(n.operator==='!==')return a!==b;if(!primitive(a)||!primitive(b))throw Error('path-binary-coercion');switch(n.operator){case '+':return bounded(a+b);case '-':return bounded(a-b);case '*':return bounded(a*b);case '/':return bounded(a/b);case '%':return bounded(a%b);case '==':return a==b;case '!=':return a!=b;case '<':return a<b;case '<=':return a<=b;case '>':return a>b;case '>=':return a>=b;}throw Error('path-binary-operator');}
    case 'CallExpression':{
     if(n.callee.type==='Identifier'){const name=n.callee.name,helper=compiled.get(name);observedHelpers.add(name);return run(helper.node,n.arguments.map(a=>expression(a,env)),{},depth+1);}
     const target=expression(n.callee.object,env);if(target===CHAIN||n.callee.optional&&target==null)return CHAIN;const name=n.callee.property.name,args=n.arguments.map(a=>expression(a,env));
     if(Array.isArray(target)){if(name!=='includes'||args.length<1||args.length>2||args[1]!==undefined&&typeof args[1]!=='number')throw Error('path-array-method-domain');return arrayIncludes.call(target,...args);}
     if(typeof target!=='string')throw Error('path-string-method-domain');if(args.some(a=>a!==undefined&&!primitive(a)&&!a?.[RX]))throw Error('path-string-method-argument');
     if(['replace','replaceAll'].includes(name)){if(args.length!==2||typeof args[1]!=='string'||!(typeof args[0]==='string'||args[0]?.[RX]))throw Error('path-replace-domain');const pattern=args[0]?.[RX];return bounded(stringMethods[name].call(target,pattern?new RegExp(pattern.pattern,pattern.flags):args[0],args[1]));}
     if(args.some(a=>!primitive(a)))throw Error('path-string-method-argument');if(name==='normalize'&&(args.length>1||args[0]!==undefined&&!['NFC','NFD','NFKC','NFKD'].includes(args[0])))throw Error('path-normalize-domain');return bounded(stringMethods[name].call(target,...args));
    }
    default:throw Error('path-unsupported-expression:'+n.type);
   }}
   function statements(body,parent){const env=new Frame(parent);for(const n of body)if(n.type==='VariableDeclaration')for(const d of n.declarations)env.values.set(d.id.name,TDZ);for(const n of body){const r=statement(n,env);if(r)return r;}return null;}
   function statement(n,env){tick();switch(n.type){case 'ReturnStatement':return {value:n.argument?expression(n.argument,env):undefined};case 'VariableDeclaration':for(const d of n.declarations)env.values.set(d.id.name,d.init?expression(d.init,env):undefined);return null;case 'IfStatement':return expression(n.test,env)?statement(n.consequent,env):n.alternate?statement(n.alternate,env):null;case 'BlockStatement':return statements(n.body,env);
    case 'SwitchStatement':{const value=expression(n.discriminant,env);let fallback;for(const clause of n.cases){tick();if(clause.test===null)fallback=clause;else if(expression(clause.test,env)===value)return statement(clause.consequent[0],env);}return statement(fallback.consequent[0],env);}
    case 'EmptyStatement':return null;default:throw Error('path-unsupported-statement:'+n.type);}}
   return fn.body.type==='BlockStatement'?statements(fn.body.body,frame)?.value:expression(fn.body,frame);
  }
  const value=run(root.node,[options],capture,0);return {value:bounded(value),reads:[...observedReads].sort(),helpers:[...observedHelpers].sort(),operations};
 }
 const proof={template:'pure-path-expression-v1',templateVersion:Object.keys(dataBindings).length?3:usesReturnSwitch?2:1,root:{...root.proof,callees:rootDependencies.callees,constants:rootDependencies.constants},bindings:Object.fromEntries(rootDependencies.captures.map(k=>{const v=bindings[k];if(Object.hasOwn(dataBindings,k))return [k,{type:'data',sha256:hash(JSON.stringify(v))}];return [k,{type:v===null?'null':typeof v,value:v===undefined?null:typeof v==='number'&&Object.is(v,-0)?'-0':v}];})),helpers:Object.fromEntries([...compiled].sort(([a],[b])=>a.localeCompare(b)).map(([n,v])=>[n,{...v.proof,callees:v.dependencies.callees,constants:v.dependencies.constants}])),premises:['ordinary unchanged primitive string/array intrinsics','supplied closure bindings match actual selected layer','source helper definitions and lexical bindings unchanged'],sourceClosureProven:false,runtimeVerified:false,readyToApply:false};
 return {evaluate,proof,proofHash:hash(JSON.stringify(proof))};
}
// A separate narrow catalog template. Literal labels do not bound natural input states.
function literalSwitchCatalog(spec){
 const program=compile(spec),fn=parseFunction(spec).node;
 if(fn.params.length!==1||fn.body.type!=='BlockStatement'||fn.body.body.length!==1||fn.body.body[0].type!=='SwitchStatement')throw Error('path-switch-catalog-shape');
 const node=fn.body.body[0],keys=[];let target=node.discriminant;
 while(target.type==='MemberExpression'){
  const key=target.computed?target.property.type==='Literal'?target.property.value:null:target.property.name;
  if(target.optional||typeof key!=='string'||!key||bad.has(key)||keys.length>=8)throw Error('path-switch-catalog-target');keys.unshift(key);target=target.object;
 }
 if(!keys.length||target.type!=='Identifier'||target.name!==fn.params[0].name)throw Error('path-switch-catalog-target');
 const encode=value=>({type:value===null?'null':typeof value,...(value===undefined?{}:{value})});
 const output=clause=>{const n=clause.consequent[0].argument;if(!n)return encode(undefined);if(n.type!=='Literal'||n.regex||n.value!==null&&!['string','number','boolean'].includes(typeof n.value)||typeof n.value==='number'&&!Number.isFinite(n.value))throw Error('path-switch-catalog-return-domain');return encode(n.value);};
 const cases=node.cases.filter(c=>c.test!==null).map(c=>({input:encode(c.test.value),output:output(c)})),defaultOutput=output(node.cases.find(c=>c.test===null));
 const catalog={template:'literal-return-switch-catalog-v1',templateVersion:1,optionPath:keys,cases,defaultOutput,defaultExcludes:cases.map(c=>({...c.input})),programProof:program.proof,programProofHash:program.proofHash,premises:['exact unchanged source and runtime function binding','ordinary option data and strict equality','all other consumer, producer and image contracts remain separate'],naturalInputDomainProven:false,runtimeVerified:false,readyToApply:false};
 return {...catalog,catalogHash:hash(JSON.stringify(catalog))};
}
module.exports={compile,snapshot,literalSwitchCatalog};
