/* Public rule projection: retain paths, conditions and source hashes, not private evidence bodies. */
'use strict';
const E=require('../src/engine.js'),V=require('../src/version-chain.js');
async function compile({catalogs,nodes}){
 if(!Array.isArray(catalogs)||!catalogs.length||!Array.isArray(nodes)||!nodes.length)throw Error('delivery-registry-input');
 const ids=new Set();for(const n of nodes){if(!n||typeof n.id!=='string'||!n.id||ids.has(n.id)||typeof n.version!=='string'||!n.version)throw Error('delivery-node-identity');ids.add(n.id);}
 const projected=[];for(const original of catalogs){
  V.validate(original);if(original.versions.some(v=>!ids.has(v)))throw Error('delivery-node-not-described');
  const evidence=[];for(const e of original.evidence){const source=e.source||e.sourcePath;if(typeof source!=='string'||source.startsWith('/')||source.includes('\\')||source.includes(':')||source.split('/').some(p=>p==='..'))throw Error('delivery-source-path');evidence.push({id:e.id,version:e.version,source,sourceSha256:e.sourceSha256,recordHash:await E.hash(JSON.stringify(e)),scope:'source-bound candidate; full private evidence retained separately; appearance unverified'});}
  const catalog={schemaVersion:1,id:original.id,versions:[...original.versions],evidence,components:structuredClone(original.components),edges:structuredClone(original.edges)};V.validate(catalog);
  projected.push({catalog,sourceCatalogHash:await E.hash(JSON.stringify(original)),projectedCatalogHash:await E.hash(JSON.stringify(catalog)),evidenceGrade:'candidate'});
 }
 if(new Set(projected.map(e=>e.catalog.id)).size!==projected.length)throw Error('delivery-catalog-duplicate');
 return {schemaVersion:1,id:'source-bound-delivery-families-v1',nodes:structuredClone(nodes),entries:projected,scope:'versioned image mappings; no artwork hashes or implicit compatibility promotion'};
}
module.exports={compile};
