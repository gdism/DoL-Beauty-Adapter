/* Pure panel state. Relationships come from IDs and source evidence, never display names. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DBMPanelState=api;})(globalThis,()=>{
'use strict';
function forest(records){
 if(!Array.isArray(records))throw Error('panel-records-required');
 const byId=new Map(),children=new Map(),roots=[];
 for(const record of records){if(!record||typeof record.id!=='string'||!record.id||byId.has(record.id))throw Error('panel-record-id-invalid');const row={...record,parentId:record.parentId??null};byId.set(row.id,row);children.set(row.id,[]);}
 for(const row of byId.values()){if(row.parentId===null)roots.push(row.id);else{if(!byId.has(row.parentId))throw Error('panel-parent-missing');children.get(row.parentId).push(row.id);}}
 const visited=new Set(),pending=[...roots];while(pending.length){const id=pending.pop();if(visited.has(id))throw Error('panel-parent-cycle');visited.add(id);pending.push(...children.get(id));}if(visited.size!==byId.size)throw Error('panel-parent-cycle');
 function descendants(id){if(!byId.has(id))throw Error('panel-record-missing');const result=[],todo=[id];while(todo.length){const next=todo.pop();result.push(next);todo.push(...children.get(next));}return result;}
 const actionable=id=>descendants(id).filter(k=>!byId.get(k).container);
 const clean=selected=>new Set([...selected].filter(id=>byId.has(id)&&!byId.get(id).container));
 function toggle(id,selected,checked){if(typeof checked!=='boolean')throw Error('panel-check-required');const next=clean(selected);for(const key of actionable(id))checked?next.add(key):next.delete(key);return next;}
 function all(selected,checked){if(typeof checked!=='boolean')throw Error('panel-check-required');return checked?new Set([...byId.values()].filter(r=>!r.container).map(r=>r.id)):new Set();}
 function selection(id,selected){const ids=id===null?[...byId.values()].filter(r=>!r.container).map(r=>r.id):actionable(id),count=ids.filter(k=>selected.has(k)).length;return {checked:ids.length>0&&count===ids.length,indeterminate:count>0&&count<ids.length,disabled:ids.length===0,selected:count,total:ids.length};}
 function rows(collapsed=new Set()){const result=[],todo=roots.slice().reverse().map(id=>({id,depth:0}));while(todo.length){const {id,depth}=todo.pop(),list=children.get(id);result.push({...byId.get(id),depth,hasChildren:list.length>0,expanded:list.length>0&&!collapsed.has(id)});if(!collapsed.has(id))for(const child of list.slice().reverse())todo.push({id:child,depth:depth+1});}return result;}
 return {rows,toggle,all,selection,clean,ids:[...byId.keys()]};
}
function versionLabel(source){
 const raw=source?.revision?.metadata?.identification,evidence=Array.isArray(raw)?raw:[];
 const usable=evidence.filter(e=>e&&e.hostVersionInferred!==true&&Array.isArray(e.candidates)&&e.candidates.length&&e.candidates.every(v=>typeof v==='string'&&v));
 if(!usable.length)return {text:evidence.some(e=>e?.status==='mixed-or-unsupported')?'混合或待识别':'适配版本待识别',detail:'尚无足够的素材版本依据',status:'unknown'};
 const groups=usable.map(e=>[...new Set(e.candidates)]),same=groups.every(g=>JSON.stringify(g)===JSON.stringify(groups[0]));
 if(!same)return {text:'多个候选版本范围',detail:groups.map(g=>g.join(' / ')).join('；'),status:'multiple-catalog-ranges'};
 const versions=groups[0],partial=usable.some(e=>e.status==='partially-identified'||e.uncovered?.length||e.issues?.length),short=versions.slice(0,3).join(' / ')+(versions.length>3?' 等 '+versions.length+' 个候选':'');
 return {text:(partial?'部分素材：':'')+short,detail:versions.join(' / '),status:partial?'partial':versions.length===1?'identified':'candidates'};
}
function resultRecords(listing){
 const sources=forest(listing.sources||[]).rows(),bySource=new Map(sources.map(s=>[s.id,s])),required=new Set(),results=listing.results||[],token=(kind,id)=>JSON.stringify([kind,id]);
 for(const result of results){if(!bySource.has(result.sourceId))throw Error('panel-result-source-missing');let source=bySource.get(result.sourceId);while(source){required.add(source.id);source=source.parentId===null?null:bySource.get(source.parentId);}}
 return [...sources.filter(s=>required.has(s.id)).map(s=>({id:token('source',s.id),parentId:s.parentId===null?null:token('source',s.parentId),name:s.name,container:true,recordType:'result-group',sourceId:s.id})),...results.map(r=>({id:token('result',r.id),parentId:token('source',r.sourceId),name:bySource.get(r.sourceId).name,container:false,recordType:'result',resultId:r.id,result:r}))];
}
function orderResults(ids,previous=[]){
 if(!Array.isArray(ids)||ids.some(id=>typeof id!=='string'||!id)||new Set(ids).size!==ids.length||!Array.isArray(previous))throw Error('panel-priority-invalid');
 return [...new Set(previous.filter(id=>ids.includes(id))),...ids.filter(id=>!previous.includes(id))];
}
function moveResult(order,id,delta){
 const next=orderResults(order);if(![-1,1].includes(delta)||!next.includes(id))throw Error('panel-priority-move-invalid');const from=next.indexOf(id),to=from+delta;
 if(to>=0&&to<next.length){next.splice(from,1);next.splice(to,0,id);}return next;
}
function canSubmit(results,intent='apply'){
 return Array.isArray(results)&&results.length>0&&results.every(r=>!r.stale)&&results.some(r=>(intent==='export'?r.exportAdmission:r.admission)?.status==='allowed');
}
return {forest,versionLabel,resultRecords,orderResults,moveResult,canSubmit};
});
