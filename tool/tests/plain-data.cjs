'use strict';
const assert=require('assert/strict'),vm=require('vm'),fs=require('fs'),D=require('../tools/plain-data.cjs'),C=require('../tools/clone-contract.cjs');let groups=0;
// Independent test implementation; never used to validate the original host helper.
function copy(value){if(value===null||typeof value!=='object')return value;const out=Array.isArray(value)?[]:Object.create(Object.getPrototypeOf(value));for(const [key,d]of Object.entries(Object.getOwnPropertyDescriptors(value)))if(key!=='length')Object.defineProperty(out,key,{value:copy(d.value),enumerable:true,writable:true,configurable:true});return out;}
for(const {value}of C.cases())assert.equal(D.checkClone(value,copy(value)).detachedOwnGraph,true);groups++;
for(const x of [undefined,NaN,Infinity,1n,Symbol(),()=>1,new Date(),new Map(),new Set(),new Number(1),/x/,Object.create({})])assert.throws(()=>D.inspect(x),/plain-data/);groups++;
for(const key of ['__proto__','prototype','constructor','clone','cloneNode','nodeType','toString']){const x=Object.create(null);Object.defineProperty(x,key,{value:1,enumerable:true});assert.throws(()=>D.inspect(x),/plain-data/);}groups++;
let invoked=0;const getter={};Object.defineProperty(getter,'shade',{get(){invoked++;throw Error('executed');},enumerable:true});assert.throws(()=>D.inspect(getter),/own-enumerable/);assert.equal(invoked,0);groups++;
const hidden={};Object.defineProperty(hidden,'x',{value:1});const symbol={[Symbol('x')]:1};for(const x of [hidden,symbol])assert.throws(()=>D.inspect(x),/plain-data/);groups++;
const cycle={};cycle.self=cycle;assert.throws(()=>D.inspect(cycle),/cycle/);const sparse=new Array(2),extra=[];extra.x=1;for(const x of [sparse,extra])assert.throws(()=>D.inspect(x),/dense-array/);groups++;
let deep={};for(let i=0;i<34;i++)deep={x:deep};assert.throws(()=>D.inspect(deep),/budget/);let dag={x:1};for(let i=0;i<14;i++)dag={a:dag,b:dag};assert.throws(()=>D.inspect(dag),/budget/);assert.throws(()=>D.inspect('a'.repeat(65537)),/value/);groups++;
assert.throws(()=>D.inspect(Array.from({length:17},()=> 'a'.repeat(65536))),/budget/);assert.equal(D.inspect(Array.from({length:16},()=> 'a'.repeat(65536))).visits,17);groups++;
const source={a:{x:1},b:{x:1}};assert.throws(()=>D.checkClone(source,source),/alias/);assert.throws(()=>D.checkClone(source,{a:source.b,b:{x:1}}),/alias/);assert.throws(()=>D.checkClone(-0,0),/shape/);assert.throws(()=>D.checkClone(Object.create(null),{}),/shape/);groups++;
try{Object.defineProperty(Object.prototype,'clone',{get(){invoked++;throw Error('executed');},configurable:true});assert.throws(()=>D.inspect({}),/custom-branch/);}finally{delete Object.prototype.clone;}assert.equal(invoked,0);groups++;
try{Object.defineProperty(Array.prototype,'nodeType',{value:1,configurable:true});assert.throws(()=>D.inspect([]),/custom-branch/);}finally{delete Array.prototype.nodeType;}groups++;
const context={};vm.runInNewContext(fs.readFileSync(require.resolve('../tools/plain-data.cjs'),'utf8'),context);assert(context.DBMPlainData);assert.equal(vm.runInNewContext('DBMPlainData.checkClone({x:[1]},{x:[1]}).equalData',context),true);groups++;
assert.throws(()=>C.bind('function clone(value){return value;}'),/source-unreviewed/);assert.throws(()=>C.bind('function clone(value){return value;}\n0;'),/source-unreviewed/);assert.equal(D.prerequisites.length,4);groups++;
console.log('PASS plain data',groups,'groups; known producer and intrinsic prerequisites remain explicit');
