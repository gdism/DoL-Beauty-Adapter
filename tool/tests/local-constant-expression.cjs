'use strict';
const assert=require('assert/strict'),crypto=require('crypto'),L=require('../tools/local-constant-expression.cjs'),P=require('../tools/path-expressions.cjs'),A=require('../tools/array-member-producer.cjs');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex'),norm=s=>s.replace(/\r\n?/g,'\n').trim();
function spec(body,expression,{prefix='',suffix=''}={}){const fn='function make(options){'+body+'}',source=prefix+fn+suffix,start=source.indexOf(expression,source.indexOf('{')+1);assert(start>=0);return {source,sourcePath:'fixture.js',sourceSha256:hash(source),range:{start:prefix.length,end:prefix.length+fn.length},functionHash:hash(norm(fn)),expression:{start,end:start+expression.length,sha256:hash(norm(expression))}};}
function value(body,expr,input,expected,extra){const r=L.project(spec(body,expr,extra));assert.equal(r.projected,true);assert.equal(P.compile({source:r.generatedSource}).evaluate(input).value,expected);assert.equal(r.readyToApply,false);return r;}
function gap(body,expr,code){const r=L.project(spec(body,expr));assert.equal(r.projected,false);assert.equal(r.gaps[0].code,code);return r;}
let groups=0;
let r=value('const dir="img/body";options.list.push(`${dir}/${options.kind}.png`);','`${dir}/${options.kind}.png`',{kind:'a'},'img/body/a.png');assert.equal(r.constants[0].value.value,'img/body');groups++;
value('const a="img";const b=a+"/body";if(options.enabled){options.list.push(`${b}/x.png`);}','`${b}/x.png`',{},'img/body/x.png');groups++;
value('if(options.enabled){const dir="img";options.list.push(`${dir}/x.png`);}','`${dir}/x.png`',{},'img/x.png');groups++;
gap('if(options.enabled){const dir="img";}options.list.push(`${dir}/x.png`);','`${dir}/x.png`','constant-does-not-dominate');groups++;
gap('options.list.push(`${dir}/x.png`);const dir="img";','`${dir}/x.png`','constant-does-not-dominate');groups++;
gap('const dir="a";if(options.x){const dir="b";}options.list.push(`${dir}/x.png`);','`${dir}/x.png`','constant-binding-not-unique');groups++;
gap('let dir="a";options.list.push(`${dir}/x.png`);','`${dir}/x.png`','not-plain-block-const');
gap('const {dir}=options;options.list.push(`${dir}/x.png`);','`${dir}/x.png`','not-plain-block-const');groups++;
r=gap('const chosen=options.enabled;options.enabled=false;options.list.push(chosen?"a":"b");','chosen?"a":"b"','stateful-or-unsupported-initializer');assert.equal(r.gaps[0].pendingBinding.requiresOriginalDeclarationState,true);groups++;
gap('const chosen=options?"a":"b";options.list.push(`${chosen}`);','`${chosen}`','state-dependent-initializer');groups++;
gap('const dir=helper();options.list.push(`${dir}`);','`${dir}`','stateful-or-unsupported-initializer');
gap('const dir=["a"];options.list.push(`${dir}`);','`${dir}`','stateful-or-unsupported-initializer');groups++;
gap('const dir="a";function other(dir){}options.list.push(`${dir}`);','`${dir}`','constant-binding-not-unique');groups++;
assert.throws(()=>L.project(spec('const dir="a";function nested(){options.list.push(`${dir}`);}','`${dir}`')),/nested-use/);
assert.throws(()=>L.project(spec('const dir="a";eval("dir");options.list.push(`${dir}`);','`${dir}`')),/dynamic-scope/);groups++;
value('const a=null;const b=!a?"a":"b";options.list.push(`${b}`);','`${b}`',{},'a');
value('const dir="图片";options.list.push(`${dir}/a.png`);','`${dir}/a.png`',{},'图片/a.png',{prefix:'/* 😀 */\n'});groups++;
gap('const dir=undefined;options.list.push(`${dir}`);','`${dir}`','constant-binding-not-unique');
value('const undefined="local";const dir=undefined;options.list.push(`${dir}`);','`${dir}`',{},'local');groups++;
const valid=spec('const dir="img";options.list.push(`${dir}`);','`${dir}`');assert.throws(()=>L.project({...valid,sourceSha256:'0'.repeat(64)}),/source-binding/);assert.throws(()=>L.project({...valid,maxNodes:1}),/budget/);groups++;
const source='const model={preprocess(options){const dir="img";options.mask=[];options.mask.push(`${dir}/${options.kind}.png`);T.canvasOptions=options;}};',start=source.indexOf('preprocess'),end=source.lastIndexOf('}}')+1;
r=A.analyze({source,sourcePath:'model.js',sourceSha256:hash(source),range:{start,end},functionHash:hash(norm(source.slice(start,end))),field:'mask'});assert.equal(r.pushes[0].elements[0].localConstantProjection.projected,true);assert(r.gaps.some(g=>g.code==='whole-parameter-use-after-reset'));assert.equal(r.finalValueDomainProven,false);assert.equal(r.newApplicationAdmissions,0);groups++;
console.log('local constant expression: '+groups+' groups passed');
