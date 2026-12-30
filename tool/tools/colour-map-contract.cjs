/* A scoped reference for built-in literal records; never executes source helpers. */
'use strict';
const fs=require('fs'),a=require('../vendor/acorn/acorn.js'),S=require('./source-contracts.cjs'),P=require('./filter-producers.cjs'),F=require('./filter-data.cjs'),D=require('./plain-data.cjs');
const AST='8e81e6d4b0ec4451a811428be4ecd6d31f2895573c5a8ad532cee8909b479388';
function bind(source){const ast=a.parse(source,{ecmaVersion:2025}),fn=ast.body[0];if(ast.body.length!==1||fn?.type!=='FunctionDeclaration'||S.hash(S.canonical(fn))!==AST)throw Error('colour-map-builder-unreviewed');return {template:'literal-scalar-colour-map-v1',functionAstSha256:AST,sourceSha256:S.hash(source),sourceClosureProven:false,defaultAdmissionChanged:false};}
function plans(inventory){
 if(inventory.kind!=='literal-filter-producer-inventory'||inventory.gaps.length||inventory.mapBuilderSources.length!==1||inventory.mapBuilderSources[0].astSha256!==AST)throw Error('colour-map-source-incomplete');
 const controls=inventory.entries.filter(e=>e.kind==='prefilter'||e.kind==='default').map(e=>{F.scalarMap(e.value);if(!Array.isArray(e.accessPath))throw Error('colour-map-source-incomplete');return {id:e.kind+':'+e.accessPath.join('.'),path:e.accessPath,expected:e.value};}),maps=[],seen=new Set();
 for(const call of inventory.mapBuildCalls){
  if(call.arguments.length!==1||typeof call.arguments[0]!=='string'||seen.has(call.arguments[0]))throw Error('colour-map-call-unreviewed');const category=call.arguments[0];seen.add(category);
  const arrays=inventory.recordArrays.filter(x=>x.category===category),initial=inventory.mapInitializers.filter(x=>x.key===category+'_map'),defaults=inventory.entries.filter(x=>x.kind==='default'&&x.accessPath?.[0]===category+'_default'),records=inventory.entries.filter(x=>x.kind==='colour-record'&&x.category===category);
  if(arrays.length!==1||arrays[0].assignments!==1||arrays[0].length!==records.length||initial.length!==1||!initial[0].value||Object.getPrototypeOf(initial[0].value)!==Object.prototype||Object.keys(initial[0].value).length||defaults.length!==1)throw Error('colour-map-input-shape-unreviewed');
  const keys=new Set();for(const record of records){if(typeof record.variable!=='string'||keys.has(record.variable)||record.variable in Object.prototype)throw Error('colour-map-key-unreviewed');keys.add(record.variable);const expected=F.referenceMerge(record.value,defaults[0].value,false);controls.push({id:'map:'+category+':'+record.variable,path:[category+'_map',record.variable,'canvasfilter'],expected});}
  maps.push({category,expectedKeys:[...keys].sort()});
 }
 if(!maps.length||new Set(controls.map(c=>c.id)).size!==controls.length)throw Error('colour-map-no-unique-controls');
 return {template:'literal-scalar-colour-map-v1',sourceSha256:inventory.sourceSha256,helper:inventory.mapBuilderSources[0],implementationSha256:S.hash(fs.readFileSync(__filename)),producerSha256:P.implementationHash(),controls,maps,unclassifiedAssignments:inventory.unclassifiedAssignments,unmappedCategories:inventory.recordArrays.filter(x=>!seen.has(x.category)).map(x=>x.category),sourceClosureProven:false,liveValuesProven:false,defaultAdmissionChanged:false,prerequisites:['literal input construction and reviewed helper/merge binding, unmodified intrinsics and ordinary prototypes','only the recorded initial calls with no custom-eye mode; later writes and other producers are not closed','the native checkpoint must compare known data; extra map keys remain outside coverage']};
}
function compile(text){return plans(P.extract(text));}
function checkObservations(result,projection){
 if(!result||!Array.isArray(result.controls)||result.controls.length!==projection.controls.length||!Array.isArray(result.maps)||result.maps.length!==projection.maps.length)throw Error('colour-map-observations-incomplete');
 for(const [i,expected]of projection.controls.entries()){const c=result.controls[i],d=D.inspect(expected.expected);if(c.id!==expected.id||c.signature!==d.signature||c.sourceStable!==true||c.equalData!==true||c.detachedOwnGraph!==true||c.sourceVisits!==d.visits||c.outputVisits!==d.visits)throw Error('colour-map-control-mismatch:'+expected.id);}
 for(const [i,expected]of projection.maps.entries()){const row=result.maps[i];if(row.category!==expected.category||!Array.isArray(row.extraKeys)||row.extraKeys.some(x=>typeof x!=='string'||expected.expectedKeys.includes(x))||JSON.stringify(row.extraKeys)!==JSON.stringify([...new Set(row.extraKeys)].sort()))throw Error('colour-map-extra-keys-unreviewed');}
 return true;
}
module.exports={bind,plans,compile,checkObservations,AST};
