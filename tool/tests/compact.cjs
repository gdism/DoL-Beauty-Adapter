'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),Zip=require('../vendor/jszip/jszip.min.js');
const R=require('../src/delivery-catalogs'),ledger=require('../versions/delivery/registry.json');
const edges=c=>c.edges.map(e=>[e.component,e.from,e.to,e.operation,e.status].join('|')).sort();
(async()=>{
 const zip=await Zip.loadAsync(fs.readFileSync('dist/DoLBeautyAdapter-0.2.4.mod.zip'));
 const text=await zip.file('config.js').async('string');
 const packed=JSON.parse(text.slice('window.DBMConfig='.length,-1)).deliveryRegistry;
 const {registry}=R.create(packed);
 for(const [i,{catalog:c}] of registry.entries.entries()){
  const original=ledger.entries[i].catalog;
  assert.deepEqual(edges(c),edges(original));
  assert.deepEqual(c.components,original.components.map(({id,contracts})=>({id,contracts})));
 }
 const official=require('../versions/delivery/changes.json');
 assert.deepEqual(registry.migrations,official.migrations);
 assert.deepEqual(registry.recipes,official.recipes);
 const {builds,rows}=registry.migrations;
 assert.equal(builds.length,8);
 const arm=registry.recipes.find(r=>r.inputs[0]==='img/body/rightarmidle.png');
 for(const [index,id] of builds.entries()){
  const path=index<3?'img/clothes/head/sailorbig/acc_gray.png':'img/clothes/rings/Topaz_20/hold_acc_gray.png';
  assert(rows.some(([p,q,a,b,mask])=>p===path&&(mask&(1<<index))&&a===512&&b===(index<3?513:512)));
  assert.equal(arm.targets.includes(id),index>=5);
 }
 packed.recipes.pop();
 await assert.rejects(R.create(packed).prepare(null,null,{}),/runtime-table-integrity/);
 console.log('PASS compact contracts, edges and tamper rejection');
})();
