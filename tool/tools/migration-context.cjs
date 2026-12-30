/* Source locations only. Never interpret SugarCube expressions as JavaScript. */
'use strict';
const crypto = require('crypto');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const fail = message => { throw Error(message); };
function macros(text) {
 const rows=[]; let i=0;
 while(i<text.length) {
  const comment = text.startsWith('<!--',i)?'-->':text.startsWith('/*',i)?'*/':text.startsWith('/%',i)?'%/':null;
  if(comment) { const end=text.indexOf(comment,i+2); if(end<0)fail('unclosed-migration-comment'); i=end+comment.length; continue; }
  if(!text.startsWith('<<',i)){i++;continue;}
  const start=i; i+=2; let quote=null,escaped=false;
  for(;i<text.length;i++) {
   const c=text[i]; if(quote){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c===quote)quote=null;}
   else if(c==='"'||c==="'"||c==='`')quote=c;
   else if(text.startsWith('>>',i))break;
  }
  if(i>=text.length)fail('unclosed-migration-macro');
  const body=text.slice(start+2,i).trim(),m=/^(\/?[A-Za-z][\w-]*)(?:\s+([\s\S]*))?$/.exec(body);
  if(!m)fail('unsupported-migration-macro-name');
  i+=2;rows.push({name:m[1],args:m[2]||'',start,end:i});
  if(['script','verbatim'].includes(m[1])) {
   const close=new RegExp('<<\\/'+m[1]+'\\s*>>','g');close.lastIndex=i;const end=close.exec(text);
   if(!end)fail('unclosed-migration-raw-block');
   rows.push({name:'/'+m[1],args:'',start:end.index,end:close.lastIndex});i=close.lastIndex;
  }
 }
 return rows;
}
function enclosing(text,offset) {
 if(typeof text!=='string'||!Number.isSafeInteger(offset)||offset<0||offset>=text.length)fail('invalid-migration-offset');
 const tokens=macros(text),stack=[],containers=new Set(['widget','if','for','switch','silently','capture','nobr','script','verbatim','link','button','linkappend','linkprepend','linkreplace','append','prepend','replace','timed','repeat','done']);
 let context=null;
 for(const token of tokens) {
  if(token.name.startsWith('/')) {
   const open=stack.pop();if(!open||open.name!==token.name.slice(1))fail('unbalanced-migration-container');
   open.end=token.end;
  }else if(['elseif','else','case','default'].includes(token.name)) {
   const parent=stack.at(-1);if(!parent||!['if','switch'].includes(parent.name))fail('orphan-migration-branch');
   parent.branches.push(token);
  }else if(containers.has(token.name))stack.push({...token,branches:[]});
  if(token.start===offset)context=stack.slice();
 }
 if(stack.length)fail('unbalanced-migration-container');
 if(!context)fail('migration-offset-not-macro-start');
 const guards=context.filter(t=>t.name==='if');
 if(!guards.length)fail('migration-outer-guard-missing');
 if(context.some(t=>!['widget','if'].includes(t.name)))fail('unsupported-migration-enclosing-container');
 if(guards.some(t=>t.branches.length))fail('migration-branch-needs-independent-analysis');
 const widget=context.find(t=>t.name==='widget'),outer=guards[0],block=text.slice(outer.start,outer.end);
 return {sourceSha256:hash(text),offset,widget:widget?.args||null,guards:guards.map(t=>({expression:t.args,start:t.start,end:t.end})),blockStart:outer.start,blockEnd:outer.end,blockSha256:hash(block),block,scope:'exact enclosing source fragment only; full widget invocation and save-load lifecycle not proven'};
}
module.exports={macros,enclosing};
