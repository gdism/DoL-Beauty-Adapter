/* A bounded data-domain guard, not a proxy detector or an intrinsic authenticator. */
(function(root,make){'use strict';if(typeof module==='object'&&module.exports)module.exports=make();else root.DBMPlainData=make();})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const forbidden=new Set(['__proto__','prototype','constructor','clone','cloneNode','nodeType']);
 const limits=Object.freeze({depth:32,visits:4096,properties:16384,string:65536,totalString:1048576});
 function inspect(value){
  const active=new WeakSet(),nodes=new Set();let visits=0,properties=0,totalString=0;
  function walk(v,depth){
   if(depth>limits.depth||++visits>limits.visits)throw Error('plain-data-budget');
   if(v===null)return ['null'];
   if(typeof v==='boolean')return ['boolean',v];
   if(typeof v==='number'&&Number.isFinite(v))return ['number',Object.is(v,-0)?'-0':String(v)];
   if(typeof v==='string'&&v.length<=limits.string){totalString+=v.length;if(totalString>limits.totalString)throw Error('plain-data-budget');return ['string',v];}
   if(typeof v!=='object')throw Error('plain-data-value');
   const array=Array.isArray(v),proto=Object.getPrototypeOf(v);
   if(array?proto!==Array.prototype||Object.getPrototypeOf(proto)!==Object.prototype:proto!==Object.prototype&&proto!==null)throw Error('plain-data-prototype');
   if(Object.getPrototypeOf(Object.prototype)!==null)throw Error('plain-data-prototype-chain');
   // These properties steer the reviewed helper into custom or DOM branches.
   // Inspect descriptors only: an inherited getter must never run during validation.
   for(let p=v;p!==null;p=Object.getPrototypeOf(p))for(const key of ['clone','cloneNode','nodeType'])if(Object.getOwnPropertyDescriptor(p,key))throw Error('plain-data-custom-branch');
   if(active.has(v))throw Error('plain-data-cycle');active.add(v);nodes.add(v);
   const keys=Reflect.ownKeys(v);properties+=keys.length;if(properties>limits.properties)throw Error('plain-data-budget');
   let dataKeys=keys,length;
   if(array){const d=Object.getOwnPropertyDescriptor(v,'length');if(!d||!Object.hasOwn(d,'value')||!Number.isSafeInteger(d.value)||d.value<0||d.value>limits.properties)throw Error('plain-data-array-length');length=d.value;dataKeys=keys.filter(k=>k!=='length');if(dataKeys.length!==length||dataKeys.some((k,i)=>k!==String(i)))throw Error('plain-data-dense-array');}
   const rows=[];
   for(const key of dataKeys){
    if(typeof key!=='string'||forbidden.has(key)||!array&&(key.length>128||key in Object.prototype))throw Error('plain-data-key');
    const d=Object.getOwnPropertyDescriptor(v,key);if(!d||!Object.hasOwn(d,'value')||!d.enumerable)throw Error('plain-data-own-enumerable-value');
    rows.push([key,walk(d.value,depth+1)]);
   }
   active.delete(v);return [array?'array':proto===null?'null-record':'record',rows];
  }
  const signature=JSON.stringify(walk(value,0));return {signature,nodes,visits,properties};
 }
 function checkClone(source,output){const a=inspect(source),b=inspect(output);if(a.signature!==b.signature)throw Error('plain-clone-value-or-shape');for(const node of b.nodes)if(a.nodes.has(node))throw Error('plain-clone-source-alias');return {equalData:true,detachedOwnGraph:true,sourceVisits:a.visits,outputVisits:b.visits};}
 return Object.freeze({inspect,checkClone,limits,prerequisites:Object.freeze(['trusted unproxied inputs from a known producer; no proxy detection claim','unmodified reviewed language intrinsics and prototypes during the synchronous call','reviewed recursive clone binding; matching text alone does not prove lexical closure','bounded acyclic plain data only; alias topology and property flags are not preserved'])});
});
