/* Bounded, reproducible state witnesses for trusted live game models. */
(function(root,factory){
 if(typeof module==='object'&&module.exports)module.exports=factory();else root.DBMRuntimeWitness=factory();
})(globalThis,()=>{
'use strict';
const clone=value=>JSON.parse(JSON.stringify(value));
const numeric=value=>typeof value==='string'&&/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value);
const stable=value=>JSON.stringify(Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b))));
function setOption(options,key,value){
 if(!/^options(?:\.[A-Za-z_$][\w$]*)+$/.test(key))throw Error('unsupported-option-binding');
 const parts=key.split('.').slice(1);
 if(parts.some(p=>['__proto__','constructor','prototype'].includes(p)))throw Error('unsafe-option-binding');
 let node=options;for(const part of parts.slice(0,-1)){
  if(!Object.hasOwn(node,part)||node[part]===null||typeof node[part]!=='object')node[part]={};
  node=node[part];
 }
 node[parts.at(-1)]=value;
}
function valuesFor(values){
 const unique=[...new Set(values)],numbers=unique.filter(v=>typeof v==='number').sort((a,b)=>a-b),other=unique.filter(v=>typeof v!=='number');
 const order=numbers.length?[numbers[0],numbers.at(-1),numbers[Math.floor(numbers.length/2)],...numbers]:[];
 return [...new Set([...other,...order])];
}
function patches(hints,bindings,limit){
 const keys=Object.keys(hints).filter(k=>!Object.hasOwn(bindings,k)).sort(),domains=keys.map(k=>valuesFor(hints[k]));
 const variants=[{}];
 // Defaults, each single-axis boundary and then a bounded product. Single-axis
 // cases stay available even when a large earlier domain exhausts the product.
 for(let i=0;i<keys.length;i++)for(const value of domains[i])variants.push({[keys[i]]:value});
 let product=[{}];
 for(let i=0;i<keys.length;i++){const next=[];for(const p of product)for(const value of domains[i])next.push({...p,[keys[i]]:value});product=next.slice(0,limit);}
 variants.push(...product);
 return [...new Map(variants.map(p=>[stable(p),p])).values()].slice(0,limit);
}
// Scoped primitive state selections in isolated runtime tests. Preflight all
// descriptors before mutation; restore exact descriptors after sync/async work.
function withEnvironment(environment,patch,fn){
 const changes=[];
 for(const [key,value]of Object.entries(patch)){
  if(key.startsWith('options.'))continue;
  const parts=key.split('.');
  if(!/^(T|V)(\.[A-Za-z_$][\w$]*)+$/.test(key)||parts.some(p=>['__proto__','constructor','prototype'].includes(p))||typeof value!=='boolean')throw Error('unsafe-environment-binding');
  let object=environment[parts[0]];
  for(const part of parts.slice(1,-1)){const d=object&&Object.getOwnPropertyDescriptor(object,part);if(!d||!Object.hasOwn(d,'value'))throw Error('unsupported-environment-parent');object=d.value;}
  if(!object||typeof object!=='object')throw Error('unsupported-environment-parent');
  const keyName=parts.at(-1),descriptor=Object.getOwnPropertyDescriptor(object,keyName);
  if(descriptor?(!Object.hasOwn(descriptor,'value')||!descriptor.writable||!['boolean','undefined'].includes(typeof descriptor.value)):(!Object.isExtensible(object)||keyName in object))throw Error('unsupported-environment-property');
  changes.push({object,keyName,descriptor,value});
 }
 const restore=()=>{for(const c of changes.slice().reverse())if(c.descriptor)Object.defineProperty(c.object,c.keyName,c.descriptor);else delete c.object[c.keyName];};
 try{
  for(const c of changes)Object.defineProperty(c.object,c.keyName,c.descriptor?{...c.descriptor,value:c.value}:{value:c.value,writable:true,configurable:true,enumerable:true});
  const result=fn();if(result&&typeof result.then==='function')return Promise.resolve(result).finally(restore);restore();return result;
 }catch(error){restore();throw error;}
}
function find(role,expected,{createModel,maxAttempts=256,maxStates=4,environment=globalThis}={}){
 if(typeof createModel!=='function'||!Number.isInteger(maxAttempts)||maxAttempts<1||!Number.isInteger(maxStates)||maxStates<1)throw Error('invalid-witness-options');
 const field=role.field==='masksrcfn'?'masksrc':'src',bindings=role.binding||{},seen=new Set(),states=[];let attempts=0;
 function trial(patch){
  if(attempts>=maxAttempts)return false;attempts++;
  try{return withEnvironment(environment,patch,()=>{
   const model=createModel(role.model),options=clone(model.defaultOptions());
   for(const [key,value]of Object.entries(patch))if(key.startsWith('options.'))setOption(options,key,value);
   const layer=model.compile(options).find(l=>l.name===role.layer);
   // A hidden layer can retain a stale source in reused model instances. The
   // caller provides a fresh model, and every witness must actually be visible.
   if(layer?.[field]!==expected||layer.show===false)return false;
   const state=JSON.stringify({options,environment:Object.fromEntries(Object.entries(patch).filter(([k])=>!k.startsWith('options.')))});if(seen.has(state))return true;seen.add(state);
   states.push({patch:clone(patch),optionsKey:state,field,layer,visible:true});return true;
  });
  }catch(error){
   if(/unsafe-(option|environment)-binding/.test(String(error)))throw error;
   return false;
  }
 }
 const primary=patches({...role.hints,...role.environmentHints},bindings,maxAttempts);
 let base=null;
 for(const p of primary){
  for(const numbers of [false,true]){
   const typed=Object.fromEntries(Object.entries(bindings).map(([k,v])=>[k,numbers&&numeric(v)?Number(v):v]));
   const patch={...typed,...p};if(trial(patch)){base=patch;break;}
  }
  if(base||attempts>=maxAttempts)break;
 }
 if(base){
  const extras=patches({...role.hints,...role.stateHints,...role.environmentHints},bindings,maxAttempts);
  for(const p of extras){if(states.length>=maxStates||attempts>=maxAttempts)break;trial({...base,...p});}
 }
 return {states,attempts,limit:maxAttempts,truncated:attempts>=maxAttempts,scope:'bounded visible model states; not exhaustive'};
}
return {find,setOption,patches,valuesFor,withEnvironment};
});
