'use strict';
const fs=require('fs'),path=require('path'),assert=require('assert/strict'),cp=require('child_process'),A=require('../tools/rule-audit.cjs');
const root=path.resolve(__dirname,'../reports/test-runs');fs.mkdirSync(root,{recursive:true});const out=fs.mkdtempSync(path.join(root,'consumer-audit-')),spec=path.join(out,'spec.json'),manifest=path.join(out,'manifest.json');fs.writeFileSync(spec,'{}');let groups=0;
(async()=>{
 for(const saved of [{},{kind:'fresh-native-consumer-protocol-observations',status:'completed-consumer-protocol-observations',candidateSha256:'fake',observations:[]}])assert.throws(()=>A.attachFreshConsumerProtocol({records:[]},'fake',saved,'saved'),/fresh-consumer-protocol-execution-required/);groups++;
 const input={schemaVersion:1,catalogs:[{label:'default',role:'default',path:path.resolve(__dirname,'../versions/schema-chain/body-core.json')}],nativeVerifications:[{label:'protocol',adapter:'consumer-protocol',catalogLabel:'default',manifest:spec}]};fs.writeFileSync(manifest,JSON.stringify(input));
 assert.throws(()=>A.main(manifest,path.join(out,'unexecuted')),/native-verifications-require-fixed/);assert.equal(fs.existsSync(path.join(out,'unexecuted')),false);groups++;
 const blocked=await A.mainWithNative(manifest,path.join(out,'blocked'));assert.equal(blocked.summary.evidenceFailures,1);assert(blocked.errors[0].error.includes('consumer-protocol-input-required'));assert.equal(blocked.summary.freshConsumerProtocolVersions,0);assert.equal(blocked.summary.freshNativeControls,0);assert.equal(blocked.summary.freshBaseIdentityStaticRules,0);assert(blocked.records.every(r=>r.highestScopedLevel==='candidate'));groups++;
 const child=cp.spawnSync(process.execPath,[path.resolve(__dirname,'../tools/rule-audit.cjs'),'--manifest',manifest,'--output',path.join(out,'cli')],{encoding:'utf8'});assert.equal(child.status,2);assert.equal(JSON.parse(fs.readFileSync(path.join(out,'cli/summary.json'))).freshConsumerProtocolRuns,0);groups++;
 console.log('PASS native consumer audit',groups,'groups; missing or saved observations cannot confer evidence or admission');
})().catch(e=>{console.error(e);process.exitCode=1;});
