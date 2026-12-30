/* Game-themed ABC panel. A source, a result and permission to apply are separate facts. */
(() => {
'use strict';
const sessions=new WeakMap(),M=window.DBMPanelState;
const node=(tag,text,attrs={})=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;for(const[k,v]of Object.entries(attrs))e.setAttribute(k,v);if(tag==='button')e.classList.add('macro-button');return e;};
function state(api){if(!sessions.has(api))sessions.set(api,{listing:{sources:[],results:[]},sourceSelected:new Set(),resultSelected:new Set(),sourceCollapsed:new Set(),resultCollapsed:new Set(),allowPartial:false,conflictPolicy:'reject',resultOrder:[],message:'扫描已加载美化，或导入 img 文件夹 / ZIP。',controller:null,profile:null});return sessions.get(api);}
function styles(){if(document.getElementById('dbm-workspace-layout'))return;const e=node('style',undefined,{id:'dbm-workspace-layout'});e.textContent=`
#customOverlay[data-overlay="dbm"]{max-width:1180px}
#customOverlay[data-overlay="dbm"] #customOverlayContent{padding:0 1em 1em;box-sizing:border-box}
.dbm-export{display:grid;gap:2px}.dbm-export select{width:100%}
.dbm-panel-dialog{width:min(1150px,96vw);max-width:96vw;max-height:90vh;overflow:auto;box-sizing:border-box;background:var(--900,Canvas);color:var(--000,CanvasText);border:1px solid currentColor;font:inherit;line-height:inherit}
.dbm-panel-root{min-width:0}.dbm-panel-header{display:flex;gap:.8em;align-items:start;justify-content:space-between}.dbm-panel-header h2{margin:.2em 0}.dbm-panel-root[data-surface=native] .dbm-panel-close,.dbm-panel-root[data-surface=native] .dbm-panel-header h2{display:none}
.dbm-panel-meta{margin:.3em 0}.dbm-panel-note,.dbm-version{font-size:.9em}.dbm-abc{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:1em;align-items:start}.dbm-column{min-width:0;border:1px solid currentColor;padding:.6em;box-sizing:border-box}
.dbm-column-heading{display:flex;align-items:center;justify-content:space-between;gap:.5em;flex-wrap:wrap}.dbm-column-heading h3{margin:.2em 0}.dbm-column-heading button{max-width:100%;box-sizing:border-box}.dbm-tree{list-style:none;margin:.5em 0;padding:0;max-height:46vh;overflow:auto}.dbm-tree-row{display:flex;align-items:center;gap:.4em;padding:.35em .1em;border-bottom:1px solid currentColor;min-width:0}.dbm-tree-label{flex:1;min-width:0;overflow-wrap:anywhere}.dbm-tree-name,.dbm-version{display:block}.dbm-tree input{flex:none}.dbm-tree .dbm-expand{flex:none;width:auto;min-width:2em;max-width:3em;box-sizing:border-box}
.dbm-actions{display:flex;flex-direction:column;gap:.5em;max-width:14em}.dbm-actions h3{margin:.2em 0}.dbm-actions button,.dbm-actions select{max-width:100%;white-space:normal;box-sizing:border-box}.dbm-imports{display:flex;flex-direction:column;gap:.5em}.dbm-imports input{width:100%;max-width:100%;box-sizing:border-box;font:inherit}.dbm-status{min-height:1.5em;overflow-wrap:anywhere}.dbm-advanced{margin-top:1em}.dbm-advanced pre{white-space:pre-wrap;overflow-wrap:anywhere}.dbm-empty{padding:.5em 0}.dbm-tree-label:focus-within{outline:1px solid currentColor}
@media(max-width:760px){.dbm-abc{grid-template-columns:1fr}.dbm-actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(8em,1fr));max-width:none}.dbm-actions h3{grid-column:1/-1}.dbm-tree{max-height:35vh}}
`;document.head.append(e);}
function surface(api,s){
 if(s.surface?.open()){s.surface.close();return;}
 const panel=s.panel,overlay=document.getElementById('customOverlay');
 if(overlay){
  const title=overlay.querySelector('#customOverlayTitle'),content=overlay.querySelector('#customOverlayContent');
  const visible=()=>!overlay.classList.contains('hidden')&&!overlay.parentElement.classList.contains('hidden');
  if(visible())window.closeOverlay();
  const open=()=>overlay.isConnected&&visible()&&overlay.dataset.overlay==='dbm'&&content.contains(panel);
  const close=()=>{if(open())window.closeOverlay();};
  const cross=node('span',undefined,{class:'customOverlayClose',role:'button',tabindex:'0','aria-label':'关闭美化适配器'});
  cross.onclick=close;cross.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();close();}};
  title.replaceChildren(node('strong','美化适配器'),cross);
  content.replaceChildren(panel);panel.dataset.surface='native';
  if(window.T)window.T.currentOverlay='dbm';
  overlay.dataset.overlay='dbm';
  overlay.classList.remove('hidden');overlay.parentElement.classList.remove('hidden');
  content.scrollTop=0;s.surface={kind:'native',open,close};return;
 }
 let d=s.fallback;if(!d){d=node('dialog',undefined,{id:'dbm-workspace-dialog',class:'dbm-panel-dialog','aria-labelledby':'dbm-workspace-title'});document.body.append(d);s.fallback=d;}
 d.append(panel);panel.dataset.surface='fallback';if(typeof d.showModal!=='function')throw Error('当前浏览器缺少可用的对话框接口');s.surface={kind:'fallback',open:()=>d.open,close:()=>d.close()};if(!d.open)d.showModal();
}
function treePanel(s,kind,records,title){
 const section=node('section',undefined,{class:'dbm-column','data-panel':kind,'aria-label':title}),heading=node('div',undefined,{class:'dbm-column-heading'}),label=node('label'),all=node('input',undefined,{type:'checkbox','aria-label':'全选'+title}),list=node('ul',undefined,{class:'dbm-tree',role:'tree','aria-label':title});
 label.append(all,node('span','全选'));heading.append(node('h3',title,{class:'settingsHeader'}),label);section.append(heading,list);return {section,heading,all,list,kind};
}
function currentTrees(s){s.sourceTree=M.forest(M.sourceRecords(s.listing.sources.filter(row=>{
 const loaded=['sideload','runtime','bsa'].includes(row.kind);
 if(!loaded)return true;
 if(s.scanned)return s.scanned.has(row.id);
 return !DBMSources.scripted(row.revision?.metadata?.nonImageDependencies);
})));s.resultTree=M.forest(M.resultRecords(s.listing));s.sourceSelected=s.sourceTree.clean(s.sourceSelected);s.resultSelected=s.resultTree.clean(s.resultSelected);}
function selectedResults(s){const selected=s.resultSelected;return s.resultTree.rows().filter(r=>r.recordType==='result'&&selected.has(r.id)).map(r=>r.result);}
function compositionOptions(s){return s.conflictPolicy==='prefer-priority'?{conflictPolicy:s.conflictPolicy,priority:[...s.resultOrder]}:{};}
function renderPriority(s){
 const results=selectedResults(s);s.resultOrder=M.orderResults(results.map(r=>r.id),s.resultOrder);s.priorityBox.hidden=results.length<2;s.priorityPolicy.value=s.conflictPolicy;s.priorityPolicy.disabled=!!s.controller;s.priorityList.replaceChildren();
 if(s.conflictPolicy!=='prefer-priority')return;
 for(const [index,id]of s.resultOrder.entries()){
  const r=results.find(r=>r.id===id),source=s.listing.sources.find(x=>x.id===r.sourceId),li=node('li',source?.name||id,{'data-priority-result':id});
  for(const [delta,label]of [[-1,'上移'],[1,'下移']]){const button=node('button',label,{type:'button','data-priority-move':String(delta),'aria-label':label+' '+(source?.name||id)});button.disabled=!!s.controller||(delta===-1?index===0:index===s.resultOrder.length-1);button.onclick=()=>{if(!s.controller){s.resultOrder=M.moveResult(s.resultOrder,id,delta);render(s.api,s);}};li.append(button);}s.priorityList.append(li);
 }
}
function resultTitle(r){if(r.stale)return '来源已变化，需重新生成结果';if(r.admission?.status==='allowed')return r.admission.compatibility==='compatible'?'可应用，已有兼容证据':'可应用，兼容性待验证';if(r.exportAdmission?.status==='allowed')return '可导出；无可直接交付的图片，请查看报告';return '操作未就绪，请查看具体原因';}
function renderTree(api,s,pane){
 const source=pane.kind==='source',tree=source?s.sourceTree:s.resultTree,selected=source?s.sourceSelected:s.resultSelected,collapsed=source?s.sourceCollapsed:s.resultCollapsed,scroll=pane.list.scrollTop;pane.list.replaceChildren();
 const all=tree.selection(null,selected);pane.all.checked=all.checked;pane.all.indeterminate=all.indeterminate;pane.all.disabled=all.disabled||!!s.controller;
 for(const row of tree.rows(collapsed)){
  const li=node('li',undefined,{class:'dbm-tree-row',role:'treeitem','aria-level':String(row.depth+1),'data-record':row.id}),label=node('label',undefined,{class:'dbm-tree-label'}),check=node('input',undefined,{type:'checkbox','aria-label':'选择 '+row.name,'data-record':row.id,'data-selection':pane.kind}),value=tree.selection(row.id,selected);
  li.style.paddingInlineStart=(row.depth*1.1)+'em';check.checked=value.checked;check.indeterminate=value.indeterminate;check.disabled=value.disabled||!!s.controller;check.onchange=()=>{s[source?'sourceSelected':'resultSelected']=tree.toggle(row.id,selected,check.checked);render(api,s);};
  const caption=node('span',row.name,{class:'dbm-tree-name'});if(source){
   const version=M.versionLabel(row),badge=node('span',undefined,{class:'dbm-version',title:version.detail});
   if(!row.container&&version.parts){
    badge.append(version.prefix);
    version.parts.forEach((part,i)=>{
     const piece=node('span',part);
     piece.style.color=['#68e8ee','#ffcc70','#94f5aa','#e5b4ff','#ffadad'][i%5];
     if(version.status==='mixed')piece.style.display='block';
     badge.append(i&&version.status!=='mixed'?' · ':'',piece);
    });
   }else badge.textContent=row.container?'附属包分组':version.text;
   label.append(caption,badge);
  }else if(row.recordType==='result'){
   const r=row.result,version=node('strong','已适配版本：'+r.targetVersion,{class:'dbm-version'});
   version.style.color='#94f5aa';
   label.append(caption,version,node('span','已转换/映射 '+(r.report.covered?.length||0)+' 项，原样保留 '+(r.report.uncovered?.length||0)+' 项 · '+resultTitle(r),{class:'dbm-version'}));
  }else label.append(caption);
  check.id='dbm-'+pane.kind+'-selection-'+pane.list.children.length;label.htmlFor=check.id;li.append(check,label);
  if(row.hasChildren){const expand=node('button',row.expanded?'▾':'▸',{type:'button',class:'dbm-expand','aria-label':(row.expanded?'收起 ':'展开 ')+row.name,'aria-expanded':String(row.expanded)});expand.onclick=()=>{collapsed.has(row.id)?collapsed.delete(row.id):collapsed.add(row.id);render(api,s);};li.setAttribute('aria-expanded',String(row.expanded));li.append(expand);}
  pane.list.append(li);
 }
 if(!pane.list.children.length)pane.list.append(node('li',source?'扫描或导入后在这里选择美化。':'适配生成的独立结果显示在这里。',{class:'dbm-empty'}));pane.list.scrollTop=scroll;
}
function render(api,s){
 if(!s.panel)return;currentTrees(s);const active=document.activeElement,key=active?.dataset?.record,kind=active?.dataset?.selection;
 renderTree(api,s,s.left);renderTree(api,s,s.right);renderPriority(s);s.status.textContent=s.message;s.meta.textContent='当前游戏版本：'+(s.identity?.gameVersion||s.hostVersion||'待识别')+' · 美化适配器：'+api.version;
 for(const e of s.panel.querySelectorAll('[data-operation],input[type=file]'))e.disabled=!!s.controller&&e.dataset.operation!=='cancel';
 const results=selectedResults(s),allowed=M.canSubmit(results);
 s.apply.disabled=!!s.controller||!allowed||typeof api.applyWorkspaceResults!=='function';s.export.disabled=!!s.controller||!M.canSubmit(results,'export')||typeof api.exportWorkspaceResults!=='function';s.repair.disabled=!!s.controller||!s.sourceSelected.size;
 s.apply.title=s.apply.disabled?'所选结果存在操作问题，请查看具体报告':'';s.export.title=s.export.disabled?'请选择可导出的结果，或查看操作报告':'';s.restore.disabled=!!s.controller||!api.inspect().workspaceManaged;s.cancel.disabled=!s.controller;
 if(key&&kind)for(const e of s.panel.querySelectorAll('input[data-record]'))if(e.dataset.record===key&&e.dataset.selection===kind){e.focus({preventScroll:true});break;}
 if(s.details.open)s.detailText.textContent=JSON.stringify({sources:s.listing.sources,results:s.listing.results,operation:s.lastReceipt||null,target:s.profile},null,2);
}
async function refresh(api,s){s.listing=typeof api.workspaceListing==='function'?await api.workspaceListing({allowPartial:s.allowPartial===true}):await api.workspace().list();try{s.profile=await DBMProfiles.match();}catch{s.profile=null;}try{s.identity=typeof DBMProfiles.identify==='function'?await DBMProfiles.identify():null;}catch{s.identity=null;}s.hostVersion=typeof StartConfig!=='undefined'&&typeof StartConfig.version==='string'?StartConfig.version:null;render(api,s);}
async function busy(api,s,operation){
 if(s.controller)return;const controller=new AbortController();s.controller=controller;render(api,s);
 try{await api.ready;await operation(controller.signal);}catch(e){if(e.receipt){s.lastReceipt=e.receipt;s.message='导出未完成：目录 '+e.receipt.directory+'，已写入 '+e.receipt.filesWritten.length+' 个文件。请查看报告。';}else if(e.code==='workspace-output-conflict'){s.lastReceipt={status:'blocked',code:e.code,details:e.details};s.message='组合中有不同图片占用同一路径：'+e.details.path+'。请在冲突处理处选择并调整优先顺序。';}else s.message=e.name==='AbortError'?'已取消；此前保存的独立来源或结果仍保留。':'未完成：'+e.message;}
 finally{try{await refresh(api,s);}catch(e){s.message='无法读取美化工作区：'+e.message;}finally{s.controller=null;render(api,s);}}
}
function progress(s,p){s.message=p.path?'读取：'+p.path:p.phase==='read'?'正在读取素材…':'正在生成独立结果…';s.status.textContent=s.message;}
function download(bytes,name,mime){const url=URL.createObjectURL(new Blob([bytes],{type:mime})),a=node('a',undefined,{href:url,download:name});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
function operationButton(api,s,name,text,fn){const button=node('button',text,{type:'button','data-operation':name});button.onclick=()=>busy(api,s,fn);return button;}
function create(api,s){
 styles();s.api=api;const panel=node('section',undefined,{class:'dbm-panel-root','data-dbm-workspace':''}),header=node('header',undefined,{class:'dbm-panel-header'}),titles=node('div'),close=node('button','关闭',{type:'button',class:'dbm-panel-close','aria-label':'关闭美化适配器'});
 close.onclick=()=>s.surface?.close();titles.append(node('h2','美化适配器',{id:'dbm-workspace-title'}));s.meta=node('p',undefined,{class:'dbm-panel-meta'});titles.append(s.meta,node('p',DBMConfig.authorNote||'备注：原件保留，候选结果与已通过验证的结果分别标注。',{class:'dbm-panel-note'}));header.append(titles,close);panel.append(header);
 s.left=treePanel(s,'source',[],'已识别美化');s.right=treePanel(s,'result',[],'已修复美化');const middle=node('section',undefined,{class:'dbm-actions','data-panel':'operations','aria-label':'操作'});middle.append(node('h3','操作',{class:'settingsHeader'}));
 const scan=operationButton(api,s,'scan','扫描',async signal=>{s.lastReceipt=await api.workflow().captureLoaded({signal,includeScripts:s.includeScripts.checked,onProgress:p=>progress(s,p)});s.scanned=new Set(s.lastReceipt.captured.map(r=>r.sourceId));s.message='扫描结束：保存 '+s.lastReceipt.captured.length+' 个来源，未完成 '+s.lastReceipt.failures.length+' 个。';});s.left.heading.append(scan);
 s.repair=operationButton(api,s,'repair','适配左侧已勾选项',async signal=>{
  const target=await DBMProfiles.usageTargetVersion();
  const catalogs=(DBMConfig.versionChains||[]).filter(c=>c.versions.includes(target));if(catalogs.length!==1)throw Error('当前目标版本没有唯一可用的转换规则范围');
  const sourceIds=[...s.sourceSelected];s.lastReceipt=await api.workflow().prepareSelected({sourceIds,catalogId:catalogs[0].id,to:target},{signal,onProgress:p=>progress(s,p)});s.resultSelected=new Set(s.lastReceipt.results.map(r=>JSON.stringify(['result',r.id])));const partial=s.lastReceipt.results.filter(r=>r.report?.status==='partial').length;s.message='已生成 '+s.lastReceipt.results.length+' 份独立结果，其中 '+partial+' 份含原样保留项，另有 '+s.lastReceipt.failures.length+' 项未完成。未验证素材可使用，具体疑点记录在报告中。';
 });middle.append(s.repair);
 s.apply=operationButton(api,s,'apply','右侧已勾选项应用到游戏',async signal=>{if(typeof api.applyWorkspaceResults!=='function')throw Error('所选结果尚未通过应用验证');const result=await api.applyWorkspaceResults(selectedResults(s).map(r=>r.id),{signal,allowPartial:s.allowPartial===true,...compositionOptions(s)});s.lastReceipt=result;s.message=result.status==='unchanged'?'所选组合已经应用，无需重复提交。':result.persisted===false?'所选组合已在本次游戏生效，但保存失败，重载后需要重新应用。':'所选修复组合已应用并保存。';s.message+=' 按组合优先级覆盖 '+result.items.filter(i=>i.delivery==='overridden').length+' 项。';s.message+=' 实际交付 '+result.assets+' 项图片，'+result.unprocessed.length+' 项未送入图片加载器。';if(result.compatibility!=='compatible')s.message+=' 兼容性待验证，请查看警告记录。';});middle.append(s.apply);
 s.priorityBox=node('div',undefined,{'data-composition-controls':''});const priorityLabel=node('label','同路径图片冲突：');s.priorityPolicy=node('select',undefined,{'aria-label':'同路径图片冲突处理','data-composition-policy':''});s.priorityPolicy.append(node('option','停止并报告冲突',{value:'reject'}),node('option','按下方顺序，靠前优先',{value:'prefer-priority'}));s.priorityPolicy.onchange=()=>{if(!s.controller){s.conflictPolicy=s.priorityPolicy.value;render(api,s);}};priorityLabel.append(s.priorityPolicy);s.priorityList=node('ol',undefined,{'aria-label':'组合优先顺序'});s.priorityBox.append(priorityLabel,s.priorityList);middle.append(s.priorityBox);
 s.restore=operationButton(api,s,'restore','撤回本次应用',async signal=>{s.lastReceipt=await api.undoWorkspaceResults({signal});s.message=s.lastReceipt.status==='undone-storage-failed'?'已撤销本次覆盖，但清除保存状态失败。':'已撤回本次应用。';});middle.append(s.restore);
 s.format=node('select',undefined,{'aria-label':'导出格式'});s.format.append(node('option','img 文件夹 / img ZIP',{value:'img'}),node('option','zipmod',{value:'zipmod'}));s.format.value='zipmod';
 s.export=node('button','导出已勾选项为',{type:'button','data-operation':'export'});s.export.onclick=()=>{
  // Open the picker in the user gesture; awaiting review first would lose activation.
  let picked;try{picked=s.format.value==='img'&&typeof window.showDirectoryPicker==='function'?window.showDirectoryPicker({mode:'readwrite'}):Promise.resolve(undefined);}catch(e){picked=Promise.reject(e);}
  const format=s.format.value,allowPartial=s.allowPartial===true,composition=compositionOptions(s);busy(api,s,async signal=>{const directoryHandle=await picked;const result=await api.exportWorkspaceResults(selectedResults(s).map(r=>r.id),{format,directoryHandle,signal,allowPartial,...composition});s.lastReceipt={...result,bytes:result.bytes?{length:result.bytes.length}:undefined};if(result.bytes)download(result.bytes,result.name,result.mime||'application/zip');s.message=result.delivery==='directory'?'已导出到目录：'+result.directory:result.delivery==='zip-containing-img-directory'?'已导出 img ZIP，解压后得到 img 文件夹。':'已导出独立 zipmod。';s.message+=' 按组合优先级覆盖 '+result.items.filter(i=>i.delivery==='overridden').length+' 项。';s.message+=' 包含 '+result.assets+' 项素材；'+result.unprocessed.length+' 项未交付，具体原因见报告。';if(result.compatibility!=='compatible')s.message+=' 兼容性待验证。';});
 };const group=node('div',undefined,{class:'dbm-export'});group.append(s.export,s.format);middle.append(group);
 s.cancel=node('button','取消当前操作',{type:'button','data-operation':'cancel'});s.cancel.onclick=()=>s.controller?.abort();middle.append(s.cancel);
 const imports=node('div',undefined,{class:'dbm-imports'});imports.append(node('p','支持 img 文件夹、img ZIP、美化包及 ZIPMod 旁加载。',{class:'dbm-panel-note'}));
 for(const [kind,label]of [['directory','导入 img 文件夹'],['zip','导入 ZIP / zipmod']]){const wrapper=node('label',label+' '),input=node('input',undefined,{type:'file','aria-label':label});if(kind==='directory'){input.setAttribute('webkitdirectory','');input.multiple=true;}else input.accept='.zip,.mod.zip,.zipmod';input.onchange=()=>{const files=[...input.files];if(!files.length)return;busy(api,s,async signal=>{s.lastReceipt=kind==='directory'?await api.workflow().importDirectory(files,{name:files[0].webkitRelativePath.split('/')[0],signal,onProgress:p=>progress(s,p)}):await api.workflow().importZip(new Uint8Array(await files[0].arrayBuffer()),{name:files[0].name,signal,onProgress:p=>progress(s,p)});s.sourceSelected=new Set(s.lastReceipt.captured.filter(r=>!r.container).map(r=>r.sourceId));s.message='导入结束：保存 '+s.lastReceipt.captured.length+' 个来源，未完成 '+s.lastReceipt.failures.length+' 个；输入原件保持原样。';input.value='';});};wrapper.append(input);imports.append(wrapper);}s.left.section.append(imports);
 s.left.all.onchange=()=>{s.sourceSelected=s.sourceTree.all(s.sourceSelected,s.left.all.checked);render(api,s);};s.right.all.onchange=()=>{s.resultSelected=s.resultTree.all(s.resultSelected,s.right.all.checked);render(api,s);};
 const abc=node('div',undefined,{class:'dbm-abc'});abc.append(s.left.section,middle,s.right.section);panel.append(abc);s.status=node('p',s.message,{class:'dbm-status',role:'status','aria-live':'polite'});panel.append(s.status);
 const advanced=node('div',undefined,{class:'dbm-advanced'}),legacy=node('button','更多工具',{type:'button','data-operation':'legacy'});legacy.onclick=()=>{s.surface?.close();DBMLegacyUI.open(api);};const report=node('button','下载检测报告',{type:'button'});report.onclick=()=>download(JSON.stringify({listing:s.listing,target:s.profile,operation:s.lastReceipt||null},null,2),'DoL美化工作区报告.json','application/json');advanced.append(legacy,report);
 const settings=node('details'),mixed=node('label');
 s.includeScripts=node('input',undefined,{type:'checkbox','data-scan-mixed':''});
 mixed.append(s.includeScripts,' 扫描时包含带脚本的功能/混合模组');
 settings.append(node('summary','扫描设置'),mixed);advanced.append(settings);
 s.details=node('details');s.detailText=node('pre');s.details.append(node('summary','版本依据与未完成项'),s.detailText);s.details.ontoggle=()=>{if(s.details.open)render(api,s);};advanced.append(s.details);panel.append(advanced);s.panel=panel;return panel;
}
function open(api){const s=state(api);if(!s.panel)create(api,s);render(api,s);surface(api,s);if(!s.loaded){s.loaded=true;busy(api,s,async()=>{s.listing=await api.workspace().list();s.message='选择左侧美化生成结果；右侧可应用或导出。未验证项保留警告，只有明确不兼容项被拦截。';});}}
window.DBMUI={open,state,refresh};
})();
