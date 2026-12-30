/* Known script identity is separate from conversion admission. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./engine.js'):root.DBMEngine);if(typeof module==='object'&&module.exports)module.exports=api;else root.DBMHostIdentity=api;})(globalThis,E=>{
'use strict';
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),path=x=>typeof x==='string'&&x.length>0&&x.length<512&&!/[\\:\0]/.test(x)&&!x.startsWith('/')&&!x.split('/').some(p=>!p||p==='.'||p==='..');
function paths(list){if(!Array.isArray(list)||!list.length||list.length>4096||list.some(x=>!path(x))||new Set(list).size!==list.length||list.some((x,i)=>i&&list[i-1]>=x))throw Error('host-identity-source-paths');return [...list];}
function modules(rows,list){return Array.isArray(rows)&&rows.length===list.length&&rows.every((r,i)=>Array.isArray(r)&&r.length===2&&r[0]===list[i]&&(r[1]===null||sha(r[1])))&&rows.some(r=>r[1]!==null);}
async function signature(record){return E.hash(JSON.stringify({gameVersion:record.gameVersion,modules:record.modules}));}
async function validateRegistry(registry,{allowEmpty=false}={}){
 if(registry?.schemaVersion!==1||!Array.isArray(registry.snapshots)||registry.snapshots.length>64||(!allowEmpty&&!registry.snapshots.length))throw Error('host-identity-registry-schema');const list=paths(registry.sourcePaths),ids=new Set();
 for(const r of registry.snapshots){if(typeof r.id!=='string'||!/^[A-Za-z0-9_.-]{1,128}$/.test(r.id)||ids.has(r.id)||typeof r.gameVersion!=='string'||!r.gameVersion||r.gameVersion.length>128||!modules(r.modules,list)||!sha(r.provenance?.archiveSha256)||!sha(r.provenance?.htmlSha256)||r.signature!==await signature(r))throw Error('host-identity-snapshot-integrity');ids.add(r.id);}
 return registry;
}
async function observe(sourcePaths,{gameVersion,environment=globalThis}={}){
 const wanted=new Set(paths(sourcePaths)),text=environment.document?.getElementById('twine-user-script')?.textContent;
 if(typeof text!=='string'||!text||typeof gameVersion!=='string'||!gameVersion)return {status:'unavailable',reason:'host-source-or-version-unavailable'};
 const header=/\/\* twine-user-script #\d+: "(.*?)" \*\//g,seen=new Map(),duplicates=new Set();let previous,current,count=0;
 const keep=end=>{if(previous&&wanted.has(previous.name)){if(seen.has(previous.name))duplicates.add(previous.name);else seen.set(previous.name,text.slice(previous.end,end).replace(/\r\n?/g,'\n').trim());}};
 while((current=header.exec(text))){keep(current.index);previous={name:current[1].replace(/\\+/g,'/'),end:header.lastIndex};if(++count%32===0)await new Promise(resolve=>setTimeout(resolve,0));}keep(text.length);
 if(duplicates.size)return {status:'ambiguous-source',reason:'duplicate-known-source-header',duplicates:[...duplicates].sort()};
 const rows=[];for(const name of sourcePaths)rows.push([name,seen.has(name)?await E.hash(seen.get(name)):null]);
 if(!rows.some(r=>r[1]!==null))return {status:'unavailable',reason:'known-source-inventory-unavailable'};
 return {schemaVersion:1,status:'observed',gameVersion,modules:rows,signature:await signature({gameVersion,modules:rows})};
}
async function matchObservation(registry,observation){
 await validateRegistry(registry,{allowEmpty:true});
 if(!registry.snapshots.length)return {status:'unavailable',reason:'identity-registry-not-configured',readyToApply:false};
 if(observation?.status!=='observed'){if(observation&& !['unavailable','ambiguous-source'].includes(observation.status))throw Error('host-identity-observation-status');return {status:observation?.status||'unavailable',reason:observation?.reason,duplicates:observation?.duplicates?[...observation.duplicates]:undefined,readyToApply:false};}
 if(observation.schemaVersion!==1||typeof observation.gameVersion!=='string'||!modules(observation.modules,registry.sourcePaths)||observation.signature!==await signature(observation))throw Error('host-identity-observation-integrity');
 const matched=registry.snapshots.filter(r=>r.gameVersion===observation.gameVersion&&r.signature===observation.signature);
 if(!matched.length)return {status:'unknown-host',gameVersion:observation.gameVersion,readyToApply:false};
 return {status:'identified',gameVersion:observation.gameVersion,candidateBuilds:matched.map(r=>r.id).sort(),buildStatus:matched.length===1?'unique':'ambiguous',signature:observation.signature,scope:'known original script inventory and reported version at this checkpoint; adaptation, loaders, passages and extra mods require separate validation',readyToApply:false};
}
async function identify(registry,options){await validateRegistry(registry,{allowEmpty:true});if(!registry.snapshots.length)return {status:'unavailable',reason:'identity-registry-not-configured',readyToApply:false};return matchObservation(registry,await observe(registry.sourcePaths,options));}
return {validateRegistry,observe,matchObservation,identify,signature};
});
