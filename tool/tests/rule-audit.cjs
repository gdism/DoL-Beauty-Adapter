'use strict';
const assert=require('assert/strict'),fs=require('fs'),path=require('path');
const A=require('../tools/rule-audit.cjs'),base=require('../versions/schema-chain/body-core.json');
const root=path.resolve(__dirname,'..'),impl=A.implementations(root),clone=x=>JSON.parse(JSON.stringify(x));
const input=(value=clone(base),label='current',role='candidate')=>({value,label,role,sha256:A.hash(value)});
let count=0;function test(name,fn){fn();count++;console.log('PASS '+name);}
test('declared finite-data chain templates and conditions are independently version and implementation bound',()=>{const value=clone(base),edge=value.edges[0];edge.template={id:'finite-source-data-path-v1',version:1,implementationSha256:impl['tools/compile-finite-path-family.cjs']};edge.conditions={finiteStateRelationHash:'1'.repeat(64),sourceStateTransportProven:false};const row=A.collect([input(value)],impl).records.find(r=>r.ruleId===edge.id);assert.equal(row.templates.at(-1).semanticVersion,1);assert.equal(row.templates.at(-1).executor,'preserve-layout');assert(row.definition.conditions.recipe);assert(!row.gaps.includes('historical-template-version-not-declared'));assert.equal(row.highestScopedLevel,'candidate');assert.equal(row.levels.runtime,'missing');const changed=clone(value);changed.edges[0].template.implementationSha256='0'.repeat(64);assert(A.collect([input(changed)],impl).records.find(r=>r.ruleId===edge.id).problems.includes('template-implementation-mismatch'));changed.edges[0].template.version=99;assert(A.collect([input(changed)],impl).records.find(r=>r.ruleId===edge.id).problems.includes('template-definition-unavailable'));});
test('declared head-data chain templates and conditions are independently version and implementation bound',()=>{const value=clone(base),edge=value.edges[0];edge.template={id:'ordinary-head-source-data-v1',version:1,implementationSha256:impl['tools/compile-head-path-family.cjs']};edge.conditions={finiteStateRelationHash:'1'.repeat(64),sourceStateTransportProven:false};const row=A.collect([input(value)],impl).records.find(r=>r.ruleId===edge.id);assert.equal(row.templates.at(-1).semanticVersion,1);assert.equal(row.templates.at(-1).executor,'preserve-layout');assert(row.definition.conditions.recipe);assert(!row.gaps.includes('historical-template-version-not-declared'));assert.equal(row.highestScopedLevel,'candidate');assert.equal(row.levels.runtime,'missing');const changed=clone(value);changed.edges[0].template.implementationSha256='0'.repeat(64);assert(A.collect([input(changed)],impl).records.find(r=>r.ruleId===edge.id).problems.includes('template-implementation-mismatch'));changed.edges[0].template.version=99;assert(A.collect([input(changed)],impl).records.find(r=>r.ruleId===edge.id).problems.includes('template-definition-unavailable'));});
test('declared head-mask producer/consumer chain templates and conditions are independently version and implementation bound',()=>{const value=clone(base),edge=value.edges[0];edge.template={id:'head-mask-source-branch-v1',version:1,implementationSha256:impl['tools/compile-head-mask-family.cjs']};edge.conditions={finiteStateRelationHash:'1'.repeat(64),sourceStateTransportProven:false};const row=A.collect([input(value)],impl).records.find(r=>r.ruleId===edge.id);assert.equal(row.templates.at(-1).semanticVersion,1);assert.equal(row.templates.at(-1).executor,'preserve-layout');assert(row.definition.conditions.recipe);assert(!row.gaps.includes('historical-template-version-not-declared'));assert.equal(row.highestScopedLevel,'candidate');assert.equal(row.levels.runtime,'missing');const changed=clone(value);changed.edges[0].template.implementationSha256='0'.repeat(64);assert(A.collect([input(changed)],impl).records.find(r=>r.ruleId===edge.id).problems.includes('template-implementation-mismatch'));changed.edges[0].template.version=99;assert(A.collect([input(changed)],impl).records.find(r=>r.ruleId===edge.id).problems.includes('template-definition-unavailable'));});
test('declared head-back bound sibling chain templates and conditions are independently version and implementation bound',()=>{const value=clone(base),edge=value.edges[0];edge.template={id:'head-back-bound-sibling-v1',version:1,implementationSha256:impl['tools/compile-head-back-family.cjs']};edge.conditions={finiteStateRelationHash:'1'.repeat(64),sourceStateTransportProven:false};const row=A.collect([input(value)],impl).records.find(r=>r.ruleId===edge.id);assert.equal(row.templates.at(-1).semanticVersion,1);assert.equal(row.templates.at(-1).executor,'preserve-layout');assert(row.definition.conditions.recipe);assert(!row.gaps.includes('historical-template-version-not-declared'));assert.equal(row.highestScopedLevel,'candidate');assert.equal(row.levels.runtime,'missing');const changed=clone(value);changed.edges[0].template.implementationSha256='0'.repeat(64);assert(A.collect([input(changed)],impl).records.find(r=>r.ruleId===edge.id).problems.includes('template-implementation-mismatch'));changed.edges[0].template.version=99;assert(A.collect([input(changed)],impl).records.find(r=>r.ruleId===edge.id).problems.includes('template-definition-unavailable'));});
test('conditional produced path template binds compiler, producer and candidate-only scope',()=>{const value=clone(base),edge=value.edges[0];edge.template={id:'conditional-produced-identical-path-v1',version:1,implementationSha256:impl['tools/compile-produced-path-family.cjs']};edge.conditions={allNaturalStatesProven:false,originalRuntimeLoaderProofRequired:true};const row=A.collect([input(value)],impl).records.find(r=>r.ruleId===edge.id);assert.equal(row.problems.length,0);assert.equal(row.highestScopedLevel,'candidate');assert.equal(row.levels.runtime,'missing');assert(row.templates.at(-1).dependencies['tools/conditional-option-producer.cjs']);edge.template.implementationSha256='0'.repeat(64);assert(A.collect([input(value)],impl).records.some(r=>r.problems.includes('template-implementation-mismatch')));edge.template.version=2;assert(A.collect([input(value)],impl).records.some(r=>r.problems.includes('template-definition-unavailable')));});

test('selected reading templates bind the complete field and source constant analyzer',()=>{const value=clone(base),edge=value.edges[0];edge.template={id:'conditional-selected-reading-path-v1',version:1,implementationSha256:impl['tools/compile-reading-path-family.cjs']};edge.conditions={allNaturalStatesProven:false,originalArtEqualityRequired:false};const row=A.collect([input(value)],impl).records.find(r=>r.ruleId===edge.id);assert.equal(row.problems.length,0);assert.equal(row.highestScopedLevel,'candidate');assert(row.templates.at(-1).dependencies['tools/selected-layer-reading.cjs']);edge.template.implementationSha256='0'.repeat(64);assert(A.collect([input(value)],impl).records.some(r=>r.problems.includes('template-implementation-mismatch')));});

test('fringe model-height recipes bind the source-domain and full compiler implementation',()=>{const value=clone(base),edge=value.edges[0];edge.template={id:'fringe-choice-model-height-v1',version:1,implementationSha256:impl['tools/compile-fringe-path-family.cjs']};edge.conditions={modelHeightScaling:true,nativeFrames:2,allNaturalStatesProven:false};const row=A.collect([input(value)],impl).records.find(r=>r.ruleId===edge.id);assert.equal(row.problems.length,0);assert.equal(row.highestScopedLevel,'candidate');assert(row.templates.at(-1).dependencies['tools/fringe-choice-domain.cjs']);edge.template.implementationSha256='0'.repeat(64);assert(A.collect([input(value)],impl).records.some(r=>r.problems.includes('template-implementation-mismatch')));});

test('historical validated and render-verified labels never promote evidence',()=>{
 const value=clone(base);value.edges.forEach(e=>e.status='render-verified');const a=A.collect([input(value)],impl);
 assert(a.records.every(r=>r.highestScopedLevel==='candidate'&&r.levels.runtime==='missing'&&r.origins[0].claimedStatus==='render-verified'));
 const legacy=JSON.parse(fs.readFileSync(path.join(root,'versions/certified/dol-0.5.12.13-bj-original-core-v1.json'))),b=A.collect([input(legacy)],impl);
 assert.equal(b.records.length,2);assert(b.records.every(r=>r.highestScopedLevel==='candidate'&&r.definition.conditions.sourceHashes&&r.identity.from===null));
});
test('all rule occurrences retain origin pointers while identical revisions deduplicate',()=>{
 const a=A.collect([input(),input(clone(base),'older','historical')],impl);assert.equal(a.records.length,base.edges.length);assert.equal(A.summarize(a).inputEntries,base.edges.length*2);assert(a.records.every(r=>r.origins.length===2));
});
test('condition changes produce a distinct revision with the same human ID',()=>{
 const x=clone(base);x.components[0].contracts[x.versions[0]].slots.extra={path:'img/extra.png',width:1,height:1};
 const a=A.collect([input(),input(x,'changed')],impl);assert(a.records.length>base.edges.length);assert(a.records.some(r=>r.problems.length));
});
test('source evidence changes invalidate rule revision linkage',()=>{
 const x=clone(base);x.evidence[0].sourceSha256='9'.repeat(64);const a=A.collect([input()],impl),b=A.collect([input(x)],impl);assert.notEqual(a.records[0].revision,b.records[0].revision);
});
test('implementation changes do not reuse prior execution revisions',()=>{
 const changed={...impl,'src/version-chain.js':'9'.repeat(64)},a=A.collect([input()],impl),b=A.collect([input()],changed);
 assert.equal(a.records[0].revision,b.records[0].revision);assert.notEqual(a.records[0].key,b.records[0].key);const delta=A.compare(a.records,b.records);assert.equal(delta.sameRevision,0);assert.equal(delta.introduced.length,3);assert.equal(delta.absent.length,3);
});
test('shared conditions are addressable and old source claims are preserved',()=>{
 const a=A.collect([input()],impl);for(const r of a.records){assert(a.objects[r.definition.conditions.from]);for(const s of r.definition.sources)assert(a.objects[s]);}
 assert.equal(a.records[0].definition.conditions.to,a.records[1].definition.conditions.from);
});
test('unknown catalogs and duplicate rules produce explicit import or validation failures',()=>{
 const a=A.collect([input({id:'unknown',status:'validated'})],impl);assert.equal(a.errors.length,1);
 const x=clone(base);x.edges.push(clone(x.edges[0]));const b=A.collect([input(x)],impl);assert(b.records.some(r=>r.problems.includes('missing-or-duplicate-rule-id')));
});
test('source replay receipt must bind exact catalog and implementation',()=>{
 const i=input(),a=A.collect([i],impl),receipt={status:'source-replay-equal',catalogSha256:i.sha256,implementationRevision:A.hash(impl)};
 assert.throws(()=>A.attachStatic(a,i.sha256,{...receipt,implementationRevision:'bad'}),/binding-mismatch/);
 assert.throws(()=>A.attachStatic(a,'bad',receipt),/binding-mismatch/);
 A.attachStatic(a,i.sha256,receipt);assert(a.records.every(r=>r.levels.static==='source-replay-equal-not-promoted'&&r.highestScopedLevel==='candidate'));
});
function runtime(){
 const i=input(),a=A.collect([i],impl),from=base.versions[0],to=base.versions[2],harness=Buffer.from('test-only reviewed elsewhere');
 const report={status:'passed-controlled-source-contracts',catalogSha256:i.sha256,harnessSha256:A.hash(harness),buildSha256:'b'.repeat(64),witnessToolSha256:'c'.repeat(64),targets:[{version:to,status:'passed-controlled-scope',errors:[],receipt:{ok:true,version:to,issues:[]},controls:[{component:base.components[0].id,from,to,steps:2,status:'passed',visible:1,inputLayout:{width:512,height:256},stateKey:'state',roleKey:'role',artHash:'art',sha256:'pixels'}]}]};
 return {a,args:{report,reportSha256:A.hash(report),label:'historical',catalog:base,artifactSha256:i.sha256,harness,buildSha256:report.buildSha256,witnessSha256:report.witnessToolSha256}};
}
test('a linked composed route records exact scope without standalone edge promotion',()=>{
 const {a,args}=runtime(),e=A.attachRuntimeClaims(a,args);assert.equal(e.integrity,'linked');assert.equal(e.observations[0].route.length,2);assert.equal(e.independentOracleVerified,false);
 assert.equal(a.records.filter(r=>r.evidence.runtime.length).length,2);assert(a.records.every(r=>r.highestScopedLevel==='candidate'));assert.equal(A.summarize(a).active.historicalRuntimeLinked,2);
});
test('changed catalog harness build and witness bytes reject historical linkage',()=>{
 for(const field of ['artifactSha256','harness','buildSha256','witnessSha256']){const {a,args}=runtime();args[field]=field==='harness'?Buffer.from('different'):'bad';const e=A.attachRuntimeClaims(a,args);assert.equal(e.integrity,'mismatch',field);assert(a.records.every(r=>r.levels.runtime!=='historical-observations-linked-not-promoted'));}
});
test('failed controls or host receipts cannot be hidden by a passed report title',()=>{
 for(const mutate of [r=>r.targets[0].errors.push('pageerror'),r=>r.targets[0].controls[0].visible=0,r=>r.targets[0].controls[0].steps=1,r=>r.targets[0].receipt.ok=false]){const {a,args}=runtime();mutate(args.report);assert.equal(A.attachRuntimeClaims(a,args).integrity,'mismatch');}
});
test('historical entries do not inflate active support counts',()=>{
 const a=A.collect([input(clone(base),'old','historical')],impl);assert.equal(A.summarize(a).active.records,0);assert.equal(A.summarize(a).total.records,3);
});
test('a JSON report cannot forge a fresh fixed-verifier execution',()=>{
 const i=input(),a=A.collect([i],impl),before=A.hash(a);
 for(const report of [{status:'passed-scoped-native-observations',candidateSha256:i.sha256,implementation:impl,targets:[]},JSON.parse('{"kind":"fresh-native-alias-observations","status":"passed-scoped-native-observations"}')])assert.throws(()=>A.attachFreshNative(a,i.sha256,report,'untrusted report'),/fresh-native-execution-required/);
 assert.equal(A.hash(a),before);
});
test('file importer accounts for bad JSON and refuses an existing output',()=>{
 const reports=path.join(root,'reports');fs.mkdirSync(reports,{recursive:true});const temp=fs.mkdtempSync(path.join(reports,'rule-audit-tests-'));
 const good=path.join(temp,'good.json'),bad=path.join(temp,'bad.json'),manifest=path.join(temp,'manifest.json'),out=path.join(temp,'out');fs.writeFileSync(good,JSON.stringify(base));fs.writeFileSync(bad,'{bad');
 fs.writeFileSync(manifest,JSON.stringify({schemaVersion:1,catalogs:[{label:'good',role:'default',path:'good.json'},{label:'bad',role:'candidate',path:'bad.json'}]}));const before=A.hash(fs.readFileSync(good));
 const a=A.main(manifest,out);assert.equal(a.summary.active.records,3);assert.equal(a.errors.length,1);assert.equal(A.hash(fs.readFileSync(good)),before);assert.equal(a.inputLedger.filter(x=>x.kind==='catalog').length,2);
 assert.throws(()=>A.main(manifest,out),/output-already-exists/);assert.equal(JSON.parse(fs.readFileSync(path.join(out,'rules.json'))).length,3);
});
console.log('PASS '+count+' rule audit groups; evidence levels are not promoted by legacy labels or replay alone');
