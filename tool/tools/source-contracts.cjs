/* Static model consumers only. Input game code is parsed, never evaluated. */
'use strict';
const crypto=require('crypto');
const acorn=require('../vendor/acorn/acorn.js');
const F=require('./frame-contracts.cjs');
const hash=value=>crypto.createHash('sha256').update(typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value)).digest('hex');
const key=node=>node?.type==='Identifier'?node.name:node?.type==='Literal'&&typeof node.value==='string'?node.value:null;
function member(node){
 if(node?.type==='Identifier')return node.name;
 if(node?.type==='MemberExpression'){const parent=member(node.object),part=node.computed?(node.property.type==='Literal'?String(node.property.value):null):key(node.property);return parent&&part!==null?parent+'.'+part:null;}
 return null;
}
function visit(node,fn){
 if(!node||typeof node!=='object')return;fn(node);
 for(const [name,value]of Object.entries(node)){if(['start','end','loc','raw'].includes(name))continue;if(Array.isArray(value))value.forEach(x=>visit(x,fn));else if(value&&typeof value==='object')visit(value,fn);}
}
function canonical(node,{assetPaths=false,assetOffsets=null}={}){
 if(Array.isArray(node))return node.map(x=>canonical(x,{assetPaths,assetOffsets}));
 if(!node||typeof node!=='object')return node;
 const output=assetPaths&&(!assetOffsets||assetOffsets.has(node.start));
 if(output&&node.type==='Literal'&&typeof node.value==='string'&&node.value.startsWith('img/'))return {type:'AssetLiteral'};
 if(output&&node.type==='TemplateLiteral'&&node.quasis[0].value.cooked?.startsWith('img/'))return {type:'AssetTemplate',expressions:node.expressions.map(x=>canonical(x))};
 const out={};for(const name of Object.keys(node).sort())if(!['start','end','loc','raw'].includes(name))out[name]=canonical(node[name],{assetPaths,assetOffsets});return out;
}
function paths(fn,source){
 const results=[];
 const locals=new Map();visit(fn.body,n=>{if(n.type==='VariableDeclarator'&&n.id.type==='Identifier')locals.set(n.id.name,locals.has(n.id.name)?null:n.init);});
 // Only function-body const bindings can justify excluding an unsupported
 // consumer from other directories. Ordinary inference remains insufficient.
 const topConst=new Set((fn.body.body||[]).filter(n=>n.type==='VariableDeclaration'&&n.kind==='const').flatMap(n=>n.declarations.filter(d=>d.id.type==='Identifier').map(d=>d.id.name)));
 let lexicalSafe=(fn.params||[]).every(p=>p.type==='Identifier');
 visit(fn.body,n=>{if(['FunctionExpression','ArrowFunctionExpression','FunctionDeclaration','ClassDeclaration','ClassExpression','CatchClause','WithStatement'].includes(n.type)||n.type==='VariableDeclarator'&&n.id.type!=='Identifier'||n.type==='CallExpression'&&member(n.callee)==='eval')lexicalSafe=false;});
 function parameter(node,seen=new Set()){
  const name=member(node);
  if(name?.startsWith('options.'))return {simple:true,bindingTarget:name};
  if(node?.type==='Literal'&&['string','number','boolean'].includes(typeof node.value))return {simple:true,domain:[String(node.value)],exhaustiveDomain:true};
  if(node?.type==='ConditionalExpression'){
   const a=parameter(node.consequent,seen),b=parameter(node.alternate,seen);
   if(a.domain&&b.domain)return {simple:true,domain:[...new Set([...a.domain,...b.domain])],exhaustiveDomain:!!a.exhaustiveDomain&&!!b.exhaustiveDomain};
  }
  if(node?.type==='Identifier'&&!seen.has(node.name)&&locals.get(node.name)){const result=parameter(locals.get(node.name),new Set([...seen,node.name]));return {...result,exhaustiveDomain:!!result.exhaustiveDomain&&lexicalSafe&&topConst.has(node.name)};}
  return {simple:false};
 }
 function output(node,guards=[]){
  if(!node)return;
  if(node.type==='ConditionalExpression'){output(node.consequent,[...guards,{test:canonical(node.test),truthy:true}]);output(node.alternate,[...guards,{test:canonical(node.test),truthy:false}]);return;}
  if(node.type==='Literal'&&typeof node.value==='string'&&/^img\/.*\.(png|gif|webp|jpe?g)$/i.test(node.value))results.push({offset:node.start,quasis:[node.value],parameters:[],guards});
  if(node.type==='TemplateLiteral'&&node.quasis[0].value.cooked?.startsWith('img/')&&/\.(png|gif|webp|jpe?g)$/i.test(node.quasis.at(-1).value.cooked||'')){
   const parameters=node.expressions.map(x=>({key:hash(canonical(x)),expression:source.slice(x.start,x.end),...parameter(x)}));
   results.push({offset:node.start,quasis:node.quasis.map(x=>x.value.cooked),parameters,guards});
  }
 }
 function statements(node,guards=[]){
  if(!node||typeof node!=='object')return;
  if(node.type==='ReturnStatement'){output(node.argument,guards);return;}
  if(node.type==='IfStatement'){statements(node.consequent,[...guards,{test:canonical(node.test),truthy:true}]);statements(node.alternate,[...guards,{test:canonical(node.test),truthy:false}]);return;}
  if(['FunctionExpression','FunctionDeclaration','ArrowFunctionExpression'].includes(node.type))return;
  for(const value of Object.values(node)){if(Array.isArray(value))value.forEach(x=>statements(x,guards));else if(value&&typeof value==='object')statements(value,guards);}
 }
 if(fn.type==='ArrowFunctionExpression'&&fn.body.type!=='BlockStatement')output(fn.body);
 else statements(fn.body);
 return results.sort((a,b)=>a.offset-b.offset).map((pattern,index)=>({...pattern,index}));
}
function functionPurity(fn){
 const calls=new Set(),reasons=new Set(),declared=new Set(['between','undefined']);
 for(const p of fn.params||[]){const id=p.type==='AssignmentPattern'?p.left:p;if(id.type==='Identifier')declared.add(id.name);}
 visit(fn,node=>{if(node.type==='VariableDeclarator'&&node.id.type==='Identifier')declared.add(node.id.name);});
 function references(node,parent,field){
  if(!node||typeof node!=='object')return;
  if(node.type==='Identifier'&&!declared.has(node.name)){
   const keyOnly=(parent?.type==='MemberExpression'&&field==='property'&&!parent.computed)||(parent?.type==='Property'&&field==='key'&&!parent.computed);
   if(!keyOnly)reasons.add('free-identifier:'+node.name);
  }
  for(const [name,value]of Object.entries(node))if(!['start','end','loc','raw'].includes(name)){if(Array.isArray(value))value.forEach(x=>references(x,node,name));else if(value&&typeof value==='object')references(value,node,name);}
 }
 references(fn,null,null);
 visit(fn,node=>{
  if(node!==fn&&['FunctionExpression','ArrowFunctionExpression','FunctionDeclaration'].includes(node.type))reasons.add('nested-function');
  if(['AssignmentExpression','UpdateExpression','AwaitExpression','YieldExpression','NewExpression','ThisExpression','TaggedTemplateExpression'].includes(node.type))reasons.add('effect-or-context:'+node.type);
  if(node.type==='UnaryExpression'&&node.operator==='delete')reasons.add('effect-or-context:delete');
  if(node.type==='CallExpression'){const name=member(node.callee);calls.add(name||'dynamic-call');if(name!=='between')reasons.add('unverified-call:'+(name||'dynamic'));}
  if(node.type==='Identifier'&&['V','T','State','window','document','setup','Renderer'].includes(node.name))reasons.add('global-context:'+node.name);
 });return {calls:[...calls].sort(),reasons:[...reasons].sort()};
}
function optionHints(properties){
 const hints=new Map(),addHint=(name,value)=>{if(!hints.has(name))hints.set(name,new Set());hints.get(name).add(value);};
 function booleanHints(node){
  if(!node)return;
  if(node.type==='LogicalExpression'){booleanHints(node.left);booleanHints(node.right);}
  else if(node.type==='UnaryExpression'&&node.operator==='!')booleanHints(node.argument);
  else {const name=member(node);if(name?.startsWith('options.')){addHint(name,false);addHint(name,true);}}
 }
 for(const p of properties)if(key(p.key)==='showfn')visit(p.value,n=>{if(n.type==='ReturnStatement')booleanHints(n.argument);});
 visit(properties.map(p=>p.value),node=>{
  if(node.type==='BinaryExpression'&&['===','==','!==','!='].includes(node.operator)){
   for(const[a,b]of [[node.left,node.right],[node.right,node.left]]){const name=member(a);if(name?.startsWith('options.')&&b.type==='Literal'&&['string','number','boolean'].includes(typeof b.value))addHint(name,b.value);}
  }
  if(node.type==='BinaryExpression'&&['>','>=','<','<='].includes(node.operator)){
   const name=member(node.left),b=node.right;if(name?.startsWith('options.')&&b.type==='Literal'&&typeof b.value==='number')for(const value of [b.value,b.value-1,b.value+1])addHint(name,value);
  }
  if(node.type==='SwitchStatement'){const name=member(node.discriminant);if(name?.startsWith('options.'))for(const c of node.cases)if(c.test?.type==='Literal')addHint(name,c.test.value);}
  if(['IfStatement','ConditionalExpression'].includes(node.type))booleanHints(node.test);
 });
 return Object.fromEntries([...hints].map(([k,v])=>[k,[...v]]));
}
// Test-state hints only: never evaluate model code or broaden rule eligibility.
function environmentHints(preprocess,hints){
 const result={},safe=name=>/^(T|V)(\.[A-Za-z_$][\w$]*)+$/.test(name)&&!name.split('.').some(p=>['__proto__','constructor','prototype'].includes(p));
 function leaves(n){
  const name=member(n);if(name&&safe(name))return [name];
  if(n?.type==='Literal'&&typeof n.value==='boolean')return [];
  if(n?.type==='UnaryExpression'&&n.operator==='!')return leaves(n.argument);
  if(n?.type==='LogicalExpression'&&['&&','||'].includes(n.operator)){const a=leaves(n.left),b=leaves(n.right);if(a&&b)return [...a,...b];}
  return null;
 }
 if(preprocess)visit(preprocess.body,n=>{
  if(n.type!=='AssignmentExpression'||n.operator!=='=')return;
  const values=hints[member(n.left)];if(!values?.length||!values.every(v=>typeof v==='boolean'))return;
  for(const name of leaves(n.right)||[])result[name]=[false,true];
 });return result;
}
function functionHashes(properties,source){
 const result={};
 for(const p of properties)if(p.type==='Property'&&['FunctionExpression','ArrowFunctionExpression'].includes(p.value.type))result[key(p.key)]=hash(source.slice(p.method?p.start:p.value.start,p.method?p.end:p.value.end).replace(/\r\n/g,'\n').trim());
 return result;
}
function analyze(source,{sourcePath='synthetic.js',sourceSha256=hash(source)}={}){
 const ast=acorn.parse(source,{ecmaVersion:2025,sourceType:'script',allowReturnOutsideFunction:true});
 const objects=new Map(),models=[],consumers=[],unsupported=[],helpers=[];
 for(const statement of ast.body){
  if(statement.type==='FunctionDeclaration'&&statement.id?.name==='between')helpers.push({name:'between',sourceHash:hash(source.slice(statement.start,statement.end).replace(/\r\n/g,'\n').trim()),logicHash:hash(canonical(statement)),purity:functionPurity(statement),functionAST:canonical(statement)});
 }
 visit(ast,node=>{if(node.type==='VariableDeclarator'&&node.id.type==='Identifier'&&node.init?.type==='ObjectExpression')objects.set(node.id.name,node.init);});
 visit(ast,node=>{
  if(node.type!=='AssignmentExpression'||node.operator!=='=')return;
  const target=member(node.left);if(!target?.startsWith('Renderer.CanvasModels.')||target.split('.').length!==3)return;
  const modelName=target.split('.')[2],definition=node.right.type==='ObjectExpression'?node.right:node.right.type==='Identifier'?objects.get(node.right.name):null;
  if(!definition){unsupported.push({model:modelName,reason:'dynamic-model-definition'});return;}
  const props=new Map(definition.properties.filter(p=>p.type==='Property').map(p=>[key(p.key),p]));
  const geometry={};let geometryStatic=true;
  for(const field of ['width','height','frames','scale']){const value=props.get(field)?.value;if(value?.type==='Literal')geometry[field]=value.value;else if(value){geometryStatic=false;geometry[field]=null;}}
  if(!Number.isInteger(geometry.width)||!Number.isInteger(geometry.height))geometryStatic=false;
  const layers=props.get('layers')?.value;
  models.push({name:modelName,geometry,geometryStatic});
  if(layers?.type!=='ObjectExpression'){unsupported.push({model:modelName,reason:'dynamic-layers'});return;}
  for(const layer of layers.properties){
   const layerName=key(layer.key);
   if(layer.type!=='Property'||layer.computed||!layerName||layer.value.type!=='ObjectExpression'){unsupported.push({model:modelName,layer:layerName,reason:'dynamic-layer-or-factory'});continue;}
   if(layer.value.properties.some(p=>p.type!=='Property'||p.computed||p.kind!=='init')){unsupported.push({model:modelName,layer:layerName,reason:'dynamic-layer-properties'});continue;}
   const assetOffsets=new Set(layer.value.properties.filter(p=>['srcfn','masksrcfn'].includes(key(p.key))&&['FunctionExpression','ArrowFunctionExpression'].includes(p.value?.type)).flatMap(p=>paths(p.value,source).map(p=>p.offset)));
   const shape=hash(canonical(layer.value,{assetPaths:true,assetOffsets}));
   for(const property of layer.value.properties){
    const field=key(property.key);if(!['srcfn','masksrcfn'].includes(field))continue;
    if(property.type!=='Property'||property.kind!=='init'||!['FunctionExpression','ArrowFunctionExpression'].includes(property.value.type)){unsupported.push({model:modelName,layer:layerName,field,reason:'indirect-consumer-function'});continue;}
    const fn=property.value,patterns=paths(fn,source),purity=functionPurity(fn),raw=source.slice(property.method?property.start:fn.start,property.method?property.end:fn.end).replace(/\r\n/g,'\n').trim();
    const layerGeometry={...geometry};let layerGeometryStatic=geometryStatic;
    for(const p of layer.value.properties){const name=key(p.key);if(['width','height','frames','scale'].includes(name)){if(p.value?.type==='Literal')layerGeometry[name]=p.value.value;else layerGeometryStatic=false;}if(['widthfn','heightfn','framesfn','scalefn'].includes(name))layerGeometryStatic=false;}
    const witnessHints=optionHints(layer.value.properties.filter(p=>['srcfn','masksrcfn','showfn'].includes(key(p.key)))),stateHints=optionHints(layer.value.properties);
    const layerFunctionHashes=functionHashes(layer.value.properties,source),modelFunctionHashes=functionHashes(definition.properties,source);
    const show=layer.value.properties.find(p=>key(p.key)==='showfn')?.value;
    consumers.push({id:modelName+'.'+layerName+'.'+field,model:modelName,layer:layerName,field,sourcePath,sourceSha256,geometry,layerGeometry,geometryStatic:layerGeometryStatic,layerLogicHash:shape,functionLogicHash:hash(canonical(fn,{assetPaths:true,assetOffsets})),functionSourceHash:hash(raw),functionHashes:layerFunctionHashes,modelFunctionHashes,patterns:patterns.map(({offset,...p})=>p),purity,witnessHints,stateHints,environmentHints:environmentHints(props.get('preprocess')?.value,{...witnessHints,...stateHints}),sampling:F.selection(layer.value.properties),showFunction:show?{ast:canonical(show),purity:functionPurity(show)}:null,sourceReviewEligible:layerGeometryStatic&&patterns.length>0&&patterns.every(p=>p.parameters.every(x=>x.simple))&&!purity.reasons.length});
   }
  }
 });
 return {schemaVersion:1,sourcePath,sourceSha256,models,consumers,unsupported,helpers,rendererSemanticsHash:/(^|\/)renderer\.js$/.test(sourcePath.replace(/\\/g,'/'))?hash(canonical(ast)):null};
}
const escapeRegex=value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
// Conservative path-language matching for unsupported consumers. Unknown
// expressions may produce empty strings, slashes or different repeated values.
// Dynamic programming avoids regex backtracking and never evaluates game code.
function mayMatchPattern(pattern,assetPath){
 const q=pattern?.quasis,p=pattern?.parameters;
 if(typeof assetPath!=='string'||!Array.isArray(q)||!Array.isArray(p)||q.length!==p.length+1||q.some(s=>typeof s!=='string'))return true;
 if(!assetPath.startsWith(q[0])||!assetPath.endsWith(q.at(-1)))return false;
 if(assetPath.length>4096||p.length>128)return true;
 let budget=50000,positions=new Set([q[0].length]);
 for(let i=0;i<p.length;i++){
  const parameter=p[i],literal=q[i+1],next=new Set(),domain=parameter.exhaustiveDomain===true&&Array.isArray(parameter.domain)&&parameter.domain.length>0&&parameter.domain.length<=64&&parameter.domain.every(s=>typeof s==='string')?parameter.domain:null;
  for(const start of positions){
   if(--budget<0)return true;
   if(domain){for(const value of domain)if(assetPath.startsWith(value+literal,start))next.add(start+value.length+literal.length);}
   else if(!literal){for(let end=start;end<=assetPath.length;end++){if(--budget<0)return true;next.add(end);}}
   else for(let end=assetPath.indexOf(literal,start);end!==-1;end=assetPath.indexOf(literal,end+1)){if(--budget<0)return true;next.add(end+literal.length);}
  }
  positions=next;if(!positions.size)return false;
 }
 return positions.has(assetPath.length);
}
function matchPattern(pattern,path){
 const positions=new Map(),keys=[];let expression='^'+escapeRegex(pattern.quasis[0]);
 for(let i=0;i<pattern.parameters.length;i++){
  const parameter=pattern.parameters[i];if(!parameter.simple)return null;
  if(positions.has(parameter.key))expression+='(?:\\'+positions.get(parameter.key)+')';
  else {keys.push(parameter.key);positions.set(parameter.key,keys.length);expression+='([^/]+?)';}
  expression+=escapeRegex(pattern.quasis[i+1]);
 }
 const result=new RegExp(expression+'$').exec(path);if(!result)return null;
 const values=Object.fromEntries(keys.map((k,i)=>[k,result[i+1]]));
 return pattern.parameters.some(p=>p.domain&&!p.domain.includes(values[p.key]))?null:values;
}
function renderPattern(pattern,values){
 let path=pattern.quasis[0];for(let i=0;i<pattern.parameters.length;i++){const value=values[pattern.parameters[i].key];if(typeof value!=='string'||!value||value.includes('/')||value.includes('\\'))throw Error('invalid-pattern-binding');path+=value+pattern.quasis[i+1];}return path;
}
function matchConsumers(a,b){
 const reasons=[];
 if(a.id!==b.id)reasons.push('consumer-role-changed');
 if(a.layerLogicHash!==b.layerLogicHash||a.functionLogicHash!==b.functionLogicHash)reasons.push('consumer-logic-changed');
 if(JSON.stringify(a.geometry)!==JSON.stringify(b.geometry))reasons.push('model-geometry-changed');
 if(!a.sourceReviewEligible||!b.sourceReviewEligible)reasons.push('unsupported-consumer');
 if(a.patterns.length!==b.patterns.length)reasons.push('path-branches-changed');
 return {compatible:!reasons.length,reasons};
}
function optionBindings(pattern,binding){return Object.fromEntries(pattern.parameters.filter(p=>p.bindingTarget).map(p=>[p.bindingTarget,binding[p.key]]));}
/* Three-valued, syntax-only visibility proof. No eval/Function or model code. */
function visibility(row,binding,helpers=new Map()){
 const show=row.showFunction;if(!show||show.purity.reasons.length)return null;
 const UNKNOWN=Symbol(),FALSY=Symbol(),TRUTHY=Symbol();
 let fuel=4096;
 const truth=x=>x===UNKNOWN?null:x===FALSY?false:x===TRUTHY?true:!!x;
 const abstract=x=>typeof x==='symbol';
 function expression(n,env,depth){
  if(!n||depth>32||--fuel<0)return UNKNOWN;
  const get=x=>expression(x,env,depth+1);
  if(n.type==='Literal')return n.value===null||['string','number','boolean'].includes(typeof n.value)?n.value:UNKNOWN;
  if(n.type==='Identifier')return env.has(n.name)?env.get(n.name):n.name==='undefined'?undefined:UNKNOWN;
  if(n.type==='MemberExpression')return env.has(member(n))?env.get(member(n)):UNKNOWN;
  if(n.type==='UnaryExpression'){
   const a=get(n.argument);if(n.operator==='!')return truth(a)===null?UNKNOWN:!truth(a);
   if(abstract(a))return UNKNOWN;
   if(n.operator==='typeof')return typeof a;if(n.operator==='+')return +a;if(n.operator==='-')return -a;if(n.operator==='void')return undefined;return UNKNOWN;
  }
  if(n.type==='LogicalExpression'){
   const a=get(n.left),t=truth(a);
   if(n.operator==='&&'){if(t===false)return a;const b=get(n.right);return t===true?b:truth(b)===false?FALSY:UNKNOWN;}
   if(n.operator==='||'){if(t===true)return a;const b=get(n.right);return t===false?b:truth(b)===true?TRUTHY:UNKNOWN;}
   return UNKNOWN;
  }
  if(n.type==='ConditionalExpression'){
   const t=truth(get(n.test));if(t!==null)return get(t?n.consequent:n.alternate);
   const a=get(n.consequent),b=get(n.alternate);return Object.is(a,b)?a:UNKNOWN;
  }
  if(n.type==='BinaryExpression'){
   const a=get(n.left),b=get(n.right);if(abstract(a)||abstract(b))return UNKNOWN;
   switch(n.operator){case '===':return a===b;case '!==':return a!==b;case '==':return a==b;case '!=':return a!=b;case '<':return a<b;case '<=':return a<=b;case '>':return a>b;case '>=':return a>=b;case '+':return a+b;case '-':return a-b;case '*':return a*b;case '/':return a/b;case '%':return a%b;default:return UNKNOWN;}
  }
  if(n.type==='CallExpression'&&n.callee.type==='Identifier'){
   const helper=helpers.get(n.callee.name);if(!helper?.functionAST||helper.purity.reasons.length||helper.purity.calls.length)return UNKNOWN;
   const params=helper.functionAST.params,local=new Map();
   for(let i=0;i<params.length;i++){
    const p=params[i],id=p.type==='AssignmentPattern'?p.left:p;if(id.type!=='Identifier')return UNKNOWN;
    let value=i<n.arguments.length?get(n.arguments[i]):undefined;
    if(value===undefined&&p.type==='AssignmentPattern')value=expression(p.right,local,depth+1);
    local.set(id.name,value);
   }
   return run(helper.functionAST,local,depth+1);
  }
  return UNKNOWN;
 }
 function run(fn,env,depth){
  if(fn.body.type!=='BlockStatement')return expression(fn.body,env,depth+1);
  function sequence(statements,env,depth){
   if(depth>32||--fuel<0)return UNKNOWN;
   for(let i=0;i<statements.length;i++){
    const s=statements[i];
    if(s.type==='VariableDeclaration'){for(const d of s.declarations){if(d.id.type!=='Identifier')return UNKNOWN;env.set(d.id.name,expression(d.init,env,depth+1));}}
    else if(s.type==='ReturnStatement')return expression(s.argument,env,depth+1);
    else if(s.type==='IfStatement'){
     const t=truth(expression(s.test,env,depth+1)),rest=statements.slice(i+1);
     const branch=b=>sequence([...(b?.type==='BlockStatement'?b.body:b?[b]:[]),...rest],new Map(env),depth+1);
     if(t!==null)return branch(t?s.consequent:s.alternate);
     const a=branch(s.consequent),b=branch(s.alternate);if(Object.is(a,b))return a;
     return truth(a)===false&&truth(b)===false?FALSY:truth(a)===true&&truth(b)===true?TRUTHY:UNKNOWN;
    }else if(s.type!=='EmptyStatement')return UNKNOWN;
   }
   return undefined;
  }
  return sequence(fn.body.body,env,depth);
 }
 let variants=[new Map()];
 for(const [key,value]of Object.entries(binding)){
  const values=[value];if(typeof value==='string'&&/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value))values.push(Number(value));
  if(value==='true'||value==='false')values.push(value==='true');
  const next=[];for(const env of variants)for(const v of values){const clone=new Map(env);clone.set(key,v);next.push(clone);}if(next.length>64)return null;variants=next;
 }
 const results=variants.map(env=>truth(run(show.ast,env,0)));
 return results.every(x=>x===false)?false:results.every(x=>x===true)?true:null;
}
function pathReachability(row,pattern,binding,helpers){
 if(row.purity.reasons.length)return null;
 for(const guard of pattern.guards||[]){
  const body=guard.truthy?guard.test:{type:'UnaryExpression',operator:'!',prefix:true,argument:guard.test};
  const proof=visibility({showFunction:{ast:{body},purity:row.purity}},binding,helpers);
  if(proof===false)return false;
 }
 return null;
}
module.exports={hash,canonical,analyze,mayMatchPattern,matchPattern,renderPattern,matchConsumers,optionBindings,visibility,pathReachability};
