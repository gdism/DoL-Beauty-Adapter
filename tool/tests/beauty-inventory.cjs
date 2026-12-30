'use strict';
const assert=require('assert/strict'),fs=require('fs'),path=require('path');
const B=require('../tools/beauty-inventory.cjs'),E=require('../src/engine.js'),PNG=require('../vendor/pngjs/browser.js').PNG;
const reports=path.resolve(__dirname,'../reports');fs.mkdirSync(reports,{recursive:true});const root=fs.mkdtempSync(path.join(reports,'beauty-inventory-'));const codec=E.pngCodec(PNG);
let count=0;function test(name,fn){fn();count++;console.log('PASS '+name);}
const png=codec.encode({width:4,height:3,data:new Uint8Array(48).fill(127)});fs.mkdirSync(path.join(root,'deep'));fs.writeFileSync(path.join(root,'deep/art.png'),png);fs.writeFileSync(path.join(root,'.hidden'),'marker');fs.writeFileSync(path.join(root,'unknown.xcf'),'uninterpreted');fs.writeFileSync(path.join(root,'broken.png'),'bad');
test('all nested hidden and non-image files are accounted with explicit decode gaps',()=>{
 const r=B.scanBeauty(root,{label:'artist'});assert.equal(r.files.length,4);assert(r.inventoryComplete);assert.equal(r.files.find(f=>f.path==='img/deep/art.png').inspection,'decoded-png');assert.deepEqual(r.files.find(f=>f.path==='img/deep/art.png').dimensions,{width:4,height:3,format:'PNG',animated:false});assert.equal(r.files.find(f=>f.path==='img/broken.png').inspection,'png-unresolved');assert(r.files.some(f=>f.path==='img/.hidden'));
});
test('read-only inventory and repeated snapshots preserve every source byte',()=>{
 const a=B.scanBeauty(root),b=B.scanBeauty(root);assert.equal(a.inventorySha256,b.inventorySha256);assert(B.verifyInventory(a));assert.deepEqual(fs.readFileSync(path.join(root,'deep/art.png')),Buffer.from(png));
});
test('a file changed after scan invalidates the inventory',()=>{
 const r=B.scanBeauty(root);fs.writeFileSync(path.join(root,'.hidden'),'changed');assert.throws(()=>B.verifyInventory(r),/file-changed/);
});
test('a newly added file after scan invalidates directory coverage',()=>{
 const r=B.scanBeauty(root);fs.writeFileSync(path.join(root,'added.txt'),'new');assert.throws(()=>B.verifyInventory(r),/directory-changed/);
});
test('case collisions remain explicit instead of being folded into one asset',()=>{
 assert.deepEqual(B.caseCollisions(['img/A.png','img/a.png','img/other.png']),[['img/A.png','img/a.png']]);
});
console.log('PASS '+count+' read-only beauty inventory groups');
