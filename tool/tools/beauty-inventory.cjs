/* Read-only inventory; image hashes are integrity data, never compatibility rules. */
'use strict';
const fs=require('fs'),path=require('path');
const {hash,canonical}=require('./rule-audit.cjs');
const VC=require('../src/version-contracts.js'),E=require('../src/engine.js'),PNG=require('../vendor/pngjs/browser.js').PNG;
function caseCollisions(paths){const groups=new Map();for(const p of paths){const k=p.toLowerCase();if(!groups.has(k))groups.set(k,[]);groups.get(k).push(p);}return [...groups.values()].filter(a=>a.length>1);}
function directoryState(dir){return fs.readdirSync(dir,{withFileTypes:true}).map(e=>[e.name,e.isSymbolicLink()?'link':e.isDirectory()?'directory':e.isFile()?'file':'other']).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);}
function scanBeauty(root,{label='imported-beauty'}={}){
 const absolute=path.resolve(root),files=[],directories=[],issues=[],codec=E.pngCodec(PNG);
 if(fs.lstatSync(absolute).isSymbolicLink()||!fs.statSync(absolute).isDirectory())throw Error('beauty-root-must-be-real-directory');
 function visit(dir,parts){
  let entries;try{entries=directoryState(dir);directories.push({path:dir,sha256:hash(canonical(entries))});}catch(e){issues.push({path:parts.join('/'),kind:'directory-unreadable',error:String(e.message)});return;}
  for(const [name,type]of entries){const relative=[...parts,name],filename=path.join(dir,name),assetPath='img/'+relative.join('/');
   if(type==='directory'){visit(filename,relative);continue;}
   if(type!=='file'){issues.push({path:assetPath,kind:'link-or-special-file-not-followed'});continue;}
   try{const bytes=fs.readFileSync(filename),row={path:assetPath,bytes:bytes.length,sha256:hash(bytes),filename,inspection:'non-png',dimensions:null};
    if(bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))){try{row.dimensions=VC.inspectPNG(bytes,codec);row.inspection=row.dimensions.animated?'animated-png':'decoded-png';}catch(e){row.inspection='png-unresolved';row.inspectionError=String(e.message);}}
    else if(/\.png$/i.test(name)){row.inspection='png-unresolved';row.inspectionError='PNG suffix without PNG signature';}
    files.push(row);
   }catch(e){issues.push({path:assetPath,kind:'file-unreadable',error:String(e.message)});}
  }
 }
 visit(absolute,[]);const collisions=caseCollisions(files.map(f=>f.path));
 return {label,root:absolute,files,directories,issues,caseCollisions:collisions,inventoryComplete:issues.length===0,caseExactMappingSafe:collisions.length===0,inventorySha256:hash(files.map(({filename,...r})=>r)),scope:'complete readable img tree; PNG decode is not version or full-pack acceptance'};
}
function verifyInventory(inventory){
 for(const d of inventory.directories)if(fs.lstatSync(d.path).isSymbolicLink()||hash(canonical(directoryState(d.path)))!==d.sha256)throw Error('beauty-directory-changed');
 for(const f of inventory.files)if(fs.lstatSync(f.filename).isSymbolicLink()||!fs.lstatSync(f.filename).isFile()||hash(fs.readFileSync(f.filename))!==f.sha256)throw Error('beauty-file-changed');
 return true;
}
module.exports={caseCollisions,scanBeauty,verifyInventory};
