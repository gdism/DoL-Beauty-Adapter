/* Local factory projections under explicit binding premises; never runtime closure. */
'use strict';
const acorn=require('../vendor/acorn/acorn.js'),crypto=require('crypto');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const isfn=n=>['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(n?.type);
const key=p=>!p.computed&&p.key?.type==='Identifier'?p.key.name:p.key?.type==='Literal'&&typeof p.key.value==='string'?p.key.value:null;
function analyze(source,{sourcePath='synthetic.js',sourceSha256=hash(source),names=['genlayer_tanning']}={}){
 const ast=acorn.parse(source,{ecmaVersion:2025,sourceType:'script'}),factories=[];
 const walk=(n,cb,anc=[])=>{if(!n||typeof n!=='object')return;cb(n,anc);for(const[k,v]of Object.entries(n))if(!['start','end','raw','loc'].includes(k)){if(Array.isArray(v))v.forEach(x=>walk(x,cb,[...anc,n]));else if(v&&typeof v==='object')walk(v,cb,[...anc,n]);}};
 function literal(n){
  if(n?.type==='Literal'&&(n.value===null||['string','boolean','number'].includes(typeof n.value))&&!n.regex)return {known:true,value:n.value};
  if(n?.type==='ArrayExpression'&&n.elements.length<=32){const a=n.elements.map(literal);if(a.every(x=>x.known))return {known:true,value:a.map(x=>x.value)};}
  return {known:false};
 }
 for(const name of names){
  const defs=ast.body.filter(n=>n.type==='FunctionDeclaration'&&n.id.name===name);if(!defs.length)continue;
  const f=defs[0],reasons=[],parameters=f.params.map(p=>p.type==='Identifier'?{name:p.name}:p.type==='AssignmentPattern'&&p.left.type==='Identifier'&&literal(p.right).known?{name:p.left.name,defaultValue:literal(p.right).value}:null);
  if(defs.length!==1)reasons.push('ambiguous-top-level-factory');
  if(f.async||f.generator||parameters.some(p=>!p)||new Set(parameters.map(p=>p?.name)).size!==parameters.length)reasons.push('unsupported-factory-parameters');
  walk(f.body,n=>{
   if(n.type==='WithStatement'||n.type==='Identifier'&&['eval','arguments'].includes(n.name))reasons.push('dynamic-scope-or-arguments');
   if(n.type==='AssignmentExpression'||n.type==='UpdateExpression')walk(n.type==='AssignmentExpression'?n.left:n.argument,x=>{if(x.type==='Identifier'&&parameters.some(p=>p?.name===x.name))reasons.push('possible-parameter-reassignment');});
  });
  const body=f.body.body,ret=body.length===1&&body[0].type==='ReturnStatement'?body[0].argument:null,projections=[];
  if(ret?.type!=='ObjectExpression')reasons.push('not-single-fresh-object-return');
  else{
   const seen=new Set();
   for(const p of ret.properties){
    const k=p.type==='Property'?key(p):null;if(k===null||p.kind!=='init'||k==='__proto__'||seen.has(k)){reasons.push('spread-dynamic-accessor-or-duplicate-property');continue;}seen.add(k);
    const direct=p.value?.type==='Identifier'?parameters.findIndex(x=>x?.name===p.value.name):-1;
    if(direct>=0){projections.push({property:k,kind:'parameter',parameterIndex:direct});continue;}
    if(isfn(p.value)){
     const m=p.value,b=m.body.type==='BlockStatement'?m.body.body:null,arg=b?.length===1&&b[0].type==='ReturnStatement'?b[0].argument:null;
     const i=arg?.type==='Identifier'?parameters.findIndex(x=>x?.name===arg.name):-1;
     if(i>=0&&!m.async&&!m.generator&&m.params.length===0&&m.id?.name!==parameters[i].name)projections.push({property:k,kind:'method-parameter-reference',parameterIndex:i,copiesValue:false,methodSha256:hash(source.slice(p.method?p.start:m.start,m.end).replace(/\r\n/g,'\n').trim())});
     // Other method bodies may be effectful; do not interpret or prove them.
     continue;
    }
    const l=literal(p.value);if(l.known)projections.push({property:k,kind:'literal',value:l.value});else reasons.push('effectful-or-unknown-construction-value');
   }
  }
  const calls=[],bindingReasons=[];
  // This deliberately over-rejects declarations in unrelated scopes. No scope
  // guess may upgrade a syntactic candidate to an unshadowed local call.
  walk(ast,(n,anc)=>{
   if(n.type==='WithStatement'||n.type==='Identifier'&&n.name==='eval')bindingReasons.push('dynamic-scope-in-source');
   if(n.type!=='Identifier'||n.name!==name)return;const parent=anc.at(-1);
   if(parent===f&&f.id===n)return;
   if(parent?.type==='Property'&&parent.key===n&&!parent.computed&&!parent.shorthand)return;
   if(parent?.type==='MemberExpression'&&parent.property===n&&!parent.computed)return;
   if(parent?.type==='CallExpression'&&parent.callee===n&&!parent.optional){calls.push(parent);return;}
   bindingReasons.push('factory-identifier-write-shadow-or-escape');
  });
  if(defs.length!==1)bindingReasons.push('ambiguous-top-level-factory');
  const conditions=['original module and factory unchanged','no external rebinding or global lexical shadowing','ordinary unchanged object and array prototypes'];
  factories.push({name,sourcePath,sourceSha256,functionSha256:hash(source.slice(f.start,f.end).replace(/\r\n/g,'\n').trim()),parameters,projections:reasons.length?[]:projections,projectionConditional:!reasons.length,unresolved:[...new Set(reasons)],calls:calls.map(c=>({offset:c.start,callSha256:hash(source.slice(c.start,c.end)),sourceLocalBindingChecked:!bindingReasons.length,bindingReasons:[...new Set(bindingReasons)],arguments:c.arguments.map(a=>{const l=literal(a);return l.known?{kind:'literal',value:l.value}:{kind:'expression',source:source.slice(a.start,a.end)};}),projections:reasons.length?[]:projections.map(p=>{
    if(p.kind==='literal')return {...p};if(c.arguments.some(a=>a.type==='SpreadElement'))return {...p,argument:{kind:'unresolved-spread-positions'}};const param=parameters[p.parameterIndex],a=c.arguments[p.parameterIndex];
    const supplied=a?literal(a):{known:true,value:undefined};return {...p,argument:supplied.known?(supplied.value===undefined&&Object.hasOwn(param,'defaultValue')?{kind:'default-literal',value:param.defaultValue}:supplied.value===undefined?{kind:'missing-undefined'}:{kind:'literal',value:supplied.value}):{kind:'expression',source:source.slice(a.start,a.end),defaultIfUndefined:Object.hasOwn(param,'defaultValue')?{value:param.defaultValue}:null}};
   }),bindingProven:false,runtimeDomainProven:false})),conditions,valuesProven:false,effectsProven:false,bindingProven:false,runtimeDomainProven:false});
 }
 return {sourcePath,sourceSha256,factories,runtimeDomainProven:false};
}
module.exports={analyze};
