/* Game-themed ABC panel. A source, a result and permission to apply are separate facts. */
(() => {
'use strict';
const sessions=new WeakMap(),M=window.DBMPanelState;
const node=(tag,text,attrs={})=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;for(const[k,v]of Object.entries(attrs))e.setAttribute(k,v);if(tag==='button')e.classList.add('macro-button');return e;};
function state(api){if(!sessions.has(api))sessions.set(api,{listing:{sources:[],results:[]},sourceSelected:new Set(),resultSelected:new Set(),sourceCollapsed:new Set(),resultCollapsed:new Set(),allowPartial:false,conflictPolicy:'reject',resultOrder:[],bytes:0,message:'扫描已加载美化，或导入 img 文件夹 / ZIP。',controller:null,profile:null});return sessions.get(api);}
function styles(){if(document.getElementById('dbm-workspace-layout'))return;const e=node('style',undefined,{id:'dbm-workspace-layout'});e.textContent=`
#customOverlay[data-overlay="dol-beauty-adapter"],
#customOverlay[data-overlay="dol-beauty-adapter"] *{animation:none!important;transition-duration:0s!important}
#customOverlay[data-overlay="dol-beauty-adapter"] #overlayTabs{display:flex;flex:0 0 auto;box-sizing:border-box;width:calc(100% + var(--dbm-extra,0px));margin-right:calc(0px - var(--dbm-extra,0px));padding-right:36px;border-bottom:1px solid var(--150,#777)}
#customOverlay[data-overlay="dol-beauty-adapter"] #overlayTabs button{min-width:min(150px,42%);padding-inline:.65em}
.dbm-panel-root [hidden]{display:none!important}
.dbm-panel-root{container-type:inline-size;min-width:0}
.dbm-panel-root .settingsGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1em}
.dbm-panel-root .settingsHeader.options{grid-column:1/-1;color:#efc575;border-bottom:1px solid var(--150,#777);padding:.4em 0;margin:0;font-size:1.15em}
.dbm-panel-root .dbm-card{display:block;min-width:0;padding:1em;border:1px solid var(--150,#777);background:var(--800,#222);box-sizing:border-box}
.dbm-panel-root .settingsToggleItemWide{grid-column:1/-1}
.dbm-panel-root .dbm-card p{margin:.4em 0 .9em}
.dbm-panel-root button[data-armed]{color:#ffdbac;background:#722626;border-color:#ffb880}
.dbm-panel-root .dbm-export{display:grid;gap:2px}.dbm-panel-root .dbm-export select{width:100%}
.dbm-panel-root .dbm-panel-meta{margin:0}.dbm-panel-root .dbm-panel-note,.dbm-panel-root .dbm-version{font-size:.9em}.dbm-panel-root .dbm-panel-note{margin:.25em 0 1em;color:#ccc}
.dbm-panel-root .dbm-column,.dbm-panel-root .dbm-actions{border:1px solid var(--150,#777);background:var(--800,#222);padding:.8em;box-sizing:border-box}
.dbm-panel-root h3.settingsHeader{font-size:1.1em;color:#efc575;padding:0;border:none}
.dbm-panel-root .dbm-column-heading button{width:100%;margin:0}
.dbm-panel-root .dbm-actions button{width:100%;margin:0;text-wrap:balance}
.dbm-panel-root .dbm-card button{width:auto;max-width:100%;box-sizing:border-box;white-space:normal}
.dbm-panel-root .dbm-tree-row{border-color:var(--600,#555)}
.dbm-panel-root .dbm-status{white-space:nowrap;text-overflow:ellipsis;overflow:hidden;border-top:1px solid var(--150,#777);padding:.6em 0}
.dbm-panel-root .dbm-abc{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:1em;align-items:start}.dbm-panel-root .dbm-column{min-width:0;border:1px solid currentColor;padding:.6em;box-sizing:border-box}
.dbm-panel-root .dbm-column-heading{display:flex;align-items:center;justify-content:space-between;gap:.5em;flex-wrap:wrap}.dbm-panel-root .dbm-column-heading h3{margin:.2em 0}.dbm-panel-root .dbm-column-heading button{max-width:100%;box-sizing:border-box}.dbm-panel-root .dbm-tree{list-style:none;margin:.5em 0;padding:0;max-height:46vh;overflow:auto}.dbm-panel-root .dbm-tree-row{display:flex;align-items:center;gap:.4em;padding:.35em .1em;border-bottom:1px solid currentColor;min-width:0}.dbm-panel-root .dbm-tree-label{flex:1;min-width:0;overflow-wrap:anywhere}.dbm-panel-root .dbm-tree-name,.dbm-panel-root .dbm-version{display:block}.dbm-panel-root .dbm-tree input{flex:none}.dbm-panel-root .dbm-tree .dbm-expand{flex:none;width:auto;min-width:2em;max-width:3em;box-sizing:border-box}
.dbm-panel-root .dbm-actions{display:flex;flex-direction:column;gap:.5em;max-width:16em}.dbm-panel-root .dbm-actions h3{margin:.2em 0}.dbm-panel-root .dbm-actions button,.dbm-panel-root .dbm-actions select{max-width:100%;white-space:normal;box-sizing:border-box}.dbm-panel-root .dbm-imports{display:flex;flex-direction:column;gap:.5em}.dbm-panel-root .dbm-imports input{width:100%;max-width:100%;box-sizing:border-box;font:inherit}.dbm-panel-root .dbm-status{min-height:1.5em;overflow-wrap:anywhere}.dbm-panel-root .dbm-empty{padding:.5em 0}.dbm-panel-root .dbm-tree-label:focus-within{outline:1px solid currentColor}
.dbm-panel-root .dbm-left-stack{min-width:0}
.dbm-panel-root .dbm-imports{margin-top:.8em;min-width:0}
.dbm-panel-root .dbm-imports label{min-width:0}
@container (max-width:690px){
 .dbm-panel-root .settingsGrid,.dbm-panel-root .dbm-abc{grid-template-columns:minmax(0,1fr)}
 .dbm-panel-root .dbm-left-stack{display:contents}
 .dbm-panel-root .dbm-imports{order:4;margin-top:0}
 .dbm-panel-root .dbm-actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(8em,1fr));max-width:none}
 .dbm-panel-root .dbm-actions h3{grid-column:1/-1}
 .dbm-panel-root .dbm-tree{max-height:35vh}
}
@media (max-width:780px),(pointer:coarse) and (orientation:portrait){
 #customOverlayContainer[data-dba-mobile],#customOverlay[data-overlay="dol-beauty-adapter"]{
  box-sizing:border-box!important;min-width:0!important;max-width:100%!important;width:100%!important;left:0!important;right:0!important;margin-inline:0!important;transform:none!important;
 }
 #customOverlay[data-overlay="dol-beauty-adapter"]{max-height:100%!important;overflow-x:hidden!important;-webkit-text-size-adjust:100%}
 #customOverlay[data-overlay="dol-beauty-adapter"] :is(#customOverlayTitle,#customOverlayContent){min-width:0!important;max-width:100%!important;box-sizing:border-box!important}
 #customOverlay[data-overlay="dol-beauty-adapter"] #overlayTabs button{flex:1;min-width:0!important;white-space:normal;padding-inline:2px}
 .dbm-panel-root .dbm-actions,.dbm-panel-root .dbm-column{padding:.45em}
 .dbm-panel-root .dbm-abc,.dbm-panel-root .settingsGrid{grid-template-columns:minmax(0,1fr)}
 .dbm-panel-root .dbm-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));max-width:none}
 .dbm-panel-root .dbm-actions h3,.dbm-panel-root .dbm-choices{grid-column:1/-1}
 .dbm-panel-root .dbm-status{white-space:normal;overflow:visible}
 .dbm-panel-root .dbm-left-stack{display:block}
 .dbm-panel-root .dbm-imports{margin-top:.5em}
}
.dbm-panel-root .dbm-actions>*,.dbm-panel-root :is(button,select,input[type=file],label){min-width:0;max-width:100%;box-sizing:border-box;overflow-wrap:anywhere}
.dbm-panel-root .dbm-choices{display:grid;gap:.35em;color:#efc575}
`;document.head.append(e);}
function safe(fn){
 return (...args)=>{try{const result=fn(...args);result?.catch?.(err=>console.error('[DoLBeautyAdapter]',err));}catch(err){console.error('[DoLBeautyAdapter]',err);}};
}
const overlayKey='dol-beauty-adapter';
function tips(panel){
 const tip=node('div',undefined,{id:'dbm-tip',role:'tooltip'});
 tip.hidden=true;
 tip.style.cssText='position:fixed;z-index:2000;pointer-events:none;box-sizing:border-box;max-width:min(16em,calc(100vw - 16px));max-height:calc(100vh - 16px);overflow:hidden;padding:.6em .8em;background:#191919;color:#fff;border:1px solid #ccc;box-shadow:0 4px 16px #0009;line-height:1.5';
 document.body.append(tip);
 let timer,target,x,y;
 const hide=()=>{clearTimeout(timer);target=null;tip.hidden=true;};
 function place(){
  // Mouse coordinates and DOMRects are viewport pixels, even under a theme's CSS zoom.
  const zoom=tip.currentCSSZoom||1;
  const rect=tip.getBoundingClientRect();
  const p=M.tipPosition(x,y,rect.width,rect.height,innerWidth,innerHeight);
  tip.style.left=p.left/zoom+'px';tip.style.top=p.top/zoom+'px';
 }
 function track(e){
  const next=e.target.closest('[data-tip]');
  if(!next)return hide();
  if(e.type==='focusin'){
   if(!next.matches(':focus-visible'))return;
   const r=next.getBoundingClientRect();x=r.right;y=r.bottom;
  }else{x=e.clientX;y=e.clientY;}
  if(target===next){if(!tip.hidden)place();return;}
  hide();target=next;
  timer=setTimeout(safe(()=>{
   if(!target?.getClientRects().length)return hide();
   tip.textContent=target.dataset.tip;tip.hidden=false;
   const zoom=tip.currentCSSZoom||1;
   tip.style.maxWidth='min(16em,'+(innerWidth-16)/zoom+'px)';
   tip.style.maxHeight=(innerHeight-16)/zoom+'px';
   place();
  }),500);
 }
 for(const event of ['mouseover','pointermove','focusin'])panel.addEventListener(event,safe(track));
 panel.addEventListener('mouseout',safe(e=>{if(!target?.contains(e.relatedTarget))hide();}));
 for(const event of ['pointerleave','focusout','click','pointerdown'])panel.addEventListener(event,hide,event!=='pointerleave');
 for(const event of ['scroll','resize','blur'])window.addEventListener(event,hide,true);
 return hide;
}
function attachPanel(s,main,settings){
 const panel=s.panel,tabs=node('div',undefined,{id:'overlayTabs',class:'tab',role:'tablist'});
 const buttons=['美化适配管理器','设置与数据'].map((title,i)=>{
  const b=node('button',title,{type:'button',class:'link-internal macro-button',role:'tab'});
  b.onclick=safe(()=>s.tab(i));return b;
 });
 tabs.append(...buttons);panel.append(main,settings);s.hideTip=tips(panel);
 const cross=node('div',undefined,{class:'customOverlayClose',role:'button',tabindex:'0','aria-label':'关闭美化适配管理器'});
 const reset=()=>{if(s.choices)s.choices.hidden=true;s.disarm();s.hideTip();};
 s.tab=i=>{
  reset();
  buttons.forEach((b,j)=>{
   b.setAttribute('aria-selected',String(i===j));
   for(const cls of ['selected','tab-selected'])b.classList.toggle(cls,i===j);
  });
  main.hidden=i!==0;settings.hidden=i!==1;
  if(panel.parentElement)panel.parentElement.scrollTop=0;
 };
 let overlay,container,fallback,autoStowed=false;
 const barAPI=()=>window.SugarCube?.UIBar||window.UIBar||window.SugarCube?.UI;
 function restoreBar(){
  if(autoStowed){autoStowed=false;barAPI()?.unstow?.(true);}
 }
 const owns=()=>overlay?.dataset.overlay===overlayKey;
 const opened=()=>owns()&&!overlay.classList.contains('hidden')&&!container.classList.contains('hidden')&&overlay.contains(panel);
 // Some themes reserve an extra gutter inside the title. Extend only our tab strip.
 const fit=safe(()=>{
  if(!tabs.isConnected||!owns())return;
  const bar=document.getElementById('ui-bar');
  if(window.matchMedia?.('(max-width:780px), (pointer:coarse) and (orientation:portrait)').matches){
   if(bar&&!bar.classList.contains('stowed')&&bar.getBoundingClientRect().right>overlay.getBoundingClientRect().left+40&&barAPI()?.stow){
    barAPI().stow(true);autoStowed=true;
   }
  }else restoreBar();
  const css=getComputedStyle(tabs.parentElement);
  tabs.style.setProperty('--dbm-extra',Math.max(0,parseFloat(css.paddingRight)-parseFloat(css.paddingLeft))+'px');
 });
 const size=typeof ResizeObserver==='function'?new ResizeObserver(fit):null;
 const release=()=>{
  size?.disconnect();window.removeEventListener?.("resize",fit);restoreBar();
  watcher.disconnect();reset();
  // Remove only our own nodes, even when a native widget has already replaced them.
  tabs.remove();cross.remove();panel.remove();
  container?.removeAttribute?.('data-dba-mobile');if(owns())delete overlay.dataset.overlay;
 };
 const watcher=new MutationObserver(safe(()=>{if(!opened())release();}));
 s.close=safe(()=>{
  if(fallback?.isConnected){fallback.remove();reset();return;}
  if(!owns())return;
  try{window.closeOverlay?.();}finally{
   if(owns()){
    overlay.classList.add('hidden');container.classList.add('hidden');
    if(window.T?.currentOverlay===overlayKey)delete window.T.currentOverlay;
   }
   release();
  }
 });
 cross.onclick=s.close;
 cross.onkeydown=safe(e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();s.close();}});
 window.jQuery?.(document).on(':oncloseoverlay :passagestart',safe(()=>{
  if(panel.isConnected||owns())release();
 }));
 window.jQuery?.(document).on(':dialogopening',s.close);
 s.toggle=()=>{
  if(opened()||fallback?.isConnected){s.close();return false;}
  overlay=document.getElementById('customOverlay');
  if(!overlay){
   fallback=node('section');fallback.append(tabs,cross,panel);document.body.append(fallback);
  }else{
   container=document.getElementById('customOverlayContainer');
   if(!container.classList.contains('hidden')&&!overlay.classList.contains('hidden'))window.closeOverlay?.();
   const title=overlay.querySelector('#customOverlayTitle'),content=overlay.querySelector('#customOverlayContent');
   overlay.dataset.overlay=overlayKey;container.setAttribute('data-dba-mobile','');
   if(window.T)window.T.currentOverlay=overlayKey;
   title.replaceChildren(tabs,cross);content.replaceChildren(panel);
   container.classList.remove('hidden');overlay.classList.remove('hidden');
   fit();window.addEventListener("resize",fit);size?.observe(title);
   watcher.observe(overlay,{attributes:true,attributeFilter:['class','data-overlay']});
   watcher.observe(container,{attributes:true,attributeFilter:['class']});
   watcher.observe(content,{childList:true});
  }
  s.tab(0);return true;
 };
}
function treePanel(s,kind,records,title){
 const section=node('section',undefined,{class:'dbm-column','data-panel':kind,'aria-label':title}),heading=node('div',undefined,{class:'dbm-column-heading'}),label=node('label'),all=node('input',undefined,{type:'checkbox','aria-label':'全选'+title}),list=node('ul',undefined,{class:'dbm-tree',role:'tree','aria-label':title});
 label.append(all,node('span','全选'));heading.append(node('h3',title,{class:'settingsHeader'}),label);section.append(heading,list);return {section,heading,all,list,kind};
}
function currentTrees(s){s.sourceTree=M.forest(M.sourceRecords(s.listing.sources.filter(row=>{
 if(s.inv?.hidden.has('s:'+row.id))return false;
 const loaded=['sideload','runtime','bsa'].includes(row.kind);
 if(!loaded)return true;
 if(s.scanned&&!s.scanned.has(row.id)&&!s.inv?.lib.data.bindings.some(b=>b.name===row.revision.metadata.modName))return false;
 const meta=row.revision?.metadata;
 return s.includeScripts.checked||(!DBMSources.scripted(meta?.nonImageDependencies||[])&&!/^(ModI18N|DoLSims|ModHub|maplebirch)$/i.test(meta?.modName||row.name));
}).map(r=>s.inv?.hidden.has("s:"+r.parentId)?{...r,parentId:null}:r)));s.resultTree=M.forest(M.resultRecords(s.listing));s.sourceSelected=s.sourceTree.clean(s.sourceSelected);s.resultSelected=s.resultTree.clean(s.resultSelected);}
function selectedResults(s){const selected=s.resultSelected;return s.resultTree.rows().filter(r=>r.recordType==='result'&&selected.has(r.id)).map(r=>r.result);}
function compositionOptions(s){return s.conflictPolicy==='prefer-priority'?{conflictPolicy:s.conflictPolicy,priority:[...s.resultOrder]}:{};}
function renderPriority(s){
 const results=selectedResults(s);s.resultOrder=M.orderResults(results.map(r=>r.id),s.resultOrder);s.priorityBox.hidden=results.length<2;s.priorityPolicy.value=s.conflictPolicy;s.priorityPolicy.disabled=!!s.controller;s.priorityList.replaceChildren();
 if(s.conflictPolicy!=='prefer-priority')return;
 for(const [index,id]of s.resultOrder.entries()){
  const r=results.find(r=>r.id===id),source=s.listing.sources.find(x=>x.id===r.sourceId),li=node('li',source?.name||id,{'data-priority-result':id});
  for(const [delta,label]of [[-1,'上移'],[1,'下移']]){const button=node('button',label,{type:'button','data-priority-move':String(delta),'aria-label':label+' '+(source?.name||id)});button.disabled=!!s.controller||(delta===-1?index===0:index===s.resultOrder.length-1);button.onclick=safe(()=>{if(!s.controller){s.resultOrder=M.moveResult(s.resultOrder,id,delta);render(s.api,s);}});li.append(button);}s.priorityList.append(li);
 }
}
function resultTitle(r){if(r.stale)return '来源已变化，需重新生成结果';if(r.admission?.status==='allowed')return r.admission.compatibility==='compatible'?'可应用，已有兼容证据':'可应用，兼容性待验证';if(r.exportAdmission?.status==='allowed')return '可导出；无可直接交付的图片，请查看报告';return '操作未就绪，请查看具体原因';}
function renderTree(api,s,pane){
 const source=pane.kind==='source',tree=source?s.sourceTree:s.resultTree,selected=source?s.sourceSelected:s.resultSelected,collapsed=source?s.sourceCollapsed:s.resultCollapsed,scroll=pane.list.scrollTop;pane.list.replaceChildren();
 const all=tree.selection(null,selected);pane.all.checked=all.checked;pane.all.indeterminate=all.indeterminate;pane.all.disabled=all.disabled||!!s.controller;
 for(const row of tree.rows(collapsed)){
  const li=node('li',undefined,{class:'dbm-tree-row',role:'treeitem','aria-level':String(row.depth+1),'data-record':row.id}),label=node('label',undefined,{class:'dbm-tree-label'}),check=node('input',undefined,{type:'checkbox','aria-label':'选择 '+row.name,'data-record':row.id,'data-selection':pane.kind}),value=tree.selection(row.id,selected);
  li.style.paddingInlineStart=(row.depth*1.1)+'em';check.checked=value.checked;check.indeterminate=value.indeterminate;check.disabled=value.disabled||!!s.controller;check.onchange=safe(()=>{s[source?'sourceSelected':'resultSelected']=tree.toggle(row.id,selected,check.checked);render(api,s);});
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
   if(row.revision?.metadata?.clothingOnly){
    const count=row.revision.manifest.length,extra=row.revision.metadata.archiveOnly?.length||0;
    badge.textContent='纯服装类美化包 · '+count+' 张图片'+(extra?'（含 '+extra+' 张未声明）':'');
    badge.style.color='#63e6e6';
   }
   label.append(caption,badge);
  }else if(row.recordType==='result'){
   const r=row.result,version=node('strong','已适配版本：'+r.targetVersion,{class:'dbm-version'});
   version.style.color='#94f5aa';
   label.append(caption,version,node('span','已转换/映射 '+(r.report.covered?.length||0)+' 项，原样保留 '+(r.report.uncovered?.length||0)+' 项 · '+resultTitle(r),{class:'dbm-version'}));
  }else label.append(caption);
  const info=s.inv?.rows.get(source?'s:'+row.id:'r:'+row.resultId);
  if(info){
   const state=node('strong',info.status,{class:'dbm-version','data-state':info.status});
   state.style.color=info.status.includes('等待')?'#ffd170':info.status.includes('失败')?'#ff908b':info.enabled?'#94f5aa':'#ccc';
   label.append(state);
  }
  check.id='dbm-'+pane.kind+'-selection-'+pane.list.children.length;label.htmlFor=check.id;li.append(check,label);
  if(row.hasChildren){const expand=node('button',row.expanded?'▾':'▸',{type:'button',class:'dbm-expand','aria-label':(row.expanded?'收起 ':'展开 ')+row.name,'aria-expanded':String(row.expanded)});expand.onclick=safe(()=>{collapsed.has(row.id)?collapsed.delete(row.id):collapsed.add(row.id);render(api,s);});li.setAttribute('aria-expanded',String(row.expanded));li.append(expand);}
  pane.list.append(li);
 }
 if(!pane.list.children.length)pane.list.append(node('li',source?'扫描或导入后在这里选择美化。':'适配生成的独立结果显示在这里。',{class:'dbm-empty'}));pane.list.scrollTop=scroll;
}
function render(api,s){
 if(!s.panel)return;currentTrees(s);const active=document.activeElement,key=active?.dataset?.record,kind=active?.dataset?.selection;
 if(s.choices)s.choices.hidden=true;renderTree(api,s,s.left);renderTree(api,s,s.right);renderPriority(s);s.status.textContent=s.message;s.meta.textContent='当前游戏版本：'+(s.identity?.gameVersion||s.hostVersion||'待识别')+' · 美化适配管理器：'+api.version;
 for(const e of s.panel.querySelectorAll('[data-operation],input[type=file]'))e.disabled=!!s.controller&&e.dataset.operation!=='cancel';
 const results=selectedResults(s),allowed=M.canSubmit(results);
 s.apply.disabled=s.disable.disabled=s.remove.disabled=!!s.controller||(!s.sourceSelected.size&&!results.length);s.export.disabled=!!s.controller||(!s.sourceSelected.size&&!M.canSubmit(results,'export'))||typeof api.exportWorkspaceResults!=='function';s.repair.disabled=!!s.controller||!s.sourceSelected.size;
 s.apply.title=s.apply.disabled?'请先在任一侧勾选项目':'';s.export.title=s.export.disabled?'请选择左侧原件或右侧结果，或查看操作报告':'';s.restore.disabled=!!s.controller||!api.inspect().workspaceManaged;s.cancel.disabled=!s.controller;
 if(key&&kind)for(const e of s.panel.querySelectorAll('input[data-record]'))if(e.dataset.record===key&&e.dataset.selection===kind){e.focus({preventScroll:true});break;}
 s.status.title=s.message;s.includeScripts.disabled=!!s.controller;
 s.usage.textContent='已保存 '+s.listing.sources.filter(r=>!r.container).length+' 个来源、'+s.listing.results.length+' 份结果，图片数据约 '+(s.bytes/1048576).toFixed(2)+' MB。';
 s.notice.textContent=s.message;

}
async function refresh(api,s){s.listing=typeof api.workspaceListing==='function'?await api.workspaceListing({allowPartial:s.allowPartial===true}):await api.workspace().list();
 if(api.library){
  s.inv=await api.library.inventory(s.listing);
  s.listing.results=s.listing.results.filter(r=>!s.inv.hidden.has('r:'+r.id));
  const trash=s.inv.lib.data.trash;
  s.bin.replaceChildren(node('summary','误删备份（'+trash.length+' 项 · 逻辑大小 '+(trash.reduce((n,t)=>n+t.size,0)/1048576).toFixed(2)+' MB）'));
  for(const t of trash){
   const item=node('p',t.name+' · '+new Date(t.time).toLocaleString()+' ');
   const button=node('button','恢复',{type:'button','data-operation':'recover'});
   button.onclick=safe(()=>busy(api,s,async()=>{await api.library.restore(t.key);s.message='已恢复至列表，未自动启用。';}));
   item.append(button);s.bin.append(item);
  }
  s.history.textContent=(api.migration||[]).join(' · ');
 }
 const sizes=new Map();
 for(const item of [...s.listing.sources,...s.listing.results])
  for(const a of item.revision?.manifest||item.manifest||[])sizes.set(a.hash,a.bytes);
 s.loaded=true;s.bytes=[...sizes.values()].reduce((sum,n)=>sum+n,0);
 try{s.profile=await DBMProfiles.match();}catch{s.profile=null;}try{s.identity=typeof DBMProfiles.identify==='function'?await DBMProfiles.identify():null;}catch{s.identity=null;}s.hostVersion=typeof StartConfig!=='undefined'&&typeof StartConfig.version==='string'?StartConfig.version:null;render(api,s);}
async function busy(api,s,operation){
 if(s.controller)return;const controller=new AbortController();s.controller=controller;
 try{render(api,s);await api.ready;await operation(controller.signal);}catch(e){if(e.receipt){s.lastReceipt=e.receipt;s.message='导出未完成：目录 '+e.receipt.directory+'，已写入 '+e.receipt.filesWritten.length+' 个文件。请查看报告。';}else if(e.code==='workspace-output-conflict'){s.lastReceipt={status:'blocked',code:e.code,details:e.details};s.message='组合中有不同图片占用同一路径：'+e.details.path+'。请在冲突处理处选择并调整优先顺序。';}else s.message=e.name==='AbortError'?'已取消；此前保存的独立来源或结果仍保留。':'未完成：'+e.message;}
 finally{try{await refresh(api,s);}catch(e){s.message='无法读取美化工作区：'+e.message;}finally{s.controller=null;render(api,s);}}
}
function progress(s,p){s.message=p.path?'读取：'+p.path:p.phase==='read'?'正在读取素材…':'正在生成独立结果…';s.status.textContent=s.message;}
async function download(bytes,name,mime){
 const blob=new Blob([bytes],{type:mime}),bridge=window.cordova?.plugins?.saveDialog;
 if(typeof bridge?.saveFile==='function'){
  try{
   const uri=await bridge.saveFile(blob,name);
   return '系统已保存 '+name+' · '+(typeof uri==='string'&&uri?uri:'位置由系统文件选择器指定');
  }catch(e){throw Error('系统保存未完成（取消或失败）：'+(e?.message||e||name));}
 }
 if(window.cordova||/;\s*wv\)/.test(navigator.userAgent)){
  throw Error('当前 APK 未提供可用的系统保存接口。请等待游戏加载完成后重试，或在浏览器中导出。');
 }
 const url=URL.createObjectURL(blob),a=node('a',undefined,{href:url,download:name});
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
 return '已请求下载 '+name+'，请在浏览器下载记录中确认。';
}
function chooseExport(api,s){
 const sources=[...s.sourceSelected],results=selectedResults(s).map(r=>r.id),format=s.format.value;
 const choices=s.choices;
 function prompt(title,items){
  choices.replaceChildren(node('strong',title));
  for(const [text,fn] of [...items,['取消',()=>{}]]){
   const b=node('button',text,{type:'button'});
   b.onclick=safe(()=>{choices.hidden=true;return fn();});choices.append(b);
  }
  choices.hidden=false;
 }
 function run(left,ids,split){
  const groups=split?ids.map(id=>[id]):[ids];
  const picked=format==='img'&&!window.cordova&&typeof window.showDirectoryPicker==='function'?window.showDirectoryPicker({mode:'readwrite'}):null;
  return busy(api,s,async signal=>{
   const directoryHandle=await picked,receipts=[];
   s.lastReceipt={format,split,receipts};
   for(const group of groups){
    if(signal.aborted)throw new DOMException('已取消','AbortError');
    const opts={format,signal,directoryHandle,allowPartial:s.allowPartial,...(!left&&!split?compositionOptions(s):{})};
    const result=left?await api.exportSources(group,opts):await api.exportWorkspaceResults(group,opts);
    if(signal.aborted)throw new DOMException('已取消','AbortError');
    s.status.textContent='请选择保存位置 · '+(receipts.length+1)+'/'+groups.length;
    let message;
    try{message=result.bytes?await download(result.bytes,result.name,result.mime||'application/zip'):'已写入目录：'+result.directory;}
    catch(e){throw Error('此前已处理 '+receipts.length+' 包。'+e.message);}
    receipts.push({...result,bytes:result.bytes?.length,message});
   }
   s.message=receipts.map(x=>x.message+(x.unprocessed?.length?'（未交付 '+x.unprocessed.length+' 项，详见报告）':'')).join(' · ')+(receipts.some(x=>x.clothing)?' 请勿与同一服装原包重复加载。':'');
  });
 }
 function select(left){
  const ids=left?sources:results;
  if(ids.length>1)return prompt('已勾选 '+ids.length+' 项，如何导出？',[['分别导出多个包',()=>run(left,ids,true)],['合并为一个包',()=>run(left,ids,false)]]);
  return run(left,ids,false);
 }
 if(sources.length&&results.length)return prompt('请选择导出内容',[['左侧原件',()=>select(true)],['右侧适配结果',()=>select(false)]]);
 return select(!!sources.length);
}
function operationButton(api,s,name,text,fn){const button=node('button',text,{type:'button','data-operation':name});button.onclick=safe(()=>busy(api,s,fn));return button;}
function create(api,s){
 styles();s.api=api;
 s.panel=node('section',undefined,{class:'dbm-panel-root','data-dbm-workspace':'','aria-label':'美化适配管理器'});
 const panel=node('div',undefined,{class:'dbm-page',role:'tabpanel'});
 s.meta=node('p',undefined,{class:'dbm-panel-meta'});
 panel.append(s.meta,node('p','两侧均可启用或禁用。含新增服装的包请在启用后保存进度并重启游戏。',{class:'dbm-panel-note'}));
 s.left=treePanel(s,'source',[],'已识别美化');s.right=treePanel(s,'result',[],'已适配美化');const middle=node('section',undefined,{class:'dbm-actions','data-panel':'operations','aria-label':'操作'});middle.append(node('h3','操作',{class:'settingsHeader'}));
 function manage(action,title){
  const button=node('button',title,{type:'button','data-operation':action});
  button.onclick=safe(()=>{
   const keys=[...[...s.sourceSelected].map(id=>'s:'+id),...selectedResults(s).map(r=>'r:'+r.id)];
   const rows=keys.map(k=>s.inv.rows.get(k)),enable=action==='enable';
   const run=()=>busy(api,s,async signal=>{
    const receipt=await api.library.change(action,keys,{signal,switchVersion:true,...compositionOptions(s)});
    s.lastReceipt=receipt;
    s.message=(action==='delete'?'已移入误删备份':enable?'已处理启用':'已处理禁用')+' '+receipt.count+' 项。'+(receipt.restart?'请保存进度后重启游戏，再核对加载状态。':'');
   });
   const switching=enable&&rows.some(row=>[...s.inv.rows.values()].some(x=>x.enabled&&x.key!==row.key&&(x.source.id===row.source.id||row.name&&x.name===row.name)));
   if(!switching&&action!=='delete'&&(enable||!rows.some(r=>r.name)))return run();
   const ok=node('button','确认'+title.slice(0,2),{type:'button'}),cancel=node('button','取消',{type:'button'});
   ok.onclick=safe(run);cancel.onclick=()=>s.choices.hidden=true;
   s.choices.replaceChildren(node('strong',(switching?'将切换同一美化的版本。':action==='delete'?'移入误删备份并禁用所选项。':'将禁用所选项。')+'涉及新增服装时，请先备份进度，检查穿着和衣柜引用。'),ok,cancel);
   s.choices.hidden=false;s.choices.scrollIntoView?.({block:'nearest'});
  });
  return button;
 }
 s.apply=manage('enable','启用已勾选项');s.disable=manage('disable','禁用已勾选项');s.remove=manage('delete','删除已勾选项');
 middle.append(s.apply,s.disable);
 const scan=operationButton(api,s,'scan','手动扫描已加载模组',async signal=>{s.lastReceipt=await api.library.scan({signal,includeScripts:s.includeScripts.checked,onProgress:p=>progress(s,p)});s.scanned=new Set(s.lastReceipt.captured.map(r=>r.sourceId));s.message='扫描结束：保存 '+s.lastReceipt.captured.filter(r=>!r.container).length+' 个来源，未完成 '+s.lastReceipt.failures.length+' 个。';});middle.append(scan);
 s.repair=operationButton(api,s,'repair','适配左侧已勾选项',async signal=>{
  const target=await DBMProfiles.usageTargetVersion();
  const catalogs=(DBMConfig.versionChains||[]).filter(c=>c.versions.includes(target));if(catalogs.length!==1)throw Error('当前目标版本没有唯一可用的转换规则范围');
  const sourceIds=[...s.sourceSelected];s.lastReceipt=await api.workflow().prepareSelected({sourceIds,catalogId:catalogs[0].id,to:target},{signal,onProgress:p=>progress(s,p)});if(s.lastReceipt.results.length&&!s.lastReceipt.failures.length)s.sourceSelected.clear();s.resultSelected=new Set(s.lastReceipt.results.map(r=>JSON.stringify(['result',r.id])));const partial=s.lastReceipt.results.filter(r=>r.report?.status==='partial').length;s.message='已生成 '+s.lastReceipt.results.length+' 份独立结果，其中 '+partial+' 份含原样保留项，另有 '+s.lastReceipt.failures.length+' 项未完成。原样保留项请查看检测报告。';
 });middle.append(s.repair);
 s.priorityBox=node('div',undefined,{'data-composition-controls':''});const priorityLabel=node('label','同路径图片冲突：');s.priorityPolicy=node('select',undefined,{'aria-label':'同路径图片冲突处理','data-composition-policy':''});s.priorityPolicy.append(node('option','停止并报告冲突',{value:'reject'}),node('option','按下方顺序，靠前优先',{value:'prefer-priority'}));s.priorityPolicy.onchange=safe(()=>{if(!s.controller){s.conflictPolicy=s.priorityPolicy.value;render(api,s);}});priorityLabel.append(s.priorityPolicy);s.priorityList=node('ol',undefined,{'aria-label':'组合优先顺序'});s.priorityBox.append(priorityLabel,s.priorityList);
 s.restore=operationButton(api,s,'restore','撤回本次应用',async signal=>{s.lastReceipt=await api.undoWorkspaceResults({signal});s.message=s.lastReceipt.status==='undone-storage-failed'?'已撤销本次覆盖，但清除保存状态失败。':'已撤回本次应用。';});middle.append(s.restore,s.priorityBox);
 s.format=node('select',undefined,{'aria-label':'导出格式'});s.format.append(node('option','img 文件夹 / img ZIP',{value:'img'}),node('option','zipmod',{value:'zipmod'}));s.format.value='zipmod';
 s.export=node('button','将已勾选项导出为',{type:'button','data-operation':'export'});s.choices=node('div',undefined,{class:'dbm-choices',role:'group','aria-live':'polite'});s.choices.hidden=true;
 s.export.onclick=safe(()=>chooseExport(api,s));
 const group=node('div',undefined,{class:'dbm-export'});group.append(s.export,s.format);middle.append(group,s.remove,s.choices);
 s.cancel=node('button','取消当前操作',{type:'button','data-operation':'cancel'});s.cancel.onclick=safe(()=>s.controller?.abort());middle.append(s.cancel);
 const imports=node('div',undefined,{class:'dbm-imports'});
 for(const [kind,label]of [['directory','导入 img 文件夹'],['zip','导入 ZIP / zipmod']]){const wrapper=node('label',label+' '),input=node('input',undefined,{type:'file','aria-label':label});if(kind==='directory'){input.setAttribute('webkitdirectory','');input.multiple=true;}else input.accept='.zip,.mod.zip,.zipmod';input.onchange=safe(()=>{const files=[...input.files];if(!files.length)return;return busy(api,s,async signal=>{s.lastReceipt=kind==='directory'?await api.workflow().importDirectory(files,{name:files[0].webkitRelativePath.split('/')[0],signal,onProgress:p=>progress(s,p)}):await api.workflow().importZip(new Uint8Array(await files[0].arrayBuffer()),{name:files[0].name,signal,onProgress:p=>progress(s,p)});s.sourceSelected=new Set(s.lastReceipt.captured.filter(r=>!r.container).map(r=>r.sourceId));s.message='导入结束：保存 '+s.lastReceipt.captured.filter(r=>!r.container).length+' 个来源，未完成 '+s.lastReceipt.failures.length+' 个；输入原件保持原样。';input.value='';});});wrapper.append(input);imports.append(wrapper);}const leftStack=node('div',undefined,{class:'dbm-left-stack'});
 leftStack.append(s.left.section,imports);
 s.left.all.onchange=safe(()=>{s.sourceSelected=s.sourceTree.all(s.sourceSelected,s.left.all.checked);render(api,s);});s.right.all.onchange=safe(()=>{s.resultSelected=s.resultTree.all(s.resultSelected,s.right.all.checked);render(api,s);});
 const abc=node('div',undefined,{class:'dbm-abc'});abc.append(leftStack,middle,s.right.section);panel.append(abc);s.status=node('p',s.message,{class:'dbm-status',role:'status','aria-live':'polite'});panel.append(s.status);
 const settings=node('div',undefined,{class:'dbm-page settingsGrid',role:'tabpanel'});
 const heading=text=>node('h3',text,{class:'settingsHeader options'});
 const card=wide=>node('div',undefined,{class:'dbm-card '+(wide?'settingsToggleItemWide':'settingsToggleItem')});
 const scanCard=card(true),mixed=node('label');
 s.includeScripts=node('input',undefined,{type:'checkbox','data-scan-mixed':''});
 s.includeScripts.onchange=safe(()=>render(api,s));
 mixed.append(s.includeScripts,' 扫描时包含带脚本的功能/混合模组');
 scanCard.append(mixed,node('p','默认只扫描纯图片美化包，自动过滤汉化与功能模组。勾选后请回到主页手动扫描。'));
 const storage=card(),diagnostics=card();
 s.usage=node('p');s.notice=node('div','',{role:'status',class:'settingsToggleItemWide'});
 const clearName='清理图片缓存';
 const clear=node('button',clearName,{type:'button','data-operation':'clear'});
 let timeout;
 s.disarm=()=>{clearTimeout(timeout);delete clear.dataset.armed;clear.textContent=clearName;};
 clear.onclick=safe(()=>{
  if(!clear.dataset.armed){
   clear.dataset.armed='yes';clear.textContent='确认清理图片缓存并撤回即时覆盖？（再点一次执行）';
   timeout=setTimeout(s.disarm,4000);return;
  }
  s.disarm();
  return busy(api,s,async()=>{
   await api.clearCache();
   s.lastReceipt=null;s.scanned=null;s.loaded=false;s.resultOrder=[];s.sourceCollapsed.clear();s.resultCollapsed.clear();
   s.sourceSelected.clear();s.resultSelected.clear();s.message='已清理图片缓存。美化库和误删备份均保留。';
  });
 });
 storage.append(node('strong','存储与缓存维护'),s.usage,clear);
 const report=node('button','下载检测报告',{type:'button','data-operation':'report'});
 report.onclick=safe(()=>busy(api,s,async()=>{s.message=await download(JSON.stringify({listing:s.listing,target:s.profile,operation:s.lastReceipt||null}),'DoL美化工作区报告.json','application/json');}));
 diagnostics.append(node('strong','诊断与排障'),node('p','报告包含素材路径和处理记录，请检查后再分享。'),report);
 s.bin=node('details',undefined,{class:'dbm-card settingsToggleItemWide'});s.history=node('p');
 settings.append(heading('扫描设置'),scanCard,heading('数据管理'),storage,diagnostics,s.bin,s.history,s.notice);
 attachPanel(s,panel,settings);
 const help={
  scan:'重新检查游戏已加载的模组，把识别到的美化放入左栏。',
  repair:'把左栏选中的美化转成当前游戏版本，放到右栏。暂不改动画面。',
  enable:'启用两侧勾选项。整包注册需重启游戏。',disable:'停止使用选定美化，保留原包。',delete:'移到设置与数据中的误删备份。',
  restore:'撤回最近一次应用，恢复之前的图片组合。',
  export:'保存左侧原件或右侧结果，多选可分包或合并，不会改动原包。',
  cancel:'停止正在进行的操作，已保存的结果会保留。',
  clear:'清理即时覆盖和解码缓存，保留美化库及误删备份。',
  report:'把识别依据和最近一次操作记录下载到本机。'
 };
 for(const b of s.panel.querySelectorAll('[data-operation]'))b.dataset.tip=help[b.dataset.operation];
 for(const label of imports.children)label.dataset.tip='选择本机的'+(label.querySelector('input').multiple?' img 文件夹':' ZIP 或 zipmod')+'，导入后从左栏选择。';
 s.format.dataset.tip='zipmod 可保留服装注册表，img 仅导出图片目录。';
}
function open(api){
 const s=state(api);if(!s.panel)create(api,s);
 if(!s.toggle()||s.controller)return;
 if(api.library||!s.loaded)busy(api,s,async()=>{}).catch(err=>console.error('[DoLBeautyAdapter]',err));
 else render(api,s);
}
window.DBMUI={open,state,refresh};
})();
