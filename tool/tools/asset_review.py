"""Compact whole-img evidence into rule families and a complete review queue."""
import argparse,collections,json,re
from pathlib import Path,PurePosixPath
from asset_audit import digest,encoded,save,no_link_ancestors

def family_key(source,target):
 def compact(path):return re.sub(r'[-_\s]+','',path).casefold()
 def area(path):
  parts=path.split('/');return '/'.join(parts[:2]if len(parts)>2 else parts[:1])
 if source!=target and compact(source)==compact(target):
  # A review cohort, not a claim that one executable rename formula fits it.
  return ('naming-style-cohort',area(source)+'/** {case/separators}',area(target)+'/** {case/separators}')
 a=re.findall(r'\d+',source);b=re.findall(r'\d+',target)
 def template(path):
  counter=iter(range(1000));return re.sub(r'\d+',lambda m:'{n'+str(next(counter))+'}',path)
 if a and a==b:return ('numeric-path-template',template(source),template(target))
 if PurePosixPath(source).name==PurePosixPath(target).name:
  return ('folder-relocation',str(PurePosixPath(source).parent)+'/{file}',str(PurePosixPath(target).parent)+'/{file}')
 return ('individual-path',source,target)

def compile_edge(diff,before,after,features):
 groups=collections.defaultdict(list)
 for draft in diff['ruleDrafts']:groups[family_key(draft['source'],draft['target'])].append(draft)
 families=[]
 for (kind,source,target),members in groups.items():
  families.append(dict(kind=kind,sourcePattern=source,targetPattern=target,supportCount=len(members),support=members,certified=False,sourceContractReviewed=False,rendererVerified=False))
 families.sort(key=lambda f:(-f['supportCount'],f['sourcePattern'],f['targetPattern']))
 layouts=collections.defaultdict(list);content=collections.defaultdict(list)
 for change in diff['modified']:
  a,b=features.get(change['before'],{}),features.get(change['after'],{})
  if a.get('status')==b.get('status')=='decoded':
   left=(a['width'],a['height'],a['frames']);right=(b['width'],b['height'],b['frames'])
   if left!=right:layouts[(left,right)].append(change['path']);continue
  content[tuple(change['changeKinds'])].append(change['path'])
 unmatched=collections.defaultdict(lambda:{'removed':[],'added':[]})
 for kind,key in [('removed','unresolvedRemoved'),('added','unresolvedAdded')]:
  for path in diff[key]:unmatched['/'.join(path.split('/')[:2])][kind].append(path)
 references=[]
 for direction,manifest in [('before',before),('after',after)]:
  references.append(dict(side=direction,patterns=manifest.get('references',[]),proof='text evidence; runtime reachability and semantic role still unverified'))
 return dict(source=diff['source'],target=diff['target'],families=families,layoutChanges=[dict(sourceLayout=a,targetLayout=b,paths=paths,count=len(paths),certified=False)for(a,b),paths in sorted(layouts.items())],contentChanges=[dict(kinds=k,paths=paths,count=len(paths))for k,paths in sorted(content.items())],unresolvedByFolder=[dict(folder=k,**v)for k,v in sorted(unmatched.items())],ambiguousContentGroups=diff.get('ambiguousContentGroups',0),references=references,certifiedForRuntime=False)

def compile_review(chain_file,output):
 chain_file=Path(chain_file).absolute();root=chain_file.parent;no_link_ancestors(chain_file);output=Path(output).absolute();no_link_ancestors(output)
 if output.resolve().is_relative_to(root.resolve()):raise ValueError('review-output-must-be-new-sibling-of-evidence')
 chain=json.loads(chain_file.read_text(encoding='utf8'))
 if chain['status']!='complete-file-inventory':raise ValueError('incomplete-evidence-chain')
 def load(name):
  path=(root/name).absolute();no_link_ancestors(path)
  if not path.resolve().is_relative_to(root.resolve()):raise ValueError('unsafe-evidence-reference')
  return json.loads(path.read_text(encoding='utf8'))
 features=load('image-features.json')['features'];edges=[];manifests={}
 def manifest(id):
  if id not in manifests:manifests[id]=load(id+'.manifest.json')
  return manifests[id]
 for edge in chain['edges']:
  diff=load(edge['evidence']);before=manifest(edge['source']);after=manifest(edge['target'])
  if diff['sourceManifest']!=before['manifestSha256']or diff['targetManifest']!=after['manifestSha256']:raise ValueError('evidence-manifest-mismatch')
  for item in [before,after]:
   if item['manifestSha256']!=digest(encoded([[r['path'],r['sha256']]for r in item['files']])):raise ValueError('manifest-content-integrity-mismatch')
  edges.append(compile_edge(diff,before,after,features))
 output.mkdir(parents=True,exist_ok=False)
 issues=[]
 for sha,value in features.items():
  if value['status']!='decoded':issues.append(dict(sha256=sha,status=value['status'],error=re.sub(r'0x[0-9a-fA-F]+','<address>',value.get('error','')),locations=[dict(version=m['id'],path=r['path'])for m in manifests.values()for r in m['files']if r['sha256']==sha]))
 summary=dict(schemaVersion=1,sourceChainSha256=digest(chain_file.read_bytes()),edges=edges,totalUniqueDrafts=sum(len(f['support'])for e in edges for f in e['families']),totalFamilies=sum(len(e['families'])for e in edges),layoutChanges=sum(len(g['paths'])for e in edges for g in e['layoutChanges']),imageAnalysisIssues=issues,certifiedForRuntime=False)
 save(output/'review-queue.json',summary)
 lines=['# 自动规则族与待核对队列','','本文件只压缩审查工作量，不省略真实清单，不自动认证通用规则。','','唯一内容对应草案：'+str(summary['totalUniqueDrafts'])+'；归并规则族：'+str(summary['totalFamilies'])+'；原位尺寸/帧数变化：'+str(summary['layoutChanges'])+'。']
 if issues:
  lines+=['','未完成像素分析的内容：'+str(len(issues))+'种；原文件仍全部参与字节扫描。']
  for issue in issues:
   for location in issue['locations']:lines.append('- '+location['version']+'：`'+location['path']+'`（'+issue['status']+'）')
 for edge in edges:
  lines+=['','## '+edge['source']+' → '+edge['target'],'','| 规则族来源 → 目标 | 支持条目 |','|---|---:|']
  for family in edge['families']:lines.append('| `'+family['sourcePattern']+'` → `'+family['targetPattern']+'` | '+str(family['supportCount'])+' |')
  lines+=['','| 布局（宽、高、帧数） | 变化路径数 |','|---|---:|']
  for group in edge['layoutChanges']:lines.append('| '+str(group['sourceLayout'])+' → '+str(group['targetLayout'])+' | '+str(group['count'])+' |')
  lines+=['','| 尚无唯一对应的目录 | 移除 | 新增 |','|---|---:|---:|']
  for folder in edge['unresolvedByFolder']:lines.append('| '+folder['folder']+' | '+str(len(folder['removed']))+' | '+str(len(folder['added']))+' |')
 (output/'REVIEW.md').write_text('\n'.join(lines)+'\n',encoding='utf8')
 return {k:summary[k]for k in ['totalUniqueDrafts','totalFamilies','layoutChanges','certifiedForRuntime']}
if __name__=='__main__':
 parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--chain',required=True);parser.add_argument('--output',required=True);args=parser.parse_args();print(json.dumps(compile_review(args.chain,args.output)))
