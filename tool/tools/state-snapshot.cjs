/* Identity-preserving own-property graph snapshot for controlled test roots. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DBMStateSnapshot=api;})(globalThis,()=>{
'use strict';
function create({maxNodes=20000,maxProperties=200000,maxBytes=16000000}={}){
 if(![maxNodes,maxProperties,maxBytes].every(n=>Number.isSafeInteger(n)&&n>0))throw Error('snapshot-limits-invalid');const ids=new WeakMap(),symbols=new Map();let serial=0;
 const id=o=>{if(!ids.has(o))ids.set(o,++serial);return ids.get(o);};
 const primitive=v=>{if(v===null)return ['null'];switch(typeof v){case 'undefined':return ['undefined'];case 'boolean':return ['boolean',v];case 'string':return ['string',v];case 'number':return ['number',Object.is(v,-0)?'-0':String(v)];case 'bigint':return ['bigint',String(v)];case 'symbol':if(!symbols.has(v))symbols.set(v,++serial);return ['symbol',symbols.get(v),v.description??null];default:return null;}};
 return function snapshot(...roots){
  const visited=new Set(),nodes=[],queue=[],ref=v=>{const p=primitive(v);if(p)return p;const key=id(v);if(!visited.has(key)){visited.add(key);queue.push(v);}return ['reference',key];},rootRefs=roots.map(ref);let properties=0,bytes=0;
  while(queue.length){if(visited.size>maxNodes)throw Error('snapshot-node-limit');const value=queue.shift(),proto=Object.getPrototypeOf(value),node={id:id(value),type:typeof value,prototype:proto===null?null:id(proto),extensible:Object.isExtensible(value),properties:[]};
   if(proto===WeakMap.prototype||proto===WeakSet.prototype||typeof WeakRef==='function'&&proto===WeakRef.prototype)throw Error('snapshot-opaque-native-state');
   if(proto===Map.prototype)node.map=[...Map.prototype.entries.call(value)].map(([k,v])=>[ref(k),ref(v)]);
   if(proto===Set.prototype)node.set=[...Set.prototype.values.call(value)].map(ref);
   if(proto===Date.prototype)node.date=String(Date.prototype.getTime.call(value));
   let view;if(proto===ArrayBuffer.prototype)view=new Uint8Array(value);else if(ArrayBuffer.isView(value))view=new Uint8Array(value.buffer,value.byteOffset,value.byteLength);
   if(view){bytes+=view.byteLength;if(bytes>maxBytes)throw Error('snapshot-byte-limit');node.bytes=Array.from(view);}
   for(const key of Reflect.ownKeys(value)){if(++properties>maxProperties)throw Error('snapshot-property-limit');const d=Object.getOwnPropertyDescriptor(value,key),entry={key:primitive(key),enumerable:d.enumerable,configurable:d.configurable};if(Object.hasOwn(d,'value')){entry.writable=d.writable;entry.value=ref(d.value);}else{entry.get=ref(d.get);entry.set=ref(d.set);}node.properties.push(entry);}
   nodes.push(node);
  }
  return JSON.stringify({scope:'own descriptors and identity graph; Map/Set/Date/buffer slots; no getter/toJSON calls or DOM/private-field proof',roots:rootRefs,nodes});
 };
}
return {create};
});
