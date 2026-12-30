/* One reviewed numeric producer class. Source is parsed and never evaluated. */
'use strict';
const acorn=require('../vendor/acorn/acorn.js'),S=require('./source-contracts.cjs');
const member=(n,a,b)=>n?.type==='MemberExpression'&&!n.computed&&!n.optional&&n.object.type==='Identifier'&&n.object.name===a&&n.property.name===b;
function project(text,{name='painToTearsLvl',state='pain',sourcePath=null}={}){
 const ast=acorn.parse(text,{ecmaVersion:2025}),found=[],exports=[];
 function walk(n,parent){if(!n||typeof n!=='object')return;if(n.type==='VariableDeclarator'&&n.id?.name===name)found.push({n,parent});if(n.type==='AssignmentExpression'&&n.operator==='='&&member(n.left,'window',name))exports.push(n);for(const v of Object.values(n))if(Array.isArray(v))v.forEach(x=>walk(x,n));else if(v&&typeof v==='object')walk(v,n);}
 walk(ast);if(found.length!==1||exports.length!==1||exports[0].right.type!=='Identifier'||exports[0].right.name!==name)throw Error('numeric-producer-not-unique');
 const {n,parent}=found[0],f=n.init,p=f?.params?.[0],floor=f?.body,divide=floor?.arguments?.[0],clamp=divide?.left,args=clamp?.arguments,read=args?.[0];
 if(parent.kind!=='const'||f?.type!=='ArrowFunctionExpression'||f.async||f.params.length!==1||p.type!=='Identifier'||floor.type!=='CallExpression'||floor.optional||!member(floor.callee,'Math','floor')||floor.arguments.length!==1||divide.type!=='BinaryExpression'||divide.operator!=='/'||clamp?.type!=='CallExpression'||clamp.optional||!member(clamp.callee,'Math','clamp')||args.length!==3||read?.type!=='LogicalExpression'||read.operator!=='||'||read.left.type!=='Identifier'||read.left.name!==p.name||!member(read.right,'V',state)||args[1].type!=='Literal'||args[2].type!=='Literal'||divide.right.type!=='Literal')throw Error('numeric-producer-unreviewed-shape');
 const min=args[1].value,max=args[2].value,divisor=divide.right.value;
 if(![min,max,divisor].every(Number.isSafeInteger)||min<0||max<min||max>1000||divisor<1||max/divisor>64)throw Error('numeric-producer-domain-unbounded');
 return {kind:'floor-clamped-number-with-state-fallback',name,state:'V.'+state,min,max,divisor,functionSha256:S.hash(text.slice(f.start,f.end).replace(/\r\n?/g,'\n').trim()),moduleSha256:S.hash(text),sourcePath,offset:f.start,scope:'recognized original numeric helper only; actual macro, host and input still require verification'};
}
function evaluate(p,value,current){if(p.kind!=='floor-clamped-number-with-state-fallback'||![value,current,p.min,p.max,p.divisor].every(Number.isFinite)||![p.min,p.max,p.divisor].every(Number.isSafeInteger)||p.min<0||p.max<p.min||p.max>1000||p.divisor<1||p.max/p.divisor>64)throw Error('numeric-producer-invalid-input');return Math.floor(Math.min(p.max,Math.max(p.min,value||current))/p.divisor);}
function witnesses(p){const values=new Set([p.min,p.max,p.min-1,p.max+1,0]);for(let n=p.min;n<=p.max;n++)if(n%p.divisor===0)for(const d of [-1,0,1])values.add(n+d);return [...values].sort((a,b)=>a-b).map(value=>({value,expected:evaluate(p,value,value)}));}
module.exports={project,evaluate,witnesses};
