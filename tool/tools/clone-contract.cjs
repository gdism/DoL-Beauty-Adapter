/* Reviewed function identity plus a conditional plain-data theorem. No game body here. */
'use strict';
const fs=require('fs'),a=require('../vendor/acorn/acorn.js'),S=require('./source-contracts.cjs'),D=require('./plain-data.cjs');
const AST='e951890213ac33964fdf90349f9cced1f9b197a9a432543f270aeb00bd21cbc0';
function bind(source){
 const ast=a.parse(source,{ecmaVersion:2025}),fn=ast.body[0];if(ast.body.length!==1||fn?.type!=='FunctionDeclaration'||S.hash(S.canonical(fn))!==AST)throw Error('plain-clone-source-unreviewed');
 return {template:'recursive-plain-data-clone-v1',functionAstSha256:AST,sourceSha256:S.hash(source),implementationSha256:S.hash(fs.readFileSync(__filename)),guardSha256:S.hash(fs.readFileSync(require.resolve('./plain-data.cjs'))),prerequisites:D.prerequisites,conclusion:'conditional value/prototype-kind preservation and detached own data graph; source data is read only under the stated prerequisites',limits:D.limits,sourceClosureProven:false,liveInputDomainProven:false,defaultAdmissionChanged:false};
}
// These constructors create local synthetic data only. No private source or assets.
function cases(){
 const nullRecord=Object.assign(Object.create(null),{shade:'red',nested:[false,null]}),shared={tone:.25};
 const values=[null,true,false,0,-0,-3,1.25,'','测试',[],[1,{shade:null,nested:[2]}],{}, {filters:{brightness:.25,contrast:1,flags:[]}},nullRecord,{left:shared,right:shared},Object.freeze({frozen:Object.freeze([1,2])}),{mixed:[{brightness:0},{contrast:2}],empty:''}];
 return values.map((value,i)=>({id:String(i),value}));
}
module.exports={bind,cases,AST};
