"""Compare complete original base snapshots; embedded mod effects are excluded.

No archive extraction, source execution, artwork whitelist or rule admission.
"""
from pathlib import Path
from html.parser import HTMLParser
import argparse,hashlib,json,re,stat,zipfile

def sha(value):return hashlib.sha256(value).hexdigest()
def canonical(value):return json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode('utf8')
def digest(value):return sha(canonical(value))
def no_links(path):
 path=Path(path).absolute()
 for item in [*reversed(path.parents),path]:
  if item.is_symlink()or(item.exists()and getattr(item.lstat(),'st_file_attributes',0)&0x400):raise ValueError('base-identity-link-or-reparse-point')
 return path
def file_sha(path):
 h=hashlib.sha256()
 with Path(path).open('rb')as f:
  for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
 return h.hexdigest()

class Scripts(HTMLParser):
 def __init__(self,text):
  super().__init__(convert_charrefs=False);self.text=text;self.lines=[0]+[m.end()for m in re.finditer('\n',text)];self.current=None;self.scripts=[]
 def source_offset(self):
  line,column=self.getpos();return self.lines[line-1]+column
 def handle_starttag(self,tag,attrs):
  if tag=='script':
   if self.current is not None:raise ValueError('base-identity-nested-script')
   keys=[k for k,v in attrs]
   if len(keys)!=len(set(keys)):raise ValueError('base-identity-duplicate-script-attribute')
   self.current={'attributes':dict(attrs),'start':self.source_offset()+len(self.get_starttag_text())}
 def handle_endtag(self,tag):
  if tag=='script'and self.current is not None:
   row=self.current;row['end']=self.source_offset();row['body']=self.text[row['start']:row['end']];self.scripts.append(row);self.current=None
 def handle_startendtag(self,tag,attrs):
  if tag=='script':raise ValueError('base-identity-self-closing-script')

def core(text):
 text=text.replace('\r\n','\n').replace('\r','\n');parser=Scripts(text);parser.feed(text);parser.close()
 if parser.current is not None:raise ValueError('base-identity-unterminated-script')
 masks=[]
 for row in parser.scripts:
  attrs=row['attributes']
  if 'src'in attrs or attrs.get('type','text/javascript').lower()not in ['text/javascript','application/javascript']:continue
  m=re.fullmatch(r'\s*window\.modDataValueZipList\s*=\s*(\[.*\])\s*;\s*',row['body'],re.S)
  if not m:continue
  value=json.loads(m[1])
  if not isinstance(value,list)or not all(isinstance(v,str)for v in value):raise ValueError('base-identity-mod-list-not-string-array')
  masks.append({'start':row['start']+m.start(1),'end':row['start']+m.end(1),'count':len(value),'sha256':sha(m[1].encode())})
 if len(masks)!=1:raise ValueError('base-identity-standalone-mod-list-not-unique')
 mask=masks[0];normalized=text[:mask['start']]+'[]'+text[mask['end']:]
 user=[r for r in parser.scripts if r['attributes'].get('id')=='twine-user-script']
 if len(user)!=1:raise ValueError('base-identity-user-script-not-unique')
 script=user[0]['body'].strip();headers=list(re.finditer(r'/\* twine-user-script #\d+: "(.*?)" \*/',script));modules={}
 for i,h in enumerate(headers):
  name=re.sub(r'\\+','/',h[1])
  if not name.endswith('.js'):continue
  if name in modules:raise ValueError('base-identity-source-module-duplicate')
  body=script[h.end():headers[i+1].start()if i+1<len(headers)else len(script)].strip();modules[name]={'sha256':sha(body.encode()),'length':len(body.encode('utf-16-le'))//2}
 if not modules:raise ValueError('base-identity-source-modules-missing')
 return {'normalizedHtmlSha256':sha(normalized.encode()),'normalization':'UTF-8 BOM removed; LF; exactly one standalone inline mod string-array value replaced by []','userScriptSha256':sha(script.encode()),'userScriptLength':len(script.encode('utf-16-le'))//2,'modules':modules,'embeddedModList':{'sha256':mask['sha256'],'count':mask['count'],'scope':'excluded configuration bytes; active mod effects not proven'}}

def safe_name(name):
 if not isinstance(name,str)or not name or '\\'in name or ':'in name or name.startswith('/')or any(p in ['', '.', '..']for p in name.split('/')):raise ValueError('base-identity-unsafe-img-name')
 return name

def inventory(z,max_bytes=2*1024**3,max_members=100000):
 seen=set();files=[];directories={'img'};fold={};total=0
 members=[m for m in z.infolist()if m.filename.lower().startswith('img/')]
 if not members or len(members)>max_members:raise ValueError('base-identity-img-member-budget-or-missing')
 for m in members:
  name=m.filename;directory=name.endswith('/');name=safe_name(name[:-1]if directory else name)
  if not name.startswith('img/')and name!='img':raise ValueError('base-identity-img-root-case')
  if name in seen:raise ValueError('base-identity-duplicate-img-entry')
  seen.add(name);mode=stat.S_IFMT(m.external_attr>>16)
  if mode not in [0,stat.S_IFDIR,stat.S_IFREG]or mode==stat.S_IFDIR and not directory:raise ValueError('base-identity-img-special-entry')
  parts=name.split('/');directories.update('/'.join(parts[:i])for i in range(1,len(parts)))
  if directory:directories.add(name);continue
  if m.file_size>128*1024**2 or total+m.file_size>max_bytes:raise ValueError('base-identity-img-byte-budget')
  h=hashlib.sha256();actual=0
  with z.open(m)as f:
   for chunk in iter(lambda:f.read(1024*1024),b''):
    actual+=len(chunk)
    if actual>m.file_size:raise ValueError('base-identity-img-length-mismatch')
    h.update(chunk)
  if actual!=m.file_size:raise ValueError('base-identity-img-length-mismatch')
  total+=actual;files.append({'path':name,'bytes':actual,'sha256':h.hexdigest()})
 if not files:raise ValueError('base-identity-img-files-missing')
 for name in [r['path']for r in files]+sorted(directories):
  key=name.casefold()
  fold.setdefault(key,set()).add(name)
 if {r['path']for r in files}&directories:raise ValueError('base-identity-img-file-directory-collision')
 collisions=[{'casefold':key,'paths':sorted(names)}for key,names in sorted(fold.items())if len(names)>1];ambiguous={c['casefold']for c in collisions}
 affected=[r['path']for r in files if any('/'.join(r['path'].split('/')[:i]).casefold()in ambiguous for i in range(1,len(r['path'].split('/'))+1))]
 result={'files':sorted(files,key=lambda r:r['path']),'directories':sorted(directories),'bytes':total,'caseCollisions':collisions,'caseAmbiguousFiles':sorted(affected),'caseExactMappingSafe':not collisions,'scope':'every case-exact img ZIP member; hidden/non-image/empty files and empty or implicit directories included; case ambiguity retained, no Windows mapping or image-validity claim'}
 result['inventorySha256']=digest({'files':result['files'],'directories':result['directories']});return result

def compare(a,b):
 fa={r['path']:r for r in a['inventory']['files']};fb={r['path']:r for r in b['inventory']['files']};da=set(a['inventory']['directories']);db=set(b['inventory']['directories'])
 changes={'added':sorted(fb.keys()-fa.keys()),'removed':sorted(fa.keys()-fb.keys()),'changed':sorted(p for p in fa.keys()&fb.keys()if fa[p]!=fb[p]),'directoriesAdded':sorted(db-da),'directoriesRemoved':sorted(da-db)}
 same_img=not any(changes.values());same_core=a['core']['normalizedHtmlSha256']==b['core']['normalizedHtmlSha256'];same_script=a['core']['userScriptSha256']==b['core']['userScriptSha256']
 return {'from':a['version'],'to':b['version'],'baseSnapshotIdentical':same_img and same_core,'sameNormalizedBaseHtml':same_core,'sameUserScript':same_script,'sameImgTree':same_img,'caseAmbiguousFiles':{'from':a['inventory']['caseAmbiguousFiles'],'to':b['inventory']['caseAmbiguousFiles']},'sameEmbeddedModList':a['core']['embeddedModList']['sha256']==b['core']['embeddedModList']['sha256'],'changes':changes,'scope':'case-exact base HTML except one excluded mod configuration array, plus complete img tree; case-ambiguous Windows mappings, active mod effects, actual beauty validity and rule execution not verified','defaultAdmissionChanged':False}

def verify(spec_file,output):
 spec_file=no_links(spec_file);output=no_links(output)
 if output.exists():raise FileExistsError('base-identity-output-exists')
 spec=json.loads(spec_file.read_text(encoding='utf-8-sig'));inputs={str(spec_file):file_sha(spec_file)}
 def read_input(name):
  p=no_links(spec_file.parent/spec[name]);raw=p.read_bytes();inputs[str(p)]=sha(raw);return json.loads(raw.decode('utf-8-sig')),p
 index,index_file=read_input('sourceIndex');config,config_file=read_input('scanConfig');versions=index['versions'];ids=[v['id']for v in versions]
 if not 1<len(ids)<=128 or len(set(ids))!=len(ids)or any(not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,120}',x)for x in ids):raise ValueError('base-identity-version-ids-invalid')
 if len({x['id']for x in config['versions']})!=len(config['versions']):raise ValueError('base-identity-scan-version-duplicate')
 paths={}
 for v in versions:
  cfg=[x for x in config['versions']if x['id']==v['id']]
  if len(cfg)!=1 or cfg[0]['archiveSha256']!=v['archiveSha256']:raise ValueError('base-identity-archive-binding-mismatch')
  archive=no_links(config_file.parent/cfg[0]['archive']);h=file_sha(archive)
  if h!=v['archiveSha256']:raise ValueError('base-identity-archive-integrity-mismatch')
  paths[v['id']]=archive;inputs[str(archive)]=h
 output.mkdir();report={'kind':'fresh-base-snapshot-identity','status':'running','implementationSha256':file_sha(__file__),'versions':[],'pairs':[],'defaultAdmissionChanged':False};rows=[]
 def save():(output/'base-identity.json').write_bytes(canonical(report)+b'\n')
 save()
 try:
  for v in versions:
   with zipfile.ZipFile(paths[v['id']])as z:
    names=z.namelist()
    if names.count('Degrees of Lewdity.html')!=1:raise ValueError('base-identity-html-not-unique')
    info=z.getinfo('Degrees of Lewdity.html')
    if info.file_size>256*1024**2:raise ValueError('base-identity-html-byte-budget')
    html=z.read(info)
    if sha(html)!=v['buildArtifactSha256']:raise ValueError('base-identity-html-integrity-mismatch')
    parsed=core(html.decode('utf-8-sig'));expected={m['sourcePath']:{'sha256':m['sha256'],'length':m['length']}for m in v['modules']}
    if len(expected)!=len(v['modules'])or expected!=parsed['modules']or parsed['userScriptSha256']!=v['userScriptSha256']or parsed['userScriptLength']!=v['userScriptLength']:raise ValueError('base-identity-actual-source-index-mismatch')
    tree=inventory(z)
   row={'version':v['id'],'archiveSha256':v['archiveSha256'],'htmlSha256':v['buildArtifactSha256'],'core':parsed,'inventory':tree};rows.append(row);manifest=v['id']+'.json';(output/manifest).write_bytes(canonical(row)+b'\n');report['versions'].append({'version':v['id'],'manifest':manifest,'manifestSha256':file_sha(output/manifest),'coreHash':parsed['normalizedHtmlSha256'],'inventorySha256':tree['inventorySha256'],'files':len(tree['files']),'directories':len(tree['directories'])});save();print(json.dumps({'version':v['id'],'files':len(tree['files']),'directories':len(tree['directories'])}),flush=True)
  pairs=spec['pairs']if'pairs'in spec else[[a['id'],b['id']]for a,b in zip(versions,versions[1:])]
  if not isinstance(pairs,list)or not pairs or any(not isinstance(p,list)or len(p)!=2 or p[0]==p[1]or any(x not in ids for x in p)for p in pairs)or len({tuple(p)for p in pairs})!=len(pairs):raise ValueError('base-identity-pairs-invalid')
  by_id={r['version']:r for r in rows}
  for i,(a,b)in enumerate(pairs):
   row=compare(by_id[a],by_id[b]);file='pair-'+str(i)+'.json';(output/file).write_bytes(canonical(row)+b'\n');report['pairs'].append({k:v for k,v in row.items()if k!='changes'}|{'manifest':file,'manifestSha256':file_sha(output/file),'changeCounts':{k:len(v)for k,v in row['changes'].items()}})
  for file,h in inputs.items():
   if file_sha(file)!=h:raise ValueError('base-identity-input-changed')
  if file_sha(__file__)!=report['implementationSha256']:raise ValueError('base-identity-implementation-changed')
  report['status']='passed-base-snapshot-comparison';report['inputLedger']=[{'path':p,'sha256':h}for p,h in inputs.items()];report['scope']='base identity only; excluded embedded mods and live bindings require separate checks; no source artwork whitelist or automatic rule admission';save();return report
 except Exception as e:report['status']='failed';report['error']=str(e);save();raise

if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('--spec',required=True);parser.add_argument('--output',required=True);args=parser.parse_args();r=verify(Path(args.spec),Path(args.output));print(json.dumps({'status':r['status'],'versions':len(r['versions']),'identicalBoundaries':sum(p['baseSnapshotIdentical']for p in r['pairs']),'reportSha256':file_sha(Path(args.output)/'base-identity.json'),'defaultAdmissionChanged':False}))
