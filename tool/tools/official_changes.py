"""Build explicit changes from verified PNG inventories + capture-layout receipts.
Usage: python tools/official_changes.py <private receipt directory>
Only forward migrations. Never infer identity from pixels or similar names.
"""
from pathlib import Path
import sys,json,re,collections,hashlib
root=Path(sys.argv[1])
file=Path(__file__).resolve().parents[1]/'versions/delivery/changes.json'
data=json.loads(file.read_text('utf8'))
evidence=data['changeEvidence']
tags='0453 0222 0301 0401 0625 0628 0815 1004 1004.1'.split()
builds=[next(k for k in evidence['builds'] if k.endswith('-'+t)) for t in tags[1:]]
def read(p):
 return json.loads((root/p).read_text('utf8'))
def digest(p):
 return hashlib.sha256((root/p).read_bytes()).hexdigest()
inventory={}
for i,t in enumerate(tags):
 d=read(t+'.json')
 if i:
  ref=evidence['builds'][builds[i-1]]
  table=read('r'+t+'/layout.json')
  assert table['sha']==ref['html'] and d['sha']==ref['archive']
  assert table['layers']['rightarm'] and table['clothes']['upper']
  ref['layout']=digest('r'+t+'/layout.json')
 inventory[t]={p:tuple(size) for p,size in d['idx'].items() if p.startswith(('img/clothes/','img/hair/','img/face/','img/body/','img/bodywriting/')) and p.endswith('.png') and 'Old Textures/' not in p}
evidence['upstream']={'commit':'61a00281f7d397e9d3154fea6615511d7e102c84','source':'3683707d0f715787897a1dc35bb32277bdb6f8e7714b55eeec23aa1c4fa16ddb','img':'c3eeff0005b481b9a01b42e3bac25d2511df6b49719cbcc1df5592511a189abf'}
# Hair and fringe updates in the official status migration.
hair={'curly pigtails':'fluffy pigtails','half-up':'half up','half up twintail':'half up twintails','left fishtail':'fishtail left','right fishtail':'fishtail right','swept left':'swept right','defined_curl':'defined curl'}
fringe={'blunt sidelocks':'blunt locks','french bob':'tied back','short air vents':'air vents','side-pinned':'side pinned','swept left':'swept right','dread bun':'curtain locks','old_hime':'old-hime'}
def destination(p,new):
 _,kind,*parts=p[:-4].split('/')
 name=parts.pop()
 if kind=='clothes':
  if len(parts)<2:return
  parts[0]=parts[0].replace('_','-')
  name=name.removesuffix('_gray').replace('_','-')
  if parts[0] in ('rings','earrings'):
   parts[1]=parts[1].lower().replace('_','-')
  if parts[0] in ('upper','over-upper','under-upper'):
   name=re.sub(r'^hold(?=-|$)','right-hold',name)
   name=re.sub(r'^(left|right)(?=-(?:alt|acc|rolled)\b|$)',r'\1-idle',name)
 elif kind=='hair':
  if len(parts)!=2:return
  if new:parts[1]=(fringe if parts[0]=='fringe' else hair).get(parts[1],parts[1])
 elif kind=='bodywriting':
  parts=[x.replace('_','-') for x in parts]
  name=name.replace('_','-')
 elif kind=='face':
  if 'iris' in name and name.endswith(('left','right')):return
  name=name.replace('_','-').replace('halfclosed','half-closed').replace('irisempty','iris-empty').replace('eyeshadows','eyeshadow')
  name=re.sub('^(brow|mouth|sclera|tears|blush)([a-z0-9])',r'\1-\2',name)
 elif kind=='body':
  name=re.sub(r'^(left|right)arm(idle|cover|hold)',r'\1-arm-\2',name)
  name=name.replace('basenoarms','base').replace('basehead','base-head')
  if name=='right-arm-idle' and not parts:name+='-soft'
  name=re.sub(r'^breasts(\d+)_clothed$',r'clothed-\1',name)
  name=re.sub(r'^(breasts|clothed)(\d+)$',r'\1-\2',name)
  name=name.replace('_','-')
 return '/'.join(['img',kind,*parts,name])+'.png'
def unit(size):
 w,h=size
 return w*256//h if h and w*256%h==0 else 0
rows=collections.defaultdict(int)
# Retain hand-reviewed grouped ops. Extend only when the target files agree.
import copy
data['recipes']=[r for r in data['recipes'] if not r['id'].startswith('iris-')]
seed=data['recipes'][0]
for folder in sorted({p.rsplit('/',1)[0] for p in inventory['0401'] if p.endswith('/iris_left.png') and p.count('/')==4}):
 r=copy.deepcopy(seed)
 r['inputs']=[p.replace('img/face/default/',folder+'/') for p in r['inputs']]
 for o in r['outputs']:
  o['path']=o['path'].replace('img/face/default/default/',folder+'/')
 if all(p in inventory['0401'] for p in r['inputs']) and all(o['path'] in inventory['1004.1'] for o in r['outputs']):
  r['id']='iris-'+folder.split('/')[-1]
  data['recipes'].append(r)
for rule in data['recipes']:
 if rule['width']==516 and rule['inputs'][0].startswith('img/face/'):
  rule['width']=512
  rule['outputs'][0].update(op='pad-right-zero',targetWidth=516)
 rule['scaling']='model-height'
 rule['targets']=builds[-2:]
 for j in range(4,7):
  target=inventory[tags[j]]
  if all(o['path'] in target and unit(target[o['path']])==o.get('targetWidth',rule['width']*len(o.get('order',[0]))//o.get('frames',1)) for o in rule['outputs']):
   rule['targets'].append(builds[j-1])
for j,t in enumerate(tags[1:],1):
 target=inventory[t]
 existing={(p,r['width']) for r in data['recipes'] if builds[j-1] in r['targets'] for p in r['inputs']}
 for source in tags[:j]:
  for p,size in inventory[source].items():
   a=unit(size)
   if not (a in (256,512,513,514,515,516,3072) and (p,a) not in existing):continue
   q=destination(p,j>=7) if j>=4 else p
   if q not in target:continue
   b=unit(target[q])
   if p==q and a==b:continue
   if p in target and p!=q and p!='img/body/rightarmidle.png' and not (p.startswith(('img/face/','img/clothes/')) and j>=4):continue
   if a!=b and not (512<=a<=516 and 512<=b<=516 or {a,b}=={256,512} and 'right-arm-' in q):continue
   rows[p,q,a,b]|=1<<(j-1)
data['migrations']={'builds':builds,'rows':[[*k,v] for k,v in sorted(rows.items())]}
file.write_text(json.dumps({k:v for k,v in data.items() if k!='migrations'},ensure_ascii=False,indent=2)[:-2]+',\n  "migrations": {"scaling":"model-height","builds": '+json.dumps(builds)+', "rows": [\n'+',\n'.join('    '+json.dumps(r,ensure_ascii=False) for r in data['migrations']['rows'])+'\n  ]}\n}\n','utf8',newline='\n')
for i,t in enumerate(tags[1:]):
 print(t,collections.Counter(p.split('/')[1] for (p,q,a,b),mask in rows.items() if mask&(1<<i)))
