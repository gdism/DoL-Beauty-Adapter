/* Recognize one finite-table producer and its summed original state helper. Never evaluate input source. */
'use strict';
const acorn=require('../vendor/acorn/acorn.js'),L=require('./label-templates.cjs'),S=require('./source-contracts.cjs');
const root=n=>n?.type==='Identifier'?n.name:n?.type==='MemberExpression'&&!n.computed&&!n.optional&&n.property.type==='Identifier'?root(n.object)+'.'+n.property.name:null;
function walk(n,fn){if(!n||typeof n!=='object')return;fn(n);for(const v of Object.values(n))if(Array.isArray(v))v.forEach(x=>walk(x,fn));else if(v&&typeof v==='object')walk(v,fn);}
function project(text,source={}){
 const producers=L.recognize(text,source).producers.filter(p=>p.proof.targetRoot==='T.modeloptions'&&p.proof.prefix==='cum_');
 if(producers.length!==1)throw Error('liquid-table-not-unique');const p=producers[0],ast=acorn.parse(text,{ecmaVersion:2025}),matches=[];
 walk(ast,n=>{if(n.type==='ArrowFunctionExpression'&&L.digest(n)===p.proof.shapeSha256)matches.push(n);});
 if(matches.length!==1)throw Error('liquid-table-shape-not-unique');
 const fn=matches[0],param=fn.params[0].name,index=fn.body.body[0].declarations[0].init,args=index?.arguments,read=args?.[0];
 if(index?.type!=='CallExpression'||index.optional||root(index.callee)!=='Math.clamp'||args.length!==3||read?.type!=='CallExpression'||read.optional||root(read.callee)!=='setup.bodyliquid.combined'||read.arguments.length!==1||read.arguments[0].type!=='Identifier'||read.arguments[0].name!==param||args[1].type!=='Literal'||args[2].type!=='Literal')throw Error('liquid-index-shape-unreviewed');
 const min=args[1].value,max=args[2].value;if(min!==0||!Number.isSafeInteger(max)||max<1||max>63||p.keys.some(k=>p.table[k].length!==max+1))throw Error('liquid-table-domain-unreviewed');
 return {...p,kind:'clamped-summed-liquid-table',min,max,moduleSha256:S.hash(text),scope:'recognized source class only; live helper, selector, macro and renderer still require verification'};
}
function helper(method){
 const text='({'+method+'})',ast=acorn.parse(text,{ecmaVersion:2025}),object=ast.body[0]?.expression,prop=object?.properties?.[0],fn=prop?.value;
 if(ast.body.length!==1||object?.type!=='ObjectExpression'||object.properties.length!==1||prop.type!=='Property'||prop.kind!=='init'||!prop.method||prop.computed||prop.key.name!=='combined'||fn?.type!=='FunctionExpression'||fn.async||fn.generator||fn.params.length!==1||fn.params[0].type!=='Identifier'||fn.body.body.length!==1||fn.body.body[0].type!=='ReturnStatement')throw Error('liquid-helper-shape-unreviewed');
 const param=fn.params[0].name,terms=[];function sum(n){if(n?.type==='BinaryExpression'&&n.operator==='+'){sum(n.left);sum(n.right);}else terms.push(n);}sum(fn.body.body[0].argument);
 const fields=[],roots=[];
 for(const n of terms){const state=n?.object;if(n?.type!=='MemberExpression'||n.computed||n.optional||n.property.type!=='Identifier'||state?.type!=='MemberExpression'||!state.computed||state.optional||state.property.type!=='Identifier'||state.property.name!==param)throw Error('liquid-helper-read-unreviewed');fields.push(n.property.name);roots.push(root(state.object));}
 if(fields.length!==3||new Set(fields).size!==3||!['goo','semen','nectar'].every(k=>fields.includes(k))||new Set(roots).size!==1||!['$player.bodyliquid','State.variables.player.bodyliquid'].includes(roots[0]))throw Error('liquid-helper-domain-unreviewed');
 const semantic={kind:'sum-original-player-liquid-fields',fields};return {...semantic,semanticSha256:S.hash(semantic),functionSha256:S.hash(method.replace(/\r\n?/g,'\n').trim()),stateRoot:roots[0]};
}
function passageHelper(text){const hits=[...text.matchAll(/\bcombined\s*\(\s*[A-Za-z_$][\w$]*\s*\)\s*\{\s*return\s+[^{};]+;?\s*\}/g)];if(hits.length!==1)throw Error('liquid-passage-helper-not-unique');return {...helper(hits[0][0]),passageSha256:S.hash(text),originalMethod:hits[0][0]};}
function selector(method){const value=/^\s*function\b/.test(method)?'value:'+method:method;return L.selectProfile('Object.defineProperty(Array.prototype,"select",{configurable:true,writable:true,'+value+'});');}
function label(p,key,amount){if(p.kind!=='clamped-summed-liquid-table'||!Object.hasOwn(p.table,key)||!Number.isFinite(amount)||!Number.isInteger(amount))throw Error('liquid-label-input-unreviewed');return p.table[key][Math.min(p.max,Math.max(p.min,amount))];}
function witnesses(p,key){return Array.from({length:p.max-p.min+3},(_,i)=>i+p.min-1).map(amount=>({amount,label:label(p,key,amount)}));}
module.exports={project,helper,passageHelper,selector,label,witnesses};
