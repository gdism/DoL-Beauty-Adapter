'use strict';
const assert=require('assert/strict'),P=require('../tools/path-expressions.cjs');
const compile=(source,extras={})=>P.compile({source,...extras}),run=(source,input,extras)=>compile(source,extras).evaluate(input).value;
const helper=(name,source)=>({name,source}),helpers=[helper('clean',String.raw`function clean(text){return text.normalize('NFKD').replace(/[\u0300-\u036f]/g,'');}`),helper('folder',String.raw`function folder(text){return clean(text).replace(/([A-Z])/g,'-$1').replace(/[\s-_]+/g,'-').toLowerCase();}`)];
const cases=[];function test(name,fn){fn();cases.push(name);}
test('original method range, literal capture and nested helper provenance are bound',()=>{const source=`const ignored=1;srcfn(options){const s=options.worn[slot];return 'img/'+folder(slot)+'/'+s.name+'.png';}`,start=source.indexOf('srcfn'),p=compile(source,{range:{start,end:source.length},bindings:{slot:'over_upper'},helpers}),result=p.evaluate({worn:{over_upper:{name:'coat'}}});assert.equal(result.value,'img/over-upper/coat.png');assert.deepEqual(result.helpers,['clean','folder']);assert.equal(p.proof.readyToApply,false);assert.equal(p.proof.sourceClosureProven,false);assert(result.reads.includes('options.worn.*'));});
test('conditionals, lexical constants and exact logical operand semantics agree',()=>{const source=`srcfn(o){const head=o.hood&&o.setup.hood!==undefined&&o.setup.primary.head!==undefined;const alt=!o.override&&o.setup.alt!==undefined&&o.alt==='alt'&&!o.setup.disabled.includes('full');return o.pattern&& !['secondary','tertiary'].includes(o.layer)?o.pattern.replace(/ /g,'-'):(head?'down':alt?'alt':'normal');}`;assert.equal(run(source,{hood:false,override:false,setup:{alt:1,disabled:[]},alt:'alt',pattern:'red dots',layer:'main'}),'red-dots');assert.equal(run(source,{hood:false,override:false,setup:{alt:1,disabled:[]},alt:'alt',pattern:'',layer:'main'}),'alt');assert.equal(run('srcfn(o){return o.a??o.b;}',{a:0,b:9}),0);});
test('helper branches short circuit missing data without evaluating null members',()=>{const h=helper('gray',`function gray(path, filter){if(!filter||filter.mode!=='hard'||!filter.blend)return path;return path.replace('.png','_gray.png');}`),source=`srcfn(o){return gray('img/a.png',o.filter);}`;assert.equal(run(source,{}, {helpers:[h]}),'img/a.png');assert.equal(run(source,{filter:{mode:'hard',blend:true}},{helpers:[h]}),'img/a_gray.png');});
test('optional chains propagate only within their chain',()=>{assert.equal(run('srcfn(o){return o.a?.b.c;}',{}),undefined);assert.equal(run('srcfn(o){return o.a?.replace(/ /g,"-");}',{}),undefined);assert.throws(()=>run('srcfn(o){return (o.a?.b).c;}',{}),/null-member/);});
test('getter, proxy and function inputs are refused without executing them',()=>{let touched=0;const o={};Object.defineProperty(o,'name',{get(){touched++;return 'bad';}});const p=compile('srcfn(o){return o.name;}');assert.throws(()=>p.evaluate(o),/accessor/);assert.throws(()=>p.evaluate(new Proxy({},{getPrototypeOf(){touched++;return Object.prototype;}})),/data-only/);assert.throws(()=>p.evaluate({name:()=>{touched++;}}),/data-only/);assert.equal(touched,0);});
test('unknown calls and free globals refuse even in unselected branches',()=>{for(const source of ['srcfn(o){return o.ok?"img/a.png":evil();}','srcfn(o){return globalName+o.x;}','srcfn(o){return Object.assign({},o);}','srcfn(o){return eval(o.code);}'])assert.throws(()=>compile(source));});
test('mutations, loops, getters, spreads and unsupported syntax never become programs',()=>{for(const source of ['srcfn(o){o.x="bad";return o.x;}','srcfn(o){for(;;){}return "bad";}','srcfn(o){const x={get a(){return 1;}};return x.a;}','srcfn(o){return {...o};}','async function(o){return o.x;}'])assert.throws(()=>compile(source));});
test('helper recursion, duplicate definitions and parameter shadowing refuse',()=>{const h=helper('again','function again(x){return again(x);}');assert.throws(()=>compile('srcfn(o){return again(o);}',{helpers:[h]}),/recursion/);assert.throws(()=>compile('srcfn(o){return "x";}',{helpers:[h,h]}),/ambiguous/);assert.throws(()=>compile('srcfn(folder){return folder("x");}',{helpers}),/unknown-call/);});
test('TDZ and block scope preserve lexical behavior',()=>{assert.throws(()=>run('srcfn(o){const a=b;const b="x";return a;}',{}),/temporal-dead-zone/);assert.equal(run('srcfn(o){const x="outer";if(o.alt){const x="inner";return x;}return x;}',{alt:true}),'inner');assert.throws(()=>compile('srcfn(o){if(o.alt){const x="inner";}return x;}'),/unbound-identifier/);});
test('safe regex subset supports normalization and capture replacement, rejects expensive patterns',()=>{assert.equal(run('srcfn(o){return folder(o.text);}',{text:'Crème Coat'},{helpers}),'-creme-coat');for(const pattern of ['(a+)+','(a|aa)+','(?=a)','(a)\\1','.*'])assert.throws(()=>compile(`srcfn(o){return o.text.replace(/${pattern}/g,'x');}`),/regex/);assert.throws(()=>run('srcfn(o){return o.text.includes(/a/);}',{text:'a'}),/argument/);});
test('member key and coercion domains cannot invoke object methods',()=>{assert.throws(()=>compile('srcfn(o){return o.constructor;}'),/member-key/);assert.throws(()=>run('srcfn(o){return o[o.key];}',{key:'__proto__'}),/member-key/);assert.throws(()=>run('srcfn(o){return `${o.value}`;}',{value:{x:1}}),/coercion/);assert.throws(()=>run('srcfn(o){return o.value+"x";}',{value:[]}),/coercion/);});
test('snapshot preserves shared ordinary references but rejects cycles, exotic objects and sparse arrays',()=>{const a={},p=compile('srcfn(o){return o.a===o.b;}');assert.equal(p.evaluate({a,b:a}).value,true);const cycle={};cycle.self=cycle;for(const value of [cycle,new Date(),[,1]])assert.throws(()=>P.snapshot(value));});
test('source digests, closure domains and execution budgets are enforced',()=>{assert.throws(()=>compile('srcfn(o){return o.x;}',{sourceSha256:'a'.repeat(64)}),/source-binding/);assert.throws(()=>compile('srcfn(o){return o.x;}',{bindings:{x:{}}}),/capture-primitive-domain/);assert.throws(()=>compile('srcfn(o){return o.x+o.y;}',{limits:{operations:2}}).evaluate({x:1,y:2}),/operation-budget/);assert.throws(()=>run('srcfn(o){return o.x+o.x;}',{x:'12345'},{limits:{maxString:8}}),/string-budget/);});
test('undefined and absent closure bindings do not silently share proof encodings',()=>{const p=compile('srcfn(o){return slot;}',{bindings:{slot:undefined}});assert.equal(p.evaluate({}).value,undefined);assert.equal(p.proof.bindings.slot.type,'undefined');assert.throws(()=>compile('srcfn(o){return slot;}'),/unbound-identifier/);});
test('only actual free captures and each function direct callees enter the binding proof',()=>{const p=compile('srcfn(o){return folder(slot);}',{bindings:{slot:'head',unused:'omitted'},helpers});assert.deepEqual(Object.keys(p.proof.bindings),['slot']);assert.deepEqual(p.proof.root.callees,['folder']);assert.deepEqual(p.proof.helpers.folder.callees,['clean']);assert.deepEqual(p.proof.helpers.clean.callees,[]);assert.deepEqual(compile('srcfn(o){const slot="local";return slot;}',{bindings:{slot:'head'}}).proof.bindings,{});});
test('a named function self binding cannot be replaced by an external helper or capture',()=>{assert.throws(()=>compile('function same(o){return same(o);}',{helpers:[helper('same','function same(o){return "wrong";}')]}),/recursion/);assert.throws(()=>compile('function same(o){return same;}',{bindings:{same:'wrong'}}),/self-reference/);assert.equal(run('function same(o){const same="local";return same;}',{}),'local');});
test('literal return switches agree with independent JavaScript under strict equality',()=>{
 const source=`srcfn(o){switch(o.kind){case '1':return 'string';default:return 'other';case 1:return 'number';case true:return 'boolean';case null:return 'null';case 0:return 'zero';}}`,p=compile(source);
 function expected(o){switch(o.kind){case '1':return 'string';default:return 'other';case 1:return 'number';case true:return 'boolean';case null:return 'null';case 0:return 'zero';}}
 for(const kind of ['1',1,true,false,null,undefined,0,-0,2,'',{},[]])assert.equal(p.evaluate({kind}).value,expected({kind}));
 assert.equal(p.proof.readyToApply,false);assert.equal(p.proof.runtimeVerified,false);assert.equal(p.proof.templateVersion,2);assert.equal(compile('srcfn(o){return o.kind;}').proof.templateVersion,1);
});
test('switch discriminants execute once and captures and helper returns retain proof bindings',()=>{
 const p=compile(`srcfn(o){switch(label(o.kind)){case 'a':return prefix+o.name;default:return;}}`,{bindings:{prefix:'img/'},helpers:[helper('label',`function label(x){switch(x){case 'A':return 'a';default:return 'unknown';}}`)]});
 assert.equal(p.proof.templateVersion,2);assert.deepEqual(p.proof.root.callees,['label']);assert.deepEqual(p.proof.helpers.label.callees,[]);assert.deepEqual(Object.keys(p.proof.bindings),['prefix']);assert.equal(p.evaluate({kind:'A',name:'test.png'}).value,'img/test.png');assert.equal(p.evaluate({kind:'B'}).value,undefined);
 const single=compile(`srcfn(o){switch(o.kind){case 'a':return 'a';case 'b':return 'b';default:return 'd';}}`),double=compile(`srcfn(o){switch(o.kind+o.kind){case 'a':return 'a';case 'b':return 'b';default:return 'd';}}`);
 assert.equal(double.evaluate({kind:'x'}).operations-single.evaluate({kind:'x'}).operations,3);
 let touched=0;assert.throws(()=>single.evaluate({get kind(){touched++;return 'a';}}),/accessor/);assert.equal(touched,0);
});
test('switches refuse incomplete, grouped, effectful and nonliteral clauses before evaluation',()=>{
 for(const body of [
  `case 'a':return 'a';`,
  `case 'a':case 'b':return 'b';default:return '';`,
  `case 'a':break;default:return '';`,
  `case 'a':const x='a';return x;default:return '';`,
  `case o.kind:return 'a';default:return '';`,
  `case /a/:return 'a';default:return '';`,
  `case 1n:return 'a';default:return '';`,
  `case 1e999:return 'a';default:return '';`,
  `case 'a':return evil();default:return '';`,
  `case 'a':return 'a';default:return o.constructor;`,
  `case 'a':return 'a';default:return o.kind='x';`,
  `case 'a':return 'a';default:return 'b';case 'a':return 'c';`,
  `case 0:return 'a';case 0.0:return 'b';default:return '';`
 ])assert.throws(()=>compile('srcfn(o){switch(o.kind){'+body+'}}'));
});
test('switch scanning and nested returns remain operation bounded',()=>{
 const body=Array.from({length:127},(_,i)=>`case ${i}:return '${i}';`).join('')+`default:return 'd';`,source='srcfn(o){switch(o.kind){'+body+'}}';assert.equal(run(source,{kind:126}),'126');assert.throws(()=>run(source,{kind:128},{limits:{operations:20}}),/operation-budget/);
 assert.throws(()=>compile('srcfn(o){switch(o.kind){case 128:return "x";'+body+'}}'),/switch-budget/);
 assert.equal(run(`srcfn(o){if(o.ok){switch(o.kind){case 'a':return 'a';default:return 'd';}}return 'no';}`,{ok:true,kind:'a'}),'a');
});
test('literal switch catalogs preserve typed cases, default complement and exact forward replay',()=>{
 const source=`srcfn(o){switch(o.state.kind){case '1':return 'img/string.png';default:return '';case 1:return 'img/number.png';case null:return null;case false:return;}}`,catalog=P.literalSwitchCatalog({source}),program=compile(source);
 assert.deepEqual(catalog.optionPath,['state','kind']);assert.equal(catalog.programProofHash,program.proofHash);assert.equal(catalog.naturalInputDomainProven,false);assert.equal(catalog.readyToApply,false);assert.equal(catalog.runtimeVerified,false);
 for(const row of catalog.cases){const input={state:{kind:row.input.value}},value=program.evaluate(input).value;assert.deepEqual(row.output,{type:value===null?'null':typeof value,...(value===undefined?{}:{value})});}assert.equal(program.evaluate({state:{}}).value,catalog.defaultOutput.value);assert.equal(catalog.defaultExcludes.length,4);
 assert.equal(P.literalSwitchCatalog({source}).catalogHash,catalog.catalogHash);assert.notEqual(P.literalSwitchCatalog({source:source.replace('img/number.png','img/new.png')}).catalogHash,catalog.catalogHash);
});
test('catalogs reject dynamic return domains and non-single static option switches',()=>{
 for(const source of [
  `srcfn(o){const x='a';switch(o.kind){case 'a':return 'x';default:return '';}}`,
  `srcfn(o){switch(o.kind){case 'a':return 'img/'+o.size+'.png';default:return '';}}`,
  `srcfn(o){switch(o.kind){case 'a':return \`img/\${o.size}.png\`;default:return '';}}`,
  `srcfn(o){switch(o[o.key]){case 'a':return 'x';default:return '';}}`,
  `srcfn(o){switch(o.kind.trim()){case 'a':return 'x';default:return '';}}`,
  `srcfn(o){switch(o.kind){case 'a':return 'x';default:return 1e999;}}`
 ])assert.throws(()=>P.literalSwitchCatalog({source}),/switch-catalog/);
 assert.deepEqual(P.literalSwitchCatalog({source:`srcfn(o){switch(o['state'].kind){case true:return 'x';default:return '';}}`}).optionPath,['state','kind']);
});
test('catalog provenance refuses stale source, effects and unsafe keys without reading inputs',()=>{
 const source=`srcfn(o){switch(o.kind){case 'a':return 'img/a.png';default:return '';}}`;
 assert.throws(()=>P.literalSwitchCatalog({source,sourceSha256:'a'.repeat(64)}),/source-binding/);
 assert.throws(()=>P.literalSwitchCatalog({source:source.replace("return ''","return evil()")}),/unknown-call/);
 assert.throws(()=>P.literalSwitchCatalog({source:source.replace('o.kind',`o['__proto__']`)}),/switch-catalog-target/);
 assert.throws(()=>P.literalSwitchCatalog({source:source.replace('o.kind','o'+'.x'.repeat(9))}),/switch-catalog-target/);
});
test('explicit JSON capture data is detached and its digest changes with the supplied definition',()=>{const source='srcfn(o){return setup.entries[o.id].folder+o.part;}',data={setup:{entries:{one:{folder:'img/a/'}}}},p=compile(source,{dataBindings:data}),before=p.proofHash;assert.equal(p.evaluate({id:'one',part:'x.png'}).value,'img/a/x.png');data.setup.entries.one.folder='img/b/';assert.equal(p.evaluate({id:'one',part:'x.png'}).value,'img/a/x.png');const q=compile(source,{dataBindings:data});assert.notEqual(q.proofHash,before);assert.equal(p.proof.bindings.setup.type,'data');assert.equal(p.proof.bindings.setup.sha256.length,64);assert(!JSON.stringify(p.proof).includes('img/a/'));assert.equal(p.proof.sourceClosureProven,false);});
test('data captures preserve primitive-only bindings and reject aliases, getters, proxies and non-JSON members',()=>{const aliased={x:'bad'},source='srcfn(o){return setup.x;}',bad=[{setup:{x:aliased,y:aliased}},{setup:{x:-0}},{setup:{x:undefined}},{setup:new Date()},{setup:new Proxy({x:'bad'},{})}];for(const dataBindings of bad)assert.throws(()=>compile(source,{dataBindings}));let read=false;const setup={get x(){read=true;return 'bad';}};assert.throws(()=>compile(source,{dataBindings:{setup}}),/accessor/);assert.equal(read,false);assert.throws(()=>compile(source,{bindings:{setup:{x:'bad'}}}),/primitive-domain/);assert.throws(()=>compile(source,{bindings:{setup:'a'},dataBindings:{setup:{x:'b'}}}),/data-domain/);assert.throws(()=>compile(source,{dataBindings:JSON.parse('{"setup":{"__proto__":{}}}')}),/key/);});
console.log('PASS path-expressions',cases.length,'pure AST and rejection groups; no game source evaluated or admission granted');
