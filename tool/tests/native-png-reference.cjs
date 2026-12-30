'use strict';
const assert=require('assert/strict'),E=require('../src/engine.js'),PNG=require('../vendor/pngjs/browser.js').PNG,T=require('../tools/native-png-reference.cjs');const codec=E.pngCodec(PNG);let groups=0;
const pixels=new Uint8Array(8*4*4);for(let i=0;i<pixels.length;i++)pixels[i]=(i*37)%256;const image=Buffer.from(codec.encode({width:8,height:4,data:pixels})),tail=Buffer.from('opaque original-container metadata\0\xff','latin1'),full=Buffer.concat([image,tail]),before=Buffer.from(full),r=T.primary(full);
assert.deepEqual(r.prefix,image);assert.deepEqual(r.trailer,tail);assert.deepEqual(full,before);assert.equal(r.dimensions.width,8);assert.equal(r.primary.bytes,image.length);assert.equal(r.opaqueTrailer.preserved,true);groups++;
for(const bytes of [image,Buffer.from('not PNG'),Buffer.concat([image.subarray(0,image.length-3),tail]),new Uint8Array(32*1024*1024+1)])assert.throws(()=>T.primary(bytes),/source-png-reference|png|crc/i);groups++;
const crc=Buffer.from(full);crc[crc.length-tail.length-1]^=1;assert.throws(()=>T.primary(crc),/CRC|crc|png|Crc/);groups++;
for(const value of [null,{},r,{kind:'fresh-native-original-png-reference',status:'passed-native-source-png-reference',renderedPixelsEqual:true}])assert.equal(T.isFresh(value),false);const cycle={};cycle.self=cycle;assert.equal(T.isFresh(cycle),false);groups++;
assert.equal(T.implementation()['tools/native-png-reference.cjs'].length,64);assert.equal(T.isFresh(JSON.parse(JSON.stringify({passed:true}))),false);groups++;
console.log('PASS native PNG reference',groups,'groups; prefix inspection and stored reports are not browser proof');
