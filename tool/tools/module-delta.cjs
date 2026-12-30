/* Complete module delta accounting. Syntax diagnostics never authorize conversion. */
'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto'),acorn=require('../vendor/acorn/acorn.js');
const hash=x=>crypto.createHash('sha256').update(typeof x==='string'||Buffer.isBuffer(x)?x:JSON.stringify(x)).digest('hex');
const TEMPLATE={id:'module-ast-delta',version:1};
const DISPLAY_FIELDS=new Set(['name','name_cap','cn_name_cap','plural','description','hint']);
function canonical(v){
 if(v===undefined)return {$undefined:true};
 if(typeof v==='bigint')return {$bigint:v.toString()};
 if(v instanceof RegExp)return {$regexp:v.source,flags:v.flags};
 if(Array.isArray(v))return v.map(canonical);
 if(v&&typeof v==='object'){const out={};for(const k of Object.keys(v).sort())if(!(typeof v.type==='string'&&(['start','end','loc'].includes(k)||v.type==='Literal'&&k==='raw')))out[k]=canonical(v[k]);return out;}
 return v;
}
const astHash=v=>hash(canonical(v));
function parse(text){if(typeof text!=='string'||Buffer.byteLength(text)>8*1024*1024)throw Error('module-delta-source-budget');return acorn.parse(text,{ecmaVersion:'latest',sourceType:'script'});}
function propertyKey(n){return n?.type==='Property'&&!n.computed&&(n.key.type==='Identifier'?n.key.name:n.key.type==='Literal'&&typeof n.key.value==='string'?n.key.value:null);}
function compare(before,after,{maxChanges=512}={}){
 if(!Number.isSafeInteger(maxChanges)||maxChanges<1||maxChanges>4096)throw Error('module-delta-change-budget');
 const result={beforeSha256:before===null?null:hash(before),afterSha256:after===null?null:hash(after),classification:null,changes:[],truncated:false,admission:'unchanged',proofLevel:'diagnostic-only'};
 if(before===null||after===null){result.classification=before===after?'absent-both':before===null?'module-added':'module-removed';return result;}
 let a,b;try{a=parse(before);b=parse(after);}catch(e){result.classification='parse-gap';result.reason=String(e.message);return result;}
 result.beforeAstSha256=astHash(a);result.afterAstSha256=astHash(b);
 if(before===after){result.classification='source-identical';return result;}
 if(result.beforeAstSha256===result.afterAstSha256){result.classification='ast-equivalent';return result;}
 let visits=0;result.analysisComplete=true;result.changeSummary={total:0,kinds:Object.create(null),fields:Object.create(null),inFunction:0,directDisplayLiterals:0};
 const summary=n=>({type:n?.type||typeof n,sha256:astHash(n),...(Number.isInteger(n?.start)?{offset:n.start}:{})});
 function record(kind,x,y,loc,ctx){const s=result.changeSummary;s.total++;s.kinds[kind]=(s.kinds[kind]||0)+1;s.fields[ctx.field||'(none)']=(s.fields[ctx.field||'(none)']||0)+1;if(ctx.inFunction)s.inFunction++;if(kind==='literal'&&!ctx.inFunction&&ctx.directDataField&&DISPLAY_FIELDS.has(ctx.field))s.directDisplayLiterals++;if(result.changes.length>=maxChanges){result.truncated=true;return;}result.changes.push({kind,path:loc,field:ctx.field??null,inFunction:ctx.inFunction,directDataField:!!ctx.directDataField,before:summary(x),after:summary(y)});}
 function walk(x,y,loc,ctx){
  if(++visits>2000000)throw Error('module-delta-visit-budget');
  if(Object.is(x,y))return;
  if(x?.type==='Literal'&&y?.type==='Literal'){
   if(astHash(x)!==astHash(y))record('literal',x,y,loc,ctx);return;
  }
  if(Array.isArray(x)&&Array.isArray(y)){if(x.length!==y.length)record('array-length',x,y,loc,ctx);for(let i=0;i<Math.min(x.length,y.length);i++)walk(x[i],y[i],loc+'/'+i,ctx);return;}
  if(!x||!y||typeof x!=='object'||typeof y!=='object'||Array.isArray(x)!==Array.isArray(y)||x.type!==y.type){record('structure',x,y,loc,ctx);return;}
  const objectProps=n=>n.type==='ObjectExpression'&&n.properties.every(p=>p.type==='Property'&&!p.computed&&propertyKey(p)!==null)&&new Set(n.properties.map(propertyKey)).size===n.properties.length;
  if(objectProps(x)&&objectProps(y)){
   const ax=x.properties.map(propertyKey),ay=y.properties.map(propertyKey),mx=new Map(x.properties.map(p=>[propertyKey(p),p])),my=new Map(y.properties.map(p=>[propertyKey(p),p]));
   if(JSON.stringify(ax.filter(k=>my.has(k)))!==JSON.stringify(ay.filter(k=>mx.has(k))))record('property-order',ax,ay,loc+'/properties',ctx);
   for(const k of [...new Set([...ax,...ay])]){const p=loc+'/properties/@'+k.replace(/~/g,'~0').replace(/\//g,'~1');if(!mx.has(k)||!my.has(k))record('property-presence',mx.get(k),my.get(k),p,{...ctx,field:k});else walk(mx.get(k),my.get(k),p,ctx);}return;
  }
  const cleanX=canonical(x),cleanY=canonical(y),keys=[...new Set([...Object.keys(cleanX),...Object.keys(cleanY)])].sort();
  if(x.type==='Property'){const k=propertyKey(x),l=propertyKey(y);if(k!==null&&k===l)ctx={...ctx,field:k};}
  if(['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(x.type))ctx={...ctx,inFunction:true};
  for(const k of keys){const p=loc+'/'+k.replace(/~/g,'~0').replace(/\//g,'~1');if(!Object.hasOwn(cleanX,k)||!Object.hasOwn(cleanY,k))record('property-shape',cleanX[k],cleanY[k],p,ctx);else walk(x[k],y[k],p,{...ctx,directDataField:x.type==='Property'&&k==='value'&&!x.computed&&!y.computed&&!x.method&&!y.method&&x.kind==='init'&&y.kind==='init'&&propertyKey(x)===propertyKey(y)&&x.value.type==='Literal'&&y.value.type==='Literal'&&typeof x.value.value==='string'&&typeof y.value.value==='string'});}
 }
 walk(a,b,'',{inFunction:false,field:null});
 result.classification=Object.keys(result.changeSummary.kinds).every(k=>k==='literal')?(result.changeSummary.directDisplayLiterals===result.changeSummary.total?'display-field-literals-only':'literal-changes'):'structural-changes';
 result.limitations=['syntactic field names do not prove consumers ignore a value','AST equivalence excludes comments, positions and literal spelling; reflective source access is not proved equivalent','detailed changes may be capped; complete classification counts include omitted details','no image transformation, path reachability, live helper closure or rule admission proof'];return result;
}
function relative(root,name){
 if(typeof name!=='string'||!name||name.includes('\\')||path.isAbsolute(name)||name.split('/').some(x=>!x||x==='.'||x==='..'))throw Error('module-delta-unsafe-reference');
 const file=path.resolve(root,name);if(!file.startsWith(root+path.sep))throw Error('module-delta-unsafe-reference');let at=root;for(const part of name.split('/')){at=path.join(at,part);if(fs.lstatSync(at).isSymbolicLink())throw Error('module-delta-input-link');}
 if(!fs.realpathSync(file).startsWith(fs.realpathSync(root)+path.sep))throw Error('module-delta-unsafe-reference');return file;
}
function load(file,kind,ledger){
 file=path.resolve(file);const root=path.dirname(file);if(fs.lstatSync(file).isSymbolicLink())throw Error('module-delta-input-link');
 const read=f=>{const b=fs.readFileSync(f),digest=hash(b);if(ledger.has(f)&&ledger.get(f)!==digest)throw Error('module-delta-input-changed');ledger.set(f,digest);return b;};
 const bytes=read(file),data=JSON.parse(bytes),versions=kind==='original'?data.versions:data.snapshots;
 if(!Array.isArray(versions)||!versions.length||versions.length>64)throw Error('module-delta-index-schema');
 const ids=new Set(),items=[];
 for(const v of versions){if(typeof v.id!=='string'||!/^[A-Za-z0-9_.-]{1,128}$/.test(v.id)||ids.has(v.id)||!Array.isArray(v.modules)||!v.modules.length||v.modules.length>4096)throw Error('module-delta-version-schema');ids.add(v.id);const modules=new Map();
  for(const m of v.modules){const name=m.sourcePath;if(typeof name!=='string'||!name||name.length>512||/[\\:\0]/.test(name)||name.startsWith('/')||name.split('/').some(x=>!x||x==='.'||x==='..')||modules.has(name))throw Error('module-delta-source-path');
   if(kind==='live'&&m.file===null&&m.sha256===null){modules.set(name,null);continue;}
   if(typeof m.sha256!=='string'||!/^[a-f0-9]{64}$/.test(m.sha256))throw Error('module-delta-module-digest');const b=read(relative(root,m.file)),text=b.toString('utf8');if(hash(b)!==m.sha256||!Buffer.from(text,'utf8').equals(b)||m.length!==undefined&&m.length!==text.length)throw Error('module-delta-source-integrity');modules.set(name,text);
  }
  items.push({id:v.id,modules,provenance:kind==='original'?{archiveSha256:v.archiveSha256,htmlSha256:v.buildArtifactSha256}:v.provenance});
 }
 return {items,manifestSha256:hash(bytes),kind};
}
function audit({sourceIndex,liveIndex},output){
 if(typeof sourceIndex!=='string'||!sourceIndex||liveIndex!==undefined&&(typeof liveIndex!=='string'||!liveIndex))throw Error('module-delta-index-required');output=path.resolve(output);if(fs.existsSync(output))throw Error('module-delta-output-exists');
 const ledger=new Map(),original=load(sourceIndex,'original',ledger),live=liveIndex?load(liveIndex,'live',ledger):null;
 if(live&&JSON.stringify(original.items.map(v=>v.id))!==JSON.stringify(live.items.map(v=>v.id)))throw Error('module-delta-live-order-or-coverage');
 if(live){const required=new Set(original.items.flatMap(v=>[...v.modules.keys()]));for(const v of live.items)for(const name of required)if(!v.modules.has(name))throw Error('module-delta-live-module-coverage');}
 const sources=[...new Set([...original.items,...live?.items||[]].flatMap(v=>[...v.modules.keys()]))].sort(),rows=[],cache=new Map();
 function pair(axis,a,b){for(const name of sources){const x=a.modules.get(name)??null,y=b.modules.get(name)??null,key=JSON.stringify([x===null?null:hash(x),y===null?null:hash(y)]);if(!cache.has(key))cache.set(key,compare(x,y,{maxChanges:64}));rows.push({axis,from:a.id,to:b.id,sourcePath:name,...cache.get(key)});}}
 for(let i=1;i<original.items.length;i++)pair('original-adjacent',original.items[i-1],original.items[i]);
 if(live){for(let i=1;i<live.items.length;i++)pair('live-adjacent',live.items[i-1],live.items[i]);for(let i=0;i<original.items.length;i++)pair('original-to-live',original.items[i],live.items[i]);}
 for(const [f,h]of ledger)if(hash(fs.readFileSync(f))!==h)throw Error('module-delta-input-changed');
 const implementation=Object.fromEntries(['tools/module-delta.cjs','vendor/acorn/acorn.js'].map(n=>[n,hash(fs.readFileSync(path.resolve(__dirname,'..',n)))]));
 const summary={versions:original.items.length,sourcePaths:sources.length,comparisons:rows.length,axes:{},classifications:{},changedModules:0,parseGaps:0,truncated:0};
 for(const r of rows){summary.axes[r.axis]=(summary.axes[r.axis]||0)+1;summary.classifications[r.classification]=(summary.classifications[r.classification]||0)+1;if(!['source-identical','absent-both'].includes(r.classification))summary.changedModules++;if(r.classification==='parse-gap')summary.parseGaps++;if(r.truncated)summary.truncated++;}
 const report={schemaVersion:1,kind:'module-delta-diagnostics',template:TEMPLATE,implementation,status:'completed-diagnostic-accounting',scope:'complete indexed module comparisons, not full img inventory or independent runtime proof',changeDetailBudget:64,inputManifests:{original:original.manifestSha256,live:live?.manifestSha256||null},inputLedger:[...ledger].map(([path,sha256])=>({path,sha256})),summary,rows,defaultAdmissionChanged:false,rulePromotions:0,provenanceStatus:'hash-bound stored source snapshots; claimed archive provenance is not independently authenticated by this parser'};
 fs.mkdirSync(output);fs.writeFileSync(path.join(output,'module-delta.json'),JSON.stringify(report)+'\n',{flag:'wx'});return report;
}
module.exports={compare,canonical,parse,load,audit,hash,TEMPLATE};
if(require.main===module){const a=process.argv.slice(2);if(![4,6].includes(a.length)||a[0]!=='--source-index'||a.at(-2)!=='--output'||a.length===6&&a[2]!=='--live-index')throw Error('usage: --source-index file [--live-index file] --output new-directory');const r=audit({sourceIndex:a[1],...(a.length===6?{liveIndex:a[3]}:{})},a.at(-1));console.log(JSON.stringify(r.summary));}
