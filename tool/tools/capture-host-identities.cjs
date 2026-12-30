/* Produce a script-identity registry from fresh fixed original-host observations. */
'use strict';
const fs=require('fs'),path=require('path'),P=require('./native-consumer-protocol.cjs'),I=require('../src/host-identity.js');
async function capture(input,output){
 const spec=P.validateInput(input),index=JSON.parse(fs.readFileSync(spec.sourceIndex,'utf8')),ids=index.versions.map(v=>v.id);if(spec.targets&&(spec.targets.length!==ids.length||ids.some(v=>!spec.targets.includes(v))))throw Error('identity-capture-requires-whole-source-index');output=path.resolve(output);if(fs.existsSync(output))throw Error('identity-capture-output-exists');fs.mkdirSync(output);
 const own=P.hash(fs.readFileSync(__filename));
 const report=await P.verify({...spec,captureHostIdentity:true},path.join(output,'v'));
 if(!P.isFresh(report)||report.observations.length!==ids.length||report.summary.protocolIssues||report.summary.matchedVersions!==ids.length)throw Error('identity-capture-fresh-original-hosts-required');
 const registry={schemaVersion:1,sourcePaths:report.identitySourcePaths,snapshots:report.observations.map(o=>{const i=o.result.identity;return {id:o.version,gameVersion:i.gameVersion,modules:i.modules,signature:i.signature,provenance:{archiveSha256:o.receipt.archiveSha256,htmlSha256:o.receipt.htmlSha256}};}),producer:{id:'capture-host-identities',version:1,implementation:{...report.implementation,'tools/capture-host-identities.cjs':own},captureBuildSha256:report.buildSha256}};
 await I.validateRegistry(registry);if(P.hash(fs.readFileSync(__filename))!==own)throw Error('identity-capture-implementation-changed');fs.writeFileSync(path.join(output,'registry.json'),JSON.stringify(registry,null,2)+'\n',{flag:'wx'});return registry;
}
module.exports={capture};
if(require.main===module){const a=process.argv.slice(2);if(a.length!==4||a[0]!=='--spec'||a[2]!=='--output')throw Error('usage: --spec private-spec.json --output new-directory');const file=path.resolve(a[1]),spec=JSON.parse(fs.readFileSync(file,'utf8'));for(const k of ['sourceIndex','scanConfig','catalogFile','assetChain','build','playwright'])if(spec[k])spec[k]=path.resolve(path.dirname(file),spec[k]);capture(spec,a[3]).then(r=>console.log(JSON.stringify({status:'captured-original-host-script-identities',builds:r.snapshots.length,sourcePaths:r.sourcePaths.length,admissionChanged:false}))).catch(e=>{console.error(e);process.exitCode=1;});}
