"""Offline whole-img evidence compiler. Never executes or rewrites input assets."""
from __future__ import annotations
import argparse,bisect,contextlib,collections,concurrent.futures,difflib,hashlib,html,io,json,os,re,sqlite3,stat,sys,time,zipfile
from pathlib import Path,PurePosixPath
import PIL
from PIL import Image

SCHEMA=1
DECODER='rgba-frames-v1/pillow-'+PIL.__version__
IMAGE_EXTS={'.png','.apng','.jpg','.jpeg','.gif','.webp','.bmp','.ico','.tif','.tiff','.avif'}
def digest(data):return hashlib.sha256(data).hexdigest()
def encoded(value):return json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode('utf8')
def save(path,value):path.write_bytes(encoded(value))
def file_hash(path):
 h=hashlib.sha256()
 with path.open('rb')as stream:
  for block in iter(lambda:stream.read(1024*1024),b''):h.update(block)
 return h.hexdigest()
def identity(st):return (st.st_size,st.st_mtime_ns,st.st_ctime_ns,st.st_ino,st.st_dev,st.st_mode)
def no_link(path):
 if path.is_symlink()or(getattr(path.lstat(),'st_file_attributes',0)&0x400):raise ValueError('link-or-reparse-point:'+str(path))
def no_link_ancestors(path):
 for ancestor in [*reversed(path.parents),path]:
  if ancestor.exists()or ancestor.is_symlink():no_link(ancestor)
def safe_member(name):
 p=PurePosixPath(name)
 if not name or '\\'in name or p.is_absolute()or any(x in {'.','..'}or':'in x for x in name.rstrip('/').split('/')):raise ValueError('unsafe-archive-path:'+name)
 return name.rstrip('/')
def walk(root):
 """Record every directory/file, including hidden entries; never follow links."""
 root=Path(root).absolute();no_link_ancestors(root);files={};dirs=['img'];stack=[root]
 while stack:
  parent=stack.pop()
  with os.scandir(parent)as entries:
   for entry in entries:
    p=Path(entry.path);no_link(p);st=p.stat(follow_symlinks=False)
    name='img/'+p.relative_to(root).as_posix()
    if stat.S_ISDIR(st.st_mode):dirs.append(name);stack.append(p)
    elif stat.S_ISREG(st.st_mode):files[name]=(p,identity(st))
    else:raise ValueError('non-regular-input:'+name)
 return files,sorted(dirs)

class Source:
 def __init__(self,descriptor):
  self.d=descriptor;self.id=descriptor['id'];self.z=None;self.members={};self.root=None;self.snapshot=None;self.archive_before=None
  if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,120}',self.id):raise ValueError('invalid-version-id')
  self.portability=[]
  if descriptor.get('archive'):
   self.archive=Path(descriptor['archive']).absolute();no_link_ancestors(self.archive);self.archive_before=identity(self.archive.stat())
   self.archive_sha=file_hash(self.archive)
   if self.archive_sha!=descriptor.get('archiveSha256'):raise ValueError('archive-sha256-mismatch:'+self.id)
   self.z=zipfile.ZipFile(self.archive);dirs={'img'};case=collections.defaultdict(list)
   for member in self.z.infolist():
    name=safe_member(member.filename)
    if stat.S_IFMT(member.external_attr>>16)==stat.S_IFLNK:raise ValueError('zip-symlink:'+name)
    if name!='img'and not name.startswith('img/'):continue
    if member.is_dir():dirs.add(name);continue
    if name in self.members:raise ValueError('duplicate-archive-member:'+name)
    self.members[name]=member;case[name.casefold()].append(name)
    for parent in PurePosixPath(name).parents:
     if str(parent)!='.':dirs.add(str(parent))
   self.dirs=sorted(dirs)
   self.portability=[{'kind':'case-collision','paths':names}for names in case.values()if len(names)>1]
  else:
   self.root=Path(descriptor['root']).absolute();self.snapshot,self.dirs=walk(self.root)
   self.members={name:entry for name,entry in self.snapshot.items()};self.archive_sha=None
  if not self.members:raise ValueError('empty-img-input:'+self.id)
 def read(self,name):
  if self.z:return self.z.read(self.members[name])
  path,expected=self.members[name];no_link(path)
  if identity(path.stat())!=expected:raise ValueError('input-changed:'+name)
  value=path.read_bytes()
  if identity(path.stat())!=expected:raise ValueError('input-changed:'+name)
  return value
 def hash_entry(self,name):
  if self.z:stream=self.z.open(self.members[name]);path=None
  else:
   path,expected=self.members[name];no_link(path)
   if identity(path.stat())!=expected:raise ValueError('input-changed:'+name)
   stream=path.open('rb')
  h=hashlib.sha256();length=0;header=b''
  with stream:
   for block in iter(lambda:stream.read(1024*1024),b''):
    h.update(block);length+=len(block)
    if not header:header=block[:16]
  if path and identity(path.stat())!=expected:raise ValueError('input-changed:'+name)
  return dict(path=name,bytes=length,sha256=h.hexdigest(),imageCandidate=image_like(name,header))
 def stable(self):
  if self.z:return identity(self.archive.stat())==self.archive_before
  files,dirs=walk(self.root)
  return dirs==self.dirs and {k:v[1]for k,v in files.items()}=={k:v[1]for k,v in self.snapshot.items()}
 def references(self):
  patterns=collections.defaultdict(set)
  if self.z:
   names=[n for n in self.z.namelist()if n.lower().endswith(('.html','.js','.twee','.css'))and not n.startswith('img/')]
   contents=((n,self.z.read(n))for n in names)
  else:contents=((Path(f).name,Path(f).read_bytes())for f in self.d.get('referenceFiles',[]))
  for name,data in contents:
   text=html.unescape(data.decode('utf8',errors='replace'))
   for match in re.finditer(r'''(["'`])(img/[^\r\n]{1,350}?)\1''',text):patterns[match[2]].add(name)
  return [{'pattern':p,'files':sorted(names),'kind':'template'if'${'in p else'literal','proof':'text-reference-only; runtime reachability unverified'}for p,names in sorted(patterns.items())]
 def close(self):
  if self.z:self.z.close()

def feature(data):
 """All decoded animation frames and timings. Bounded inputs remain explicit."""
 try:
  with Image.open(io.BytesIO(data))as image:
   width,height=image.size;frames=getattr(image,'n_frames',1)
   base=dict(status='decoded',format=image.format,width=width,height=height,frames=frames)
   if frames>1024 or width*height*frames>64_000_000:return {**base,'status':'analysis-limit'}
   rgba_hashes=[];alpha_hashes=[];sizes=[];durations=[];visible=0;thumb=None;gray_hash=None;bbox=None
   loop=image.info.get('loop')if frames>1 else None
   for i in range(frames):
    image.seek(i);rgba=image.convert('RGBA');raw=rgba.tobytes();alpha=rgba.getchannel('A')
    rgba_hashes.append(digest(raw));alpha_hashes.append(digest(alpha.tobytes()));sizes.append(list(rgba.size));durations.append(image.info.get('duration',0))
    visible+=sum(alpha.histogram()[1:])
    if i==0:
     bbox=alpha.getbbox();thumb=alpha.resize((8,8),Image.Resampling.BOX).tobytes().hex()
     background=Image.new('RGBA',rgba.size,'white');background.alpha_composite(rgba)
     small=background.convert('L').resize((9,8),Image.Resampling.BOX);pixels=list(small.tobytes());bits=0
     for y in range(8):
      for x in range(8):bits=(bits<<1)|int(pixels[y*9+x]>pixels[y*9+x+1])
     gray_hash=f'{bits:016x}'
   visual=digest(encoded([sizes,rgba_hashes,durations,loop]));alpha_key=digest(encoded([sizes,alpha_hashes,durations,loop]))
   return {**base,'rgbaSequenceSha256':visual,'alphaSequenceSha256':alpha_key,'frameRgbaSha256':rgba_hashes,'durationsMs':durations,'loop':loop,'visiblePixelsAcrossFrames':visible,'firstFrameAlphaBox':bbox,'firstFrameAlphaThumbnail':thumb,'firstFrameDHash':gray_hash}
 except Exception as error:return {'status':'decode-error','error':type(error).__name__+':'+str(error)[:180]}

def image_like(name,header):
 return PurePosixPath(name).suffix.lower()in IMAGE_EXTS or header.startswith((b'\x89PNG\r\n',b'GIF87a',b'GIF89a',b'\xff\xd8\xff',b'BM',b'II*\0',b'MM\0*'))or header[:4]==b'RIFF'and header[8:12]==b'WEBP'

def scan_source(source,pool):
 errors=[]
 def one(name):
  try:
   return source.hash_entry(name)
  except Exception as error:return dict(path=name,error=str(error))
 rows=[]
 for result in pool.map(one,source.members):
  if 'error'in result:errors.append(result)
  else:rows.append(result)
 if not source.stable():errors.append({'error':'source-mutated-during-inventory'})
 rows.sort(key=lambda r:r['path'])
 return dict(schemaVersion=SCHEMA,id=source.id,scope='every img member including non-images and hidden files',archiveSha256=source.archive_sha,release=source.d.get('release'),fileCount=len(rows),directoryCount=len(source.dirs),directories=source.dirs,files=rows,inventoryComplete=not errors,errors=errors,portabilityWarnings=source.portability,manifestSha256=digest(encoded([[r['path'],r['sha256']]for r in rows])))

def verify_directory(root,manifest,pool):
 """Compare manual extraction separately; canonical ZIP entries are never lost."""
 try:
  source=Source({'id':'manual-extraction','root':root})
  try:actual=scan_source(source,pool)
  finally:source.close()
  expected={r['path']:r['sha256']for r in manifest['files']};found={r['path']:r['sha256']for r in actual['files']}
  missing=sorted(expected.keys()-found.keys());extra=sorted(found.keys()-expected.keys());changed=sorted(k for k in expected.keys()&found.keys()if expected[k]!=found[k])
  return dict(matchesArchive=actual['inventoryComplete']and not(missing or extra or changed),files=len(found),missing=missing,extra=extra,changed=changed,errors=actual['errors'])
 except Exception as error:return dict(matchesArchive=False,error=str(error))

def correspondence(before,after,features):
 old={r['path']:r for r in before['files']};new={r['path']:r for r in after['files']}
 common=old.keys()&new.keys();removed=sorted(old.keys()-new.keys());added=sorted(new.keys()-old.keys());removed_set=set(removed);added_set=set(added);unchanged=[];modified=[]
 for path in sorted(common):
  a,b=old[path],new[path]
  if a['sha256']==b['sha256']:unchanged.append(path);continue
  fa,fb=features.get(a['sha256'],{}),features.get(b['sha256'],{})
  kinds=['bytes'];same_pixels=fa.get('rgbaSequenceSha256')and fa.get('rgbaSequenceSha256')==fb.get('rgbaSequenceSha256')
  if same_pixels:kinds.append('encoding-or-file-metadata-only')
  elif fa.get('status')==fb.get('status')=='decoded':
   for name in ['width','height','frames','durationsMs','loop','format']:
    if fa[name]!=fb[name]:kinds.append(name)
   kinds.append('decoded-pixels')
  else:kinds.append('opaque-or-undecoded-content')
  modified.append(dict(path=path,before=a['sha256'],after=b['sha256'],changeKinds=kinds))
 def groups(key):
  a=collections.defaultdict(list);b=collections.defaultdict(list)
  for path,row in old.items():
   value=key(row)
   if value:a[value].append(path)
  for path,row in new.items():
   value=key(row)
   if value:b[value].append(path)
  result=[]
  for value in sorted(a.keys()&b.keys()):
   left,right=sorted(a[value]),sorted(b[value]);departed=sorted(set(left)&removed_set);arrived=sorted(set(right)&added_set)
   if not(departed or arrived):continue
   bijective=len(left)==len(right)==1 and left!=right
   result.append(dict(key=value,sources=left,targets=right,removedSources=departed,addedTargets=arrived,kind='unique-content-relocation'if bijective else'copy-or-ambiguous-duplicate',bijective=bijective))
  return result
 exact=groups(lambda r:r['sha256']);pixels=groups(lambda r:features.get(r['sha256'],{}).get('rgbaSequenceSha256'))
 exact_pairs={(tuple(g['sources']),tuple(g['targets']))for g in exact}
 pixels=[g for g in pixels if(tuple(g['sources']),tuple(g['targets']))not in exact_pairs]
 related_old={p for g in exact+pixels for p in g['removedSources']}
 unique=[g for g in exact+pixels if g['bijective']and features.get(old[g['sources'][0]]['sha256'],{}).get('visiblePixelsAcrossFrames',1)]
 matched_old={p for g in unique for p in g['removedSources']};matched_new={p for g in unique for p in g['addedTargets']}
 unresolved_old=sorted(set(removed)-matched_old);unresolved_new=sorted(set(added)-matched_new)
 proposals=[];drafts=[]
 for evidence,groupset in [('identical-file-bytes',exact),('identical-decoded-frames-and-timing',pixels)]:
  for g in groupset:
   if g['bijective']and g['removedSources']and g['addedTargets']and features.get(old[g['sources'][0]]['sha256'],{}).get('visiblePixelsAcrossFrames',1):
    drafts.append(dict(operation='rename',source=g['sources'][0],target=g['targets'][0],evidence=evidence,status='requires-source-and-render-review',certified=False,appliesToArbitraryArtwork=False))
 index=collections.defaultdict(list)
 for path in unresolved_new:
  row=new[path];f=features.get(row['sha256'],{})
  index[('name',PurePosixPath(path).name.casefold())].append(path)
  if f.get('status')=='decoded':index[('shape',f['width'],f['height'],f['frames'])].append(path)
 for path in unresolved_old:
  if path in related_old:continue  # Preserve ambiguous exact groups, don't guess a replacement.
  row=old[path];f=features.get(row['sha256'],{});named=index[('name',PurePosixPath(path).name.casefold())]
  pool=set(named[:100]);truncated=len(named)>100
  if f.get('status')=='decoded':
   shaped=index[('shape',f['width'],f['height'],f['frames'])];position=bisect.bisect_left(shaped,path)
   pool.update(shaped[max(0,position-100):position+100]);truncated=truncated or len(shaped)>200
  ranked=sorted(pool)
  scored=[]
  for target in ranked[:300]:
   other=features.get(new[target]['sha256'],{});name_score=difflib.SequenceMatcher(None,path,target).ratio();appearance=0
   if f.get('firstFrameDHash')and other.get('firstFrameDHash'):appearance=1-(int(f['firstFrameDHash'],16)^int(other['firstFrameDHash'],16)).bit_count()/64
   alpha=float(bool(f.get('alphaSequenceSha256'))and f.get('alphaSequenceSha256')==other.get('alphaSequenceSha256'))
   score=round(.5*name_score+.3*appearance+.2*alpha,4)
   if score>=.65:scored.append(dict(target=target,score=score,nameSimilarity=round(name_score,4),firstFrameAppearanceSimilarity=round(appearance,4),sameAlphaSequence=bool(alpha)))
  scored.sort(key=lambda v:(-v['score'],v['target']))
  if scored:proposals.append(dict(source=path,candidates=scored[:3],searchTruncated=truncated,status='heuristic-only',certified=False))
 assert len(unchanged)+len(modified)+len(removed)==len(old)
 assert len(unchanged)+len(modified)+len(added)==len(new)
 return dict(schemaVersion=SCHEMA,source=before['id'],target=after['id'],sourceManifest=before['manifestSha256'],targetManifest=after['manifestSha256'],fileAccountingComplete=before['inventoryComplete']and after['inventoryComplete'],unchanged=unchanged,modified=modified,removed=removed,added=added,directoriesAdded=sorted(set(after['directories'])-set(before['directories'])),directoriesRemoved=sorted(set(before['directories'])-set(after['directories'])),exactContentGroups=exact,decodedEquivalentGroups=pixels,ambiguousContentGroups=sum(not g['bijective']for g in exact+pixels),ruleDrafts=drafts,heuristicCandidates=proposals,unresolvedRemoved=unresolved_old,unresolvedAdded=unresolved_new,heuristicSearch='at most 100 same-basename and 200 sorted shape neighbors per otherwise-unmatched source; truncated pools explicit',certifiedForRuntime=False)

def run(config,output,cache,workers=4):
 config=json.loads(Path(config).read_text(encoding='utf8'));descriptors=config['versions']
 if config.get('schemaVersion')!=SCHEMA or len(descriptors)<2 or len({v['id']for v in descriptors})!=len(descriptors):raise ValueError('invalid-scan-config')
 output=Path(output).absolute();cache=Path(cache).absolute();no_link_ancestors(output);no_link_ancestors(cache)
 for descriptor in descriptors:
  protected=[Path(descriptor['root']).absolute()]if descriptor.get('root')else[]
  if descriptor.get('archive'):protected.append(Path(descriptor['archive']).absolute().parent)
  for root in protected:
   if output.resolve().is_relative_to(root.resolve())or cache.resolve().is_relative_to(root.resolve()):raise ValueError('output-or-cache-inside-input')
 scanner_sha=file_hash(Path(__file__))
 output.mkdir(parents=True,exist_ok=False);cache.parent.mkdir(parents=True,exist_ok=True)
 sources=[];manifests=[];features={};start=time.monotonic()
 try:
  with concurrent.futures.ThreadPoolExecutor(max_workers=workers)as pool,contextlib.closing(sqlite3.connect(cache))as db:
   db.execute('CREATE TABLE IF NOT EXISTS features (sha TEXT, decoder TEXT, payload TEXT, PRIMARY KEY(sha,decoder))')
   for descriptor in descriptors:
    source=Source(descriptor);sources.append(source);manifest=scan_source(source,pool)
    if source.z and descriptor.get('root'):manifest['manualExtraction']=verify_directory(descriptor['root'],manifest,pool)
    manifest['references']=source.references();manifests.append(manifest)
    print(json.dumps(dict(phase='inventory',version=source.id,files=manifest['fileCount'],complete=manifest['inventoryComplete'],caseCollisions=len(source.portability),manualMatches=manifest.get('manualExtraction',{}).get('matchesArchive'))),flush=True)
   representatives={}
   for source,manifest in zip(sources,manifests):
    for row in manifest['files']:
     if row['imageCandidate']:representatives.setdefault(row['sha256'],(source,row['path']))
   existing=dict(db.execute('SELECT sha,payload FROM features WHERE decoder=?',(DECODER,)))
   features={sha:json.loads(existing[sha])for sha in representatives if sha in existing}
   missing=[(sha,provider)for sha,provider in representatives.items()if sha not in features];hits=len(features)
   def decode(item):
    sha,(source,name)=item;data=source.read(name)
    if digest(data)!=sha:raise ValueError('input-changed-before-decode:'+name)
    return sha,feature(data)
   # executor.map may prequeue tasks, but only each worker retains its byte data.
   for count,(sha,value)in enumerate(pool.map(decode,missing),1):
    features[sha]=value;db.execute('INSERT OR REPLACE INTO features VALUES (?,?,?)',(sha,DECODER,json.dumps(value)))
    if count%1000==0:db.commit();print(json.dumps(dict(phase='decode',done=count,total=len(missing),cacheHits=hits)),flush=True)
   db.commit()
   stable=True
   for source,manifest in zip(sources,manifests):
    if not source.stable():manifest['inventoryComplete']=False;manifest['errors'].append({'error':'source-mutated-before-publish'});stable=False
    folder_counts=collections.Counter('/'.join(row['path'].split('/')[:2])for row in manifest['files']);manifest['topLevelFolderCounts']=dict(sorted(folder_counts.items()))
    save(output/(source.id+'.manifest.json'),manifest)
   save(output/'image-features.json',dict(decoder=DECODER,features=features))
   edges=[]
   for a,b in zip(manifests,manifests[1:]):
    evidence=correspondence(a,b,features);name=a['id']+'--'+b['id']+'.diff.json';save(output/name,evidence)
    edge=dict(source=a['id'],target=b['id'],evidence=name,unchanged=len(evidence['unchanged']),modified=len(evidence['modified']),removed=len(evidence['removed']),added=len(evidence['added']),drafts=len(evidence['ruleDrafts']),ambiguousContentGroups=evidence['ambiguousContentGroups'],unresolvedRemoved=len(evidence['unresolvedRemoved']),unresolvedAdded=len(evidence['unresolvedAdded']),fileAccountingComplete=evidence['fileAccountingComplete'],certifiedForRuntime=False)
    edges.append(edge);print(json.dumps(dict(phase='edge',**edge)),flush=True)
   inventory_complete=stable and all(m['inventoryComplete']for m in manifests)
   summary=dict(schemaVersion=SCHEMA,scannerSha256=scanner_sha,status='complete-file-inventory'if inventory_complete else'incomplete-file-inventory',versions=[dict(id=m['id'],files=m['fileCount'],directories=m['directoryCount'],manifestSha256=m['manifestSha256'],caseCollisions=len(m['portabilityWarnings']),manualExtraction=m.get('manualExtraction'),topLevelFolderCounts=m['topLevelFolderCounts'])for m in manifests],edges=edges,filesScanned=sum(m['fileCount']for m in manifests),distinctImages=len(representatives),decoded=sum(f['status']=='decoded'for f in features.values()),imageAnalysisIssues=[dict(sha256=sha,**f)for sha,f in features.items()if f['status']!='decoded'],cacheHits=hits,newDecodes=len(missing),elapsedSeconds=round(time.monotonic()-start,2),certifiedForRuntime=False,authority='verified distribution-file evidence; semantic asset contracts and renderer validation still required')
   save(output/'chain.json',summary)
   lines=['# 全 img 自动变化链','','状态：'+summary['status']+'；所有映射均为证据/待审核草案，未自动认证为通用转换规则。','','| 构建 | 文件 | 目录 | ZIP大小写冲突组 | 解压目录与ZIP一致 |','|---|---:|---:|---:|---|']
   for row in summary['versions']:lines.append('| '+row['id']+' | '+str(row['files'])+' | '+str(row['directories'])+' | '+str(row['caseCollisions'])+' | '+str((row.get('manualExtraction')or{}).get('matchesArchive','未提供目录'))+' |')
   lines+=['','| 相邻边 | 原位修改 | 移除路径 | 新增路径 | 唯一对应草案 | 未对应移除/新增 |','|---|---:|---:|---:|---:|---|']
   for edge in edges:lines.append('| '+edge['source']+' → '+edge['target']+' | '+str(edge['modified'])+' | '+str(edge['removed'])+' | '+str(edge['added'])+' | '+str(edge['drafts'])+' | '+str(edge['unresolvedRemoved'])+' / '+str(edge['unresolvedAdded'])+' |')
   lines+=['','扫描文件数：'+str(summary['filesScanned'])+'；不同图片摘要：'+str(len(representatives))+'；缓存命中：'+str(hits)+'；新解码：'+str(len(missing))+'。','', '每个manifest记录所有文件与空目录；diff逐项覆盖未变、原位修改、移除、新增。重复内容用集合表示，避免把透明图的多对多关系强行选为一对一。像素等价包含所有帧和时间信息；相似度仅作人工核对排序，不能证明规范或可逆性。ZIP内非图片与脚本只读取不执行；HTML中的img引用只是文本证据，不证明运行可达。']
   (output/'SUMMARY.md').write_text('\n'.join(lines)+'\n',encoding='utf8')
   return summary
 except Exception as error:
  save(output/'failure.json',dict(status='failed',error=type(error).__name__+':'+str(error)))
  raise
 finally:
  for source in sources:source.close()

def main():
 parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--config',required=True);parser.add_argument('--output',required=True);parser.add_argument('--cache',required=True);parser.add_argument('--workers',type=int,default=4);args=parser.parse_args()
 if not 1<=args.workers<=16:parser.error('workers must be 1..16')
 result=run(args.config,args.output,args.cache,args.workers)
 print(json.dumps({k:result[k]for k in ['status','filesScanned','distinctImages','decoded','cacheHits','newDecodes','elapsedSeconds']}),flush=True)
 return 0 if result['status']=='complete-file-inventory'else 2
if __name__=='__main__':sys.exit(main())
