'use strict';
const assert=require('assert/strict'),crypto=require('crypto'),E=require('../tools/source-expression-envelopes.cjs'),C=require('../tools/preserving-consumer-audit.cjs');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
function run(body,expression,{prefix='',async=false}={}){const fn=(async?'async ':'')+'function fixture(options){'+body+'}',source=prefix+fn,start=source.indexOf(expression,source.indexOf('{')+1);assert(start>=0);return E.analyze({source,sourcePath:'fixture.js',sourceSha256:hash(source),range:{start:prefix.length,end:source.length},functionHash:hash(fn),expression:{start,end:start+expression.length,sha256:hash(expression)}});}
const excludes=r=>!C.couldRead(r.envelopes,'canvasOptions');let n=0;
let r=run('T[`${options.which}options`]=true;','`${options.which}options`');assert(excludes(r));assert(C.couldRead(r.envelopes,'attackoptions'));n++;
// Larger property expressions select the access rather than a binding occurrence.
r=run('const key=options.side?"leftStyle":"rightStyle";T[`${key}`]=true;','`${key}`');assert(excludes(r));assert(C.couldRead(r.envelopes,'leftStyle'));assert(C.couldRead(r.envelopes,'rightStyle'));assert.equal(r.constants.length,1);n++;
r=run('const kind=`${options.type}action`;T[`${kind}`];','`${kind}`');assert(excludes(r));assert(C.couldRead(r.envelopes,'attackaction'));n++;
r=run('if(options.x){const key=options.x?"leftStyle":"rightStyle";T[`${key}`];}','`${key}`');assert(excludes(r));n++;
r=run('if(options.x){const key="leftStyle";}T[`${key}`];','`${key}`');assert(!excludes(r));n++;
r=run('T[`${key}`];const key="leftStyle";','`${key}`');assert(!excludes(r));assert(r.gaps.length);n++;
r=run('const key="leftStyle";function unrelated(key){}T[`${key}`];','`${key}`');assert(!excludes(r));n++;
r=run('let key="leftStyle";key=options.changed;T[`${key}`];','`${key}`');assert(!excludes(r));n++;
r=run('T[options.x?"other":false];','options.x?"other":false');assert(excludes(r));assert(C.couldRead(r.envelopes,'false'));n++;
r=run('T[options.x?"other":12];','options.x?"other":12');assert(excludes(r));assert(C.couldRead(r.envelopes,'12'));n++;
r=run('T[options.key.toLowerCase()];','options.key.toLowerCase()');assert(!excludes(r));n++;
r=run('const key=options.x?"leftStyle":unknown();T[`${key}`];','`${key}`');assert(!excludes(r));n++;
r=run('const key="leftStyle";eval("key");T[`${key}`];','`${key}`');assert(!excludes(r));assert(r.gaps.some(g=>g.code==='dynamic-or-nonordinary-scope'));n++;
r=run('T[undefined];','undefined');assert(!excludes(r));
r=run('T[`${options.key}x`];','`${options.key}x`',{async:true});assert(!excludes(r));n++;
r=run('const dir="字";T[`${dir}/${options.kind}`];','`${dir}/${options.kind}`',{prefix:'/* 😀 */\n'});assert(C.couldRead(r.envelopes,'字/value'));assert(excludes(r));assert.equal(r.readyToApply,false);n++;
const source='function fixture(options){T[`${options.key}x`];}',start=source.indexOf('`${');const input={source,sourcePath:'fixture.js',sourceSha256:hash(source),range:{start:0,end:source.length},functionHash:hash(source),expression:{start,end:source.indexOf('`]',start)+1}};
assert.throws(()=>E.analyze({...input,sourceSha256:'0'.repeat(64)}),/source-binding/);assert.throws(()=>E.analyze({...input,maxNodes:1}),/budget/);
assert.throws(()=>run('function child(){T[`${options.key}`];}','`${options.key}`'),/nested-use/);n++;
r=run('T[options.x?"img/mask.png":null];','options.x?"img/mask.png":null');assert.deepEqual(r.envelopes,[['','img/mask.png',''],['','null','']]);assert(r.terminalPrimitiveCoercions.some(c=>c.inputType==='null'&&c.stringValue==='null'));n++;
r=run('T[1+2+"x"];','1+2+"x"');
assert(C.couldRead(r.envelopes,'3x'));assert(!r.terminalPrimitiveCoercions.length);n++;
r=run('const value=1;T[value+2];','value+2');assert(C.couldRead(r.envelopes,'3'));assert(!r.terminalPrimitiveCoercions.length);n++;
r=run('const key=options.x?"img/a.png":null;T[`${key}`];','`${key}`');assert(C.couldRead(r.envelopes,'null')); // Template internals remain conservative.
r=run('T[options.key||null];','options.key||null');assert(C.couldRead(r.envelopes,'canvasOptions'));assert(C.couldRead(r.envelopes,'null'));n++;
r=run('T[options.x?false:12n];','options.x?false:12n');assert(C.couldRead(r.envelopes,'false'));assert(C.couldRead(r.envelopes,'12'));assert(excludes(r));n++;
r=run('T[/a/];','/a/');assert(!excludes(r));n++;
let body='const v0="x";';for(let i=1;i<18;i++)body+='const v'+i+'=options.x?v'+(i-1)+':v'+(i-1)+';';body+='T[v17];';const expanded='function fixture(options){'+body+'}',position=expanded.lastIndexOf('v17');
assert.throws(()=>E.analyze({source:expanded,sourcePath:'bounded.js',sourceSha256:hash(expanded),range:{start:0,end:expanded.length},functionHash:hash(expanded),expression:{start:position,end:position+3},maxNodes:5000}),/budget/);n++;
console.log('source expression envelopes: '+n+' groups passed');
