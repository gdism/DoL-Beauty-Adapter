'use strict';
const fs=require('fs'),path=require('path'),assert=require('assert/strict'),C=require('../tools/capture-host-identities.cjs');let groups=0;
(async()=>{
 const root=path.resolve(__dirname,'../reports/test-runs');fs.mkdirSync(root,{recursive:true});const dir=fs.mkdtempSync(path.join(root,'identity-capture-')),index=path.join(dir,'index.json');fs.writeFileSync(index,JSON.stringify({versions:[{id:'one'},{id:'two'}]}));
 const spec=Object.fromEntries(['sourceIndex','scanConfig','catalogFile','assetChain','build','playwright'].map(k=>[k,k==='sourceIndex'?index:'missing']));
 await assert.rejects(C.capture({...spec,report:{status:'passed'}},path.join(dir,'stored')),/unknown-input/);assert.equal(fs.existsSync(path.join(dir,'stored')),false);groups++;
 await assert.rejects(C.capture({...spec,targets:['one']},path.join(dir,'partial')),/whole-source-index/);assert.equal(fs.existsSync(path.join(dir,'partial')),false);groups++;
 await assert.rejects(C.capture(spec,dir),/output-exists/);groups++;
 await assert.rejects(C.capture({...spec,captureHostIdentity:'yes'},path.join(dir,'flag')),/capture-flag-required/);assert.equal(fs.existsSync(path.join(dir,'flag')),false);groups++;
 console.log('PASS identity capture',groups,'groups; stored and partial observations cannot produce a registry');
})().catch(e=>{console.error(e);process.exitCode=1;});
