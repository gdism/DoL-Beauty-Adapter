/* Read bounded original clothing data; never invoke a game initializer or constructor. */
'use strict';
const A=require('../vendor/acorn/acorn.js'),S=require('./source-contracts.cjs');
const fields=['name','slot','variable','accessory_integrity_img','pattern_layer','altposition','altdisabled'];
const bad=new Set(['__proto__','prototype','constructor']);
function key(n){return n?.type==='Identifier'?n.name:n?.type==='Literal'&&typeof n.value==='string'?n.value:null;}
function plain(n){if(Array.isArray(n))return n.map(plain);if(!n||typeof n!=='object')return n;return Object.fromEntries(Object.entries(n).filter(([k])=>!['start','end','raw'].includes(k)).map(([k,v])=>[k,plain(v)]));}
const shape=text=>JSON.stringify(plain(A.parse(text,{ecmaVersion:2025}).body[0]));
const copy=shape('Object.keys(props).forEach(prop => { this[prop] = props[prop]; });');
const cleanup=shape('Object.keys(this).forEach(key => { if (this[key] === undefined) delete this[key]; });');
function readLiteral(node,budget={count:0},depth=0){
 if(++budget.count>30000||depth>16)throw Error('clothing-literal-budget');
 if(node?.type==='Literal'&&!node.regex&&(node.value===null||['string','number','boolean'].includes(typeof node.value))){if(typeof node.value==='string'&&node.value.length>8192||typeof node.value==='number'&&(!Number.isFinite(node.value)||Object.is(node.value,-0)))throw Error('clothing-literal-value');return node.value;}
 if(node?.type==='UnaryExpression'&&node.operator==='-'&&node.argument.type==='Literal'&&typeof node.argument.value==='number'&&node.argument.value>0&&Number.isFinite(node.argument.value))return -node.argument.value;
 if(node?.type==='ArrayExpression'){if(node.elements.some(n=>!n||n.type==='SpreadElement'))throw Error('clothing-literal-array');return node.elements.map(n=>readLiteral(n,budget,depth+1));}
 if(node?.type==='ObjectExpression'){const out=Object.create(null);for(const p of node.properties){const k=p.type==='Property'&&!p.computed&&!p.method&&!p.shorthand&&p.kind==='init'?key(p.key):null;if(k===null||bad.has(k)||Object.hasOwn(out,k))throw Error('clothing-literal-key');out[k]=readLiteral(p.value,budget,depth+1);}return out;}
 throw Error('clothing-nonliteral-record');
}
function constructorFields(source,name){
 const ast=A.parse(source,{ecmaVersion:2025}),classes=ast.body.filter(n=>n.type==='ClassDeclaration'&&n.id?.name===name);if(classes.length!==1||classes[0].superClass)throw Error('clothing-constructor-class');
 const defaults=Object.create(null),methods=[],declared=new Set();for(const p of classes[0].body.body){if(p.static||p.computed||bad.has(key(p.key))&&key(p.key)!=='constructor')throw Error('clothing-constructor-field');if(p.type==='PropertyDefinition'){const k=key(p.key);if(k===null||bad.has(k)||declared.has(k))throw Error('clothing-constructor-field');declared.add(k);if(p.value)defaults[k]=readLiteral(p.value);}else if(p.type==='MethodDefinition'&&p.kind==='constructor')methods.push(p.value);else throw Error('clothing-constructor-method');}
 const fn=methods[0];if(methods.length!==1||fn.async||fn.generator||fn.params.length!==1||fn.params[0].name!=='props')throw Error('clothing-constructor-shape');
 const statements=fn.body.body;if(JSON.stringify(plain(statements[0]))!==copy)throw Error('clothing-constructor-copy');let deletes=0;
 function expr(n){if(!n)throw Error('clothing-constructor-expression');if(n.type==='Literal'&&!n.regex)return;if(n.type==='Identifier'&&n.name==='undefined')return;if(n.type==='ThisExpression')throw Error('clothing-constructor-this-escape');
  if(n.type==='MemberExpression'&&!n.optional&&!n.computed&&n.object.type==='ThisExpression'&&key(n.property)&&!bad.has(key(n.property)))return;
  if(n.type==='MemberExpression'&&!n.optional&&!n.computed&&n.property.name==='length'){expr(n.object);return;}
  if(['UnaryExpression','LogicalExpression','BinaryExpression','ConditionalExpression'].includes(n.type)){if(n.type==='UnaryExpression'){if(!['!','+','-','typeof'].includes(n.operator))throw Error('clothing-constructor-operator');expr(n.argument);}else if(n.type==='ConditionalExpression'){expr(n.test);expr(n.consequent);expr(n.alternate);}else{expr(n.left);expr(n.right);}return;}
  if(n.type==='CallExpression'&&!n.optional&&n.callee.type==='MemberExpression'&&!n.callee.computed&&['substring','toUpperCase','slice','includes'].includes(n.callee.property.name)){expr(n.callee.object);n.arguments.forEach(expr);return;}
  throw Error('clothing-constructor-expression');
 }
 function statement(n){if(JSON.stringify(plain(n))===cleanup){deletes++;return;}if(n.type==='BlockStatement'){n.body.forEach(statement);return;}if(n.type==='IfStatement'){expr(n.test);statement(n.consequent);if(n.alternate)statement(n.alternate);return;}if(n.type==='EmptyStatement')return;
  if(n.type==='ExpressionStatement'&&n.expression.type==='AssignmentExpression'){const e=n.expression,k=e.left.type==='MemberExpression'&&!e.left.computed&&e.left.object.type==='ThisExpression'?key(e.left.property):null;if(!k||bad.has(k)||fields.includes(k)||!['=','??='].includes(e.operator))throw Error('clothing-constructor-path-write');expr(e.right);return;}throw Error('clothing-constructor-statement');
 }
 statements.slice(1).forEach(statement);if(deletes!==1)throw Error('clothing-constructor-cleanup');return {defaults,range:{start:classes[0].start,end:classes[0].end},pathFieldsUnchanged:true};
}
function analyze({source,sourceSha256=S.hash(source),sourcePath='clothing.js',initializer='initHead',slot='head',constructor}={}){
 if(typeof source!=='string'||Buffer.byteLength(source)>2*1024*1024||S.hash(source)!==sourceSha256||initializer!=='initHead'||slot!=='head')throw Error('clothing-source-binding');
 const ast=A.parse(source,{ecmaVersion:2025}),defs=ast.body.filter(n=>n.type==='FunctionDeclaration'&&n.id.name===initializer);if(defs.length!==1||defs[0].async||defs[0].generator||defs[0].params.length)throw Error('clothing-initializer');
 const fn=defs[0],first=fn.body.body[0],decl=first?.declarations?.[0];if(first?.type!=='VariableDeclaration'||first.kind!=='const'||first.declarations.length!==1||decl.id.name!=='clothing'||decl.init?.type!=='ArrayExpression'||decl.init.elements.length>2048)throw Error('clothing-table');
 if(JSON.stringify(plain(fn.body.body[1]))!==shape('setup.clothes.head = clothing;'))throw Error('clothing-table-install');
 let ctor=null;if(decl.init.elements.some(n=>n?.type==='NewExpression')){if(!constructor||typeof constructor.source!=='string'||S.hash(constructor.source)!==constructor.sourceSha256)throw Error('clothing-constructor-binding');ctor=constructorFields(constructor.source,'ClothesItem');}
 const records=[],names=new Set(),indices=new Set(),budget={count:0};for(const n of decl.init.elements){let object=n,kind='literal';if(n?.type==='NewExpression'){if(n.callee.type!=='Identifier'||n.callee.name!=='ClothesItem'||n.arguments.length!==1)throw Error('clothing-constructor-call');object=n.arguments[0];kind='constructor-literal';}if(object?.type!=='ObjectExpression')throw Error('clothing-record-object');const raw=readLiteral(object,budget),values={...(kind==='constructor-literal'?ctor.defaults:{}),...raw};if(values.slot!==slot||typeof values.name!=='string'||!values.name||typeof values.variable!=='string'||!values.variable||!Number.isSafeInteger(values.index)||values.index<0||names.has(values.name)||indices.has(values.index))throw Error('clothing-record-identity');names.add(values.name);indices.add(values.index);const data=Object.fromEntries(fields.filter(k=>Object.hasOwn(values,k)).map(k=>[k,values[k]]));records.push({id:values.name,index:values.index,data,kind,range:{start:n.start,end:n.end},sha256:S.hash(source.slice(n.start,n.end))});}
 return {records,evidence:{sourcePath,sourceSha256,initializer,tableRange:{start:decl.init.start,end:decl.init.end},recordCount:records.length,constructor:ctor?{sourcePath:constructor.sourcePath,sourceSha256:constructor.sourceSha256,range:ctor.range,pathFieldsUnchanged:true}:null,pathFields:fields,scope:'literal base head definitions and unchanged path fields only; initializer invocation, modded additions and runtime mutation remain premises'},runtimeVerified:false};
}
module.exports={analyze,constructorFields};
