/* Recognize one optional static mask addition. Never evaluate model source. */
'use strict';
const fs=require('fs'),acorn=require('../vendor/acorn/acorn.js'),S=require('./source-contracts.cjs'),E=require('../src/engine.js');
const TEMPLATE=Object.freeze({id:'optional-static-mask-extension',version:1,scope:'preserve source artwork; target native conditional masking remains target behavior'});
const fail=m=>{throw Error(m);},digest=n=>S.hash(S.canonical(n));
const key=n=>n?.type==='Identifier'?n.name:n?.type==='Literal'&&typeof n.value==='string'?n.value:null;
function member(n){if(n?.type==='Identifier')return n.name;if(n?.type==='MemberExpression'&&!n.computed&&!n.optional){const r=member(n.object);return r&&n.property.type==='Identifier'?r+'.'+n.property.name:null;}return null;}
function properties(node){if(node?.type!=='ObjectExpression')return null;const entries=new Map();for(const p of node.properties){const k=key(p.key);if(p.type!=='Property'||!k||p.computed||p.kind!=='init'||p.shorthand||entries.has(k)||['__proto__','constructor','prototype'].includes(k))return null;entries.set(k,p);}return entries;}
function walk(n,visit){if(!n||typeof n!=='object')return;visit(n);for(const v of Object.values(n)){if(Array.isArray(v))v.forEach(x=>walk(x,visit));else if(v&&typeof v==='object')walk(v,visit);}}
function maskFunction(fn){
 if(fn?.type!=='FunctionExpression'||fn.async||fn.generator||fn.params.length!==1||fn.params[0].type!=='Identifier'||fn.body.type!=='BlockStatement'||fn.body.body.length!==1)fail('unsupported-mask-function');
 const branch=fn.body.body[0],test=branch.test;if(branch.type!=='IfStatement'||branch.alternate||test.type!=='BinaryExpression'||test.operator!=='===')fail('unsupported-mask-condition');
 const field=member(test.left),value=test.right;if(!field?.startsWith(fn.params[0].name+'.')||value.type!=='Literal'||typeof value.value!=='string'||!value.value||value.value.length>128)fail('unsupported-mask-condition');
 const stmt=branch.consequent.type==='BlockStatement'&&branch.consequent.body.length===1?branch.consequent.body[0]:branch.consequent,ret=stmt.type==='ReturnStatement'?stmt.argument:null;
 const p=ret?.type==='Literal'?ret.value:ret?.type==='TemplateLiteral'&&!ret.expressions.length?ret.quasis[0].value.cooked:null;
 if(typeof p!=='string'||!p.startsWith('img/')||!p.endsWith('.png'))fail('unsupported-mask-path');E.path(p);
 return {condition:{field,value:value.value,operator:'==='},path:p,functionAstSha256:digest(fn),falseBranch:'undefined'};
}
function analyze(text,{sourcePath=null}={}){
 const ast=acorn.parse(text,{ecmaVersion:2025,sourceType:'script'}),layers=[];
 walk(ast,n=>{if(n.type!=='AssignmentExpression'||n.operator!=='=')return;const name=member(n.left);if(!name?.startsWith('Renderer.CanvasModels.')||name.split('.').length!==3)return;const model=properties(n.right),all=properties(model?.get('layers')?.value);if(!model||!all)return;
  for(const [layer,p]of all){const props=properties(p.value);if(!props)continue;const masks=[...props.keys()].filter(k=>/^mask/i.test(k));let mask=null,reason=null;
   try{if(masks.length){if(masks.length!==1||masks[0]!=='masksrcfn')fail('unsupported-mask-properties');const property=props.get('masksrcfn');mask={...maskFunction(property.value),functionSourceSha256:S.hash(text.slice(property.method?property.start:property.value.start,property.method?property.end:property.value.end).replace(/\r\n/g,'\n').trim())};}}catch(e){reason=e.message;}
   const rest={...p.value,properties:p.value.properties.filter(x=>key(x.key)!=='masksrcfn')};layers.push({id:name.slice('Renderer.CanvasModels.'.length)+'.'+layer,sourcePath,sourceSha256:S.hash(text),layerAstSha256:digest(p.value),withoutMaskSha256:digest(rest),hasMask:masks.length>0,mask,reason});
  }
 });return layers;
}
function compare(before,after){
 if(!before||!after||before.id!==after.id)fail('mask-layer-pair-unresolved');
 if(before.hasMask||!after.hasMask||!after.mask||before.reason||after.reason)fail('not-a-reviewed-mask-addition');
 if(before.withoutMaskSha256!==after.withoutMaskSha256)fail('other-layer-properties-changed');
 return {...TEMPLATE,implementationSha256:implementationHash(),before,after,artworkPixelsChanged:false,targetMaskDependency:{...after.mask,owner:'target-game-or-active-overlay',liveBytesVerified:false},pixelSemanticsEquivalent:false};
}
function validate(proof){
 const result=compare(proof.before,proof.after);if(S.hash(result)!==S.hash(proof))fail('mask-template-proof-mismatch');return true;
}
function validateConsumerAudit(proof,audit){
 const definition=proof.after.mask,properties=definition.condition.field.split('.').slice(1);
 if(!audit||audit.id!==proof.after.id+'.masksrcfn'||audit.definitionSha256!==definition.functionSourceSha256||typeof audit.sourceReviewEligible!=='boolean'||!Array.isArray(audit.purity?.calls)||audit.purity.calls.length||!Array.isArray(audit.purity.reasons)||audit.purity.reasons.some(r=>!r.startsWith('global-context:')||!properties.includes(r.slice('global-context:'.length))))fail('mask-consumer-purity-unresolved');
 return true;
}
function bindConsumer(proof,row){
 validate(proof);const definition=proof.after.mask;
 if(!row||!row.geometryStatic||row.patterns.length!==1||row.patterns[0].parameters.length||row.patterns[0].quasis.length!==1||row.patterns[0].quasis[0]!==definition.path||row.functionSourceHash!==definition.functionSourceSha256||row.sourceSha256!==proof.after.sourceSha256)fail('mask-consumer-proof-gap');
 const audit={id:row.id,definitionSha256:row.functionSourceHash,sourceReviewEligible:row.sourceReviewEligible,purity:row.purity,proof:'complete parameter-rooted single-branch syntax; property identifiers are not global reads'};
 validateConsumerAudit(proof,audit);return audit;
}
function implementationHash(){return S.hash(fs.readFileSync(__filename));}
module.exports={TEMPLATE,analyze,compare,validate,bindConsumer,validateConsumerAudit,implementationHash};
