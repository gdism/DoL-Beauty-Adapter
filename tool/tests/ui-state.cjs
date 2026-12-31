'use strict';
const assert=require('assert/strict'),P=require('../src/ui-state.js');let count=0;
const records=[{id:'parent',parentId:null,name:'same',container:true},{id:'child',parentId:'parent',name:'same'},{id:'grandchild',parentId:'child',name:'detail'},{id:'other',parentId:null,name:'same'}],tree=P.forest(records);
let selected=tree.toggle('parent',new Set(),true);assert.deepEqual([...selected].sort(),['child','grandchild']);assert.equal(tree.selection('parent',selected).checked,true);assert.equal(tree.selection(null,selected).indeterminate,true);assert.equal(selected.has('other'),false);count++;
selected=tree.toggle('grandchild',selected,false);assert.equal(tree.selection('child',selected).indeterminate,true);assert.equal(tree.selection('parent',selected).indeterminate,true);selected=tree.toggle('child',selected,false);assert.equal(selected.size,0);count++;
assert.deepEqual([...tree.all(new Set(),true)].sort(),['child','grandchild','other']);assert.equal(tree.all(selected,false).size,0);assert.deepEqual([...tree.clean(new Set(['parent','unknown','other']))],['other']);count++;
assert.deepEqual(tree.rows(new Set(['parent'])).map(r=>[r.id,r.depth]),[['parent',0],['other',0]]);assert.deepEqual(tree.rows().map(r=>r.depth),[0,1,2,0]);assert.equal(records[0].depth,undefined);count++;
for(const records of [[{id:'a'},{id:'a'}],[{id:'a',parentId:'missing'}],[{id:'a',parentId:'b'},{id:'b',parentId:'a'}],[{id:'a',parentId:'a'}]])assert.throws(()=>P.forest(records));assert.throws(()=>tree.toggle('missing',new Set(),true));assert.throws(()=>tree.toggle('child',new Set(),'true'));count++;
const empty=P.forest([{id:'empty',container:true}]);assert.deepEqual(empty.selection('empty',new Set()),{checked:false,indeterminate:false,disabled:true,selected:0,total:0});assert.equal(P.forest([]).rows().length,0);count++;
const source=identification=>({name:'5.12 best pack',version:'5.12.13',revision:{metadata:{identification}}});
assert.equal(P.versionLabel(source([])).status,'unknown');assert.equal(P.versionLabel(source([{candidates:['current-host'],hostVersionInferred:true}])).status,'unknown');count++;
assert.equal(P.versionLabel(source([{status:'partially-identified',candidates:['old'],uncovered:['img/unknown.png']}])).text,'部分素材：old');assert.equal(P.versionLabel(source([{status:'identified',candidates:['old'],uncovered:[]}])).status,'identified');count++;
assert.equal(P.versionLabel(source([{candidates:['old']},{candidates:['new']}])).status,'multiple-catalog-ranges');assert.equal(P.versionLabel(source([{status:'mixed-or-unsupported',candidates:[]}])).text,'混合或待识别');count++;
const wide=P.versionLabel(source([{candidates:['a','b','c','d'],uncovered:[]}]));assert(wide.text.includes('4 个候选'));assert.equal(wide.detail,'a / b / c / d');const unsafe=P.forest([{id:'__proto__',name:'<script>'}]);assert.equal(unsafe.rows()[0].name,'<script>');count++;
for(const identification of [null,'invalid',[null,1,{},'text']])assert.equal(P.versionLabel(source(identification)).status,'unknown');count++;
const right=P.forest(P.resultRecords({sources:records,results:[{id:'r1',sourceId:'child',targetVersion:'old'},{id:'r2',sourceId:'child',targetVersion:'new'}]})),rightIds=right.toggle(JSON.stringify(['source','child']),new Set(),true);assert.deepEqual([...rightIds].sort(),[JSON.stringify(['result','r1']),JSON.stringify(['result','r2'])]);assert.equal(right.rows()[0].name,'same');assert.equal(right.rows().filter(r=>r.recordType==='result').length,2);assert.throws(()=>P.resultRecords({sources:records,results:[{id:'bad',sourceId:'missing'}]}));count++;
assert.deepEqual(P.orderResults(['a','b','new'],['gone','b','b','a']),['b','a','new']);assert.deepEqual(P.orderResults(['a','b'],[]),['a','b']);assert.deepEqual(P.moveResult(['a','b'],'b',-1),['b','a']);assert.deepEqual(P.moveResult(['a','b'],'a',-1),['a','b']);assert.deepEqual(P.moveResult(['a','b'],'a',1),['b','a']);count++;
for(const ids of [['a','a'],['a',3],null])assert.throws(()=>P.orderResults(ids));for(const delta of [0,2,'1'])assert.throws(()=>P.moveResult(['a','b'],'a',delta));assert.throws(()=>P.moveResult(['a'],'missing',1));count++;
const good={admission:{status:'allowed'},exportAdmission:{status:'allowed'}},failed={admission:{status:'blocked'},exportAdmission:{status:'allowed'}};assert(P.canSubmit([good,failed]));assert(!P.canSubmit([failed]));assert(P.canSubmit([failed],'export'));assert(!P.canSubmit([]));assert(!P.canSubmit([good,{...failed,stale:true}]));count++;
const single=[{id:'a',name:'Artist',container:true},{id:'b',parentId:'a',name:'converted-Artist'}];
const flat=P.sourceRecords(single);
assert.deepEqual(flat.map(r=>[r.id,r.name]),[['b','Artist']]);
const only=P.resultRecords({sources:single,results:[{id:'r',sourceId:'b'}]});
assert.equal(only.length,1);assert.equal(only[0].name,'Artist');assert.equal(only[0].parentId,null);count++;
const label=P.versionLabel({revision:{metadata:{identification:[{files:{total:4,buckets:[{versions:['old'],count:1},{versions:['new'],count:3}]}}]}}});
assert(label.text.includes('25%')&&label.text.includes('75%')&&label.text.includes('跨版混合'));count++;
global.DBMWorkflow=require('../src/workflow.js');
global.DBMConfig={features:{versions:['0.4.5.3','0.5.8.10','0.5.11.9','0.5.12.13'],rows:{
 'a.png':{a:1},'b.png':{a:1,b:2},'c.png':{a:5},'d.png':{a:8},'e.png':{a:15}
}}};
const old={revision:{metadata:{identification:[{candidates:[]}]},manifest:['a.png','b.png','c.png','d.png','e.png','f.png','g.pdn'].map(path=>({path}))}};
const unchanged=structuredClone(old),stages=P.versionLabel(old);
assert.equal(stages.status,'mixed');assert.equal(stages.parts.length,4);
assert.match(stages.parts[0],/及更早：2 个文件/);
assert.match(stages.parts[1],/0.5.11：1 个文件/);
assert.match(stages.parts[2],/0.5.12.13：1 个文件/);
assert.match(stages.parts[3],/未收录：2 个文件/);
assert.deepEqual(old,unchanged);count++;
assert.match(P.versionLabel({revision:{manifest:['a.png','b.png']}}).text,/约 0.5.8.10/);count++;
// Minimal DOM for the panel's mount contract. Real layout is checked by panel-host.
{
 const vm=require('node:vm'),fs=require('node:fs');
 const ui=fs.readFileSync(require.resolve('../src/ui.js'),'utf8');
 assert.doesNotMatch(ui,/dbm-slide|dbm-shell|clip-path|@keyframes|transition\s*:/);
 assert.match(ui,/animation:none!important/);
 class Element{
  constructor(tag,id){
   this.tag=tag;this.id=id;this.children=[];this.dataset={};this.style={};
   this.classList=new Set();this.classList.remove=this.classList.delete;this.classList.contains=this.classList.has;
   this.classList.toggle=(k,on)=>on?this.classList.add(k):this.classList.delete(k);
  }
  setAttribute(k,v){
   if(k==='class')v.split(' ').forEach(c=>this.classList.add(c));
   else if(k==='data-operation')this.dataset.operation=v;
   else this[k]=v;
  }
  addEventListener(){}
  remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(x=>x!==this);this.parentElement=null;}
  append(...items){for(const el of items)if(el instanceof Element){el.remove();this.children.push(el);el.parentElement=this;}}
  replaceChildren(...items){this.children=[];this.append(...items);}
  all(){return this.children.flatMap(e=>[e,...e.all()]);}
  contains(el){return this.all().includes(el);}
  querySelector(k){return this.all().find(e=>e.tag===k||'#'+e.id===k);}
  querySelectorAll(k){assert.equal(k,'[data-operation]');return this.all().filter(e=>e.dataset.operation);}
 }
 const body=new Element('body'),head=new Element('head'),make=id=>new Element('div',id);
 const box=make('customOverlayContainer'),overlay=make('customOverlay'),title=make('customOverlayTitle'),content=make('customOverlayContent');
 body.append(box);box.append(overlay);overlay.append(title,content);
 box.classList.add('hidden');overlay.classList.add('hidden');
 const document={body,head,createElement:t=>new Element(t),getElementById:k=>body.querySelector('#'+k)};
 const window={DBMPanelState:P,addEventListener(){},T:{}};
 vm.runInNewContext(ui,{document,window,console,clearTimeout,MutationObserver:class{observe(){}disconnect(){}}});
 const api={},state=window.DBMUI.state(api);
 state.controller={}; // Only mount the widgets. No disk or game APIs in this test.
 window.DBMUI.open(api);
 assert.equal(overlay.dataset.overlay,'dol-beauty-adapter');
 assert.equal(title.children[0].id,'overlayTabs');assert(title.children[1].classList.has('customOverlayClose'));
 assert(title.children[0].children[0].classList.has('tab-selected'));
 assert(content.contains(state.panel)&&body.children.some(e=>e.id==='dbm-tip'));
 const middle=state.repair.parentElement;
 assert.deepEqual(middle.children.slice(1).map(e=>e===state.choices?'choices':e===state.priorityBox?'priority':e===state.export.parentElement?state.export.textContent:e.textContent),
  ['启用已勾选项','禁用已勾选项','手动扫描已加载模组','适配左侧已勾选项','撤回本次应用','priority','将已勾选项导出为','删除已勾选项','choices','取消当前操作']);
 assert(!state.left.section.all().some(e=>e.type==='file'||e.dataset.operation==='scan'));
 assert.equal(state.left.section.parentElement.children[1].all().filter(e=>e.type==='file').length,2);
 window.DBMUI.open(api);assert(overlay.classList.has('hidden'));assert(!content.contains(state.panel));count++;
}
assert.deepEqual(P.tipPosition(32,50,120,70,800,600),{left:46,top:64});
assert.deepEqual(P.tipPosition(790,595,120,70,800,600),{left:656,top:511});
assert.deepEqual(P.tipPosition(40,35,120,70,136,86),{left:8,top:8});count++;
console.log('PASS '+count+' panel hierarchy, multi-selection and evidence-bounded version label groups');
