/* Syntactic branch-delta diagnostics. Never execute source or admit conversion rules. */
'use strict';
const fs=require('fs'),acorn=require('../vendor/acorn/acorn.js'),S=require('./source-contracts.cjs');
const implementationHash=()=>S.hash(fs.readFileSync(__filename));
const digest=n=>S.hash(S.canonical(n));
function member(n){if(n?.type==='Identifier')return n.name;if(n?.type==='MemberExpression'&&!n.computed&&!n.optional&&n.property.type==='Identifier'&&!['__proto__','prototype','constructor'].includes(n.property.name)){const p=member(n.object);return p?p+'.'+n.property.name:null;}return null;}
function method(text){
 const ast=acorn.parse('({'+text+'})',{ecmaVersion:2025}),object=ast.body[0]?.expression,property=object?.properties?.[0],fn=property?.value;
 if(ast.body.length!==1||object?.type!=='ObjectExpression'||object.properties.length!==1||property?.type!=='Property'||!property.method||property.computed||property.kind!=='init'||fn?.type!=='FunctionExpression'||fn.async||fn.generator||fn.params.length!==1||fn.params[0].type!=='Identifier')throw Error('membership-method-unreviewed');
 return {fn,parameter:fn.params[0].name,name:property.key.name||property.key.value};
}
function literalSet(n){if(n?.type!=='ArrayExpression'||!n.elements.length||n.elements.length>64)throw Error('membership-set-unreviewed');const a=n.elements.map(x=>{if(x?.type!=='Literal'||typeof x.value!=='string'||!x.value||x.value.length>128)throw Error('membership-set-unreviewed');return x.value;});if(new Set(a).size!==a.length)throw Error('membership-set-duplicate');return a;}
function pureValue(n,parameter){
 if(n?.type==='Literal')return n.value===null||['string','boolean','number'].includes(typeof n.value)&&!(typeof n.value==='number'&&!Number.isFinite(n.value));
 if(n?.type==='MemberExpression')return !!member(n)?.startsWith(parameter+'.');
 if(n?.type==='TemplateLiteral')return n.expressions.every(x=>pureValue(x,parameter));
 if(n?.type==='BinaryExpression'&&n.operator==='+')return pureValue(n.left,parameter)&&pureValue(n.right,parameter);
 return false;
}
function assignment(n,parameter){const stmt=n?.type==='BlockStatement'&&n.body.length===1?n.body[0]:n,write=stmt?.type==='ExpressionStatement'?stmt.expression:null,target=member(write?.left);if(write?.type!=='AssignmentExpression'||write.operator!=='='||!target?.startsWith(parameter+'.')||!pureValue(write.right,parameter))throw Error('membership-branch-write-unreviewed');return target;}
function candidates(parsed){const rows=[];parsed.fn.body.body.forEach(n=>{
 if(n.type!=='IfStatement'||n.test?.type!=='LogicalExpression'||n.test.operator!=='&&')return;
 const call=n.test.left,gate=n.test.right;if(call?.type!=='CallExpression'||call.optional||call.arguments.length!==1||call.callee?.type!=='MemberExpression'||call.callee.computed||call.callee.optional||call.callee.property.name!=='includes'||call.callee.object.type!=='ArrayExpression'||gate?.type!=='BinaryExpression'||gate.operator!=='==='||gate.right.type!=='Literal'||typeof gate.right.value!=='string')return;
 const tested=member(call.arguments[0]),guard=member(gate.left);if(!tested?.startsWith(parsed.parameter+'.')||!guard?.startsWith(parsed.parameter+'.')||tested===guard)return;
 try{const values=literalSet(call.callee.object),output=assignment(n.consequent,parsed.parameter);if(assignment(n.alternate,parsed.parameter)!==output)return;rows.push({array:call.callee.object,values,tested,guard,guardValue:gate.right.value,output});}catch{}
 });return rows;}
function hole(n,target){if(n===target)return {type:'ReviewedFiniteMembershipSet'};if(Array.isArray(n))return n.map(x=>hole(x,target));if(!n||typeof n!=='object')return n;return Object.fromEntries(Object.entries(n).filter(([k])=>!['start','end','loc','raw'].includes(k)).map(([k,v])=>[k,hole(v,target)]));}
function compare(before,after){
 const a=method(before),b=method(after);if(a.name!==b.name||a.parameter!==b.parameter)throw Error('membership-method-binding-changed');
 const pairs=[];for(const x of candidates(a))for(const y of candidates(b)){if(x.tested!==y.tested||x.guard!==y.guard||x.guardValue!==y.guardValue||x.output!==y.output)continue;const shape=S.hash(hole(a.fn,x.array));if(shape===S.hash(hole(b.fn,y.array)))pairs.push({x,y,shape});}
 if(pairs.length!==1)throw Error('membership-single-delta-not-proven');
 const {x,y,shape}=pairs[0],removed=x.values.filter(v=>!y.values.includes(v)),added=y.values.filter(v=>!x.values.includes(v));
 const result={schemaVersion:1,kind:'guarded-finite-membership-delta',implementationSha256:implementationHash(),method:a.name,parameter:a.parameter,sourceBeforeSha256:S.hash(before),sourceAfterSha256:S.hash(after),functionBeforeSha256:digest(a.fn),functionAfterSha256:digest(b.fn),contextShapeSha256:shape,condition:{member:x.tested,gate:x.guard,equals:x.guardValue},output:x.output,beforeValues:x.values,afterValues:y.values,removed,added,scope:'branch-choice diagnostic for recorded primitive string inputs and normal data properties and unmodified Array.prototype.includes only; same remaining syntax is not whole-program dependency equivalence',ruleCreated:false,sourceClosureProven:false,runtimeVerified:false,defaultAdmissionChanged:false};result.contentSha256=S.hash(result);return result;
}
function validate(p){
 const {contentSha256,...body}=p||{};if(!contentSha256||S.hash(body)!==contentSha256||p.kind!=='guarded-finite-membership-delta'||p.schemaVersion!==1||p.implementationSha256!==implementationHash()||!Array.isArray(p.beforeValues)||!Array.isArray(p.afterValues)||!p.condition||p.ruleCreated!==false||p.sourceClosureProven!==false||p.runtimeVerified!==false||p.defaultAdmissionChanged!==false)throw Error('membership-diagnostic-binding-invalid');
 if(S.hash(p.removed)!==S.hash(p.beforeValues.filter(x=>!p.afterValues.includes(x)))||S.hash(p.added)!==S.hash(p.afterValues.filter(x=>!p.beforeValues.includes(x))))throw Error('membership-diagnostic-delta-invalid');return true;
}
function classify(proof,values){validate(proof);const a=values?.[proof.condition.member],g=values?.[proof.condition.gate];if(typeof a!=='string'||typeof g!=='string')throw Error('membership-primitive-input-unreviewed');const guard=g===proof.condition.equals,before=guard&&proof.beforeValues.includes(a),after=guard&&proof.afterValues.includes(a);return {inputs:{[proof.condition.member]:a,[proof.condition.gate]:g},beforeBranch:before?'consequent':'alternate',afterBranch:after?'consequent':'alternate',status:before===after?'same-recorded-branch':'changed-recorded-branch-requires-review',output:proof.output,scope:proof.scope,readyToApply:false};}
function witnesses(proof){validate(proof);const values=[...new Set([...proof.beforeValues,...proof.afterValues])];let outside='__outside_';while(values.includes(outside))outside+='_';let other='__other_gate_';while(other===proof.condition.equals)other+='_';return [...values,outside].flatMap(v=>[proof.condition.equals,other].map(g=>classify(proof,{[proof.condition.member]:v,[proof.condition.gate]:g})));}
module.exports={compare,classify,witnesses,validate,implementationHash};
