/* Reviewed asset protocol projection, explicitly not pixel-semantic equivalence. */
'use strict';
const acorn=require('../vendor/acorn/acorn.js'),S=require('./source-contracts.cjs');
const REVIEWED=Object.freeze({
 processConvertStep:Object.freeze({
  c84b2327a2058431d4fd4866136d84c20e86e691efedc7203de6d5dfc81017f6:'single-mask-explicit-convert',
  aadec5079ffbee8ae61e13754ffbc320a0dd1e1489e371d85e6c8bd961cee47d:'multiple-masks-unconditional-convert',
  '33ee30d18cdfa8579d3d9b1cd0c3cd65213297dc334488ac9013f90fb4b15155':'multiple-masks-explicit-convert'
 }),
 scheduleNextKeyframe:Object.freeze({
  d6001c213afe39670cb283f28fff2287f61d60e6de10e21d80f49b0260688c0f:'duration-and-freeze-guard',
  e916b4e59f0dba04c9c0ad8963b3dcad4e51441c5ce69dc2722f35fc61faa9d5:'duration-guard'
 })
});
const key=n=>n?.type==='Identifier'?n.name:n?.type==='Literal'?n.value:null;
function project(source,reviewed=REVIEWED){
 const ast=acorn.parse(source,{ecmaVersion:2025,sourceType:'script'}),found=new Map(Object.keys(REVIEWED).map(n=>[n,[]])),reasons=[];
 function visit(n,anc=[]){
  if(!n||typeof n!=='object')return;
  if(n.type==='FunctionDeclaration'&&found.has(n.id?.name))found.get(n.id.name).push({n,anc});
  for(const[k,v]of Object.entries(n))if(!['start','end','raw','loc'].includes(k)){if(Array.isArray(v))v.forEach(x=>visit(x,[...anc,n]));else if(v&&typeof v==='object')visit(v,[...anc,n]);}
 }
 visit(ast);const fragments=[];
 for(const [name,rows]of found){
  if(rows.length!==1){reasons.push('missing-or-ambiguous-reviewed-fragment:'+name);continue;}
  const {n,anc}=rows[0],hash=S.hash(S.canonical(n)),variant=reviewed[name]?.[hash];
  const functionIndex=anc.findLastIndex(x=>['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(x.type)),outer=anc[functionIndex],property=anc[functionIndex-1];
  const context=name==='processConvertStep'?anc.some(x=>x.type==='VariableDeclarator'&&x.id?.name==='RenderingStepMask')&&property?.type==='Property'&&!property.computed&&key(property.key)==='render':outer?.type==='FunctionDeclaration'&&outer.id?.name==='animateLayers';
  if(!context)reasons.push('reviewed-fragment-context-mismatch:'+name);
  if(!variant)reasons.push('unreviewed-renderer-fragment:'+name);
  fragments.push({name,functionHash:hash,variant:variant||null,contextVerified:context});
  if(context&&variant)n.body={type:'BlockStatement',body:[]};
 }
 return {eligible:!reasons.length,protocolHash:reasons.length?null:S.hash(S.canonical(ast)),fragments,reasons,pixelSemanticsEquivalent:false,runtimeDomainProven:false};
}
function analyze(source,{sourcePath='synthetic.js',sourceSha256=S.hash(source)}={}){
 return {sourcePath,sourceSha256,...project(source),scope:'reviewed mask-compositing and freeze-scheduling transitions; other complete AST unchanged; target rendering behavior may differ'};
}
module.exports={analyze,project};
