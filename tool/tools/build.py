from pathlib import Path
import json,zipfile,io,base64,re,hashlib,sys,argparse
from dolhtml import Passages
parser=argparse.ArgumentParser();parser.add_argument("--fixture",action="store_true");parser.add_argument("--twee-entry",action="store_true");args=parser.parse_args()
P=Path(__file__).resolve().parents[1]
(P/'dist').mkdir(exist_ok=True)
def zipped(files):
 b=io.BytesIO()
 with zipfile.ZipFile(b,'w',zipfile.ZIP_DEFLATED) as z:
  for name,data in files.items():
   info=zipfile.ZipInfo(name,(2026,10,12,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED;z.writestr(info,data)
 return b.getvalue()
def embed(data,name):
 src=(P/'fixtures-private/game-0.5.12.13/Degrees of Lewdity.html').read_text(encoding='utf8')
 m=re.search(r'window\.modDataValueZipList\s*=\s*(\[.*?\])\s*;',src,re.S)
 a=json.loads(m.group(1));a.extend(base64.b64encode(d).decode() for d in data)
 out=src[:m.start(1)]+json.dumps(a,separators=(',',':'))+src[m.end(1):]
 (P/'fixtures-private/game-0.5.12.13'/name).write_text(out,encoding='utf8',newline='')
boot=dict(name='DoLBeautyManager',version='0.2.0',styleFileList=[],scriptFileList_inject_early=['bootstrap.js'],scriptFileList=['vendor.js','config.js','engine.js','version-chain.js','version-contracts.js','delivery-plan.js','delivery-catalogs.js','workspace.js','archive.js','sources.js','rules.js','diagnostics.js','baseline.js','host-identity.js','profiles.js','host.js','workflow.js','application-policy.js','result-selection.js','result-export.js','legacy-ui.js','ui-state.js','ui.js','manager.js'],tweeFileList=[],imgFileList=[],addonPlugin=[],dependenceInfo=[dict(modName='ModLoader',version='>=2.100.0')])
vendor='(()=>{const module={exports:{}};const exports=module.exports;'+(P/'vendor/jszip/jszip.min.js').read_text(encoding='utf8')+';window.DBMZip=module.exports;})();'
files={'boot.json':json.dumps(boot,ensure_ascii=False,indent=2),'vendor.js':vendor,'manager.js':(P/'src/manager.js').read_bytes(),'host.js':(P/'src/host.js').read_bytes(),'bootstrap.js':(P/'src/bootstrap.js').read_bytes(),'LICENSE-JSZip.txt':(P/'vendor/jszip/LICENSE.markdown').read_bytes()}
for name in ['engine.js','version-chain.js','version-contracts.js','delivery-plan.js','delivery-catalogs.js','workspace.js','archive.js','sources.js','rules.js','diagnostics.js','baseline.js','host-identity.js','profiles.js','workflow.js','application-policy.js','result-selection.js','result-export.js','legacy-ui.js','ui-state.js','ui.js']:files[name]=(P/'src'/name).read_bytes()
profiles=[]
for v in ['0.5.8.9','0.5.10.12','0.5.11.9','0.5.12.13']:
 d=json.loads((P/'versions'/v/'profile.json').read_text(encoding='utf8'));profiles.append({k:d[k]for k in ['version','rendererProfileHash','rendererWhitelist']})
for v in ['0.5.8.9','0.5.10.12','0.5.11.9','0.5.12.13']:
 profiles.append(json.loads((P/'versions'/v/'runtime-profile.json').read_text(encoding='utf8')))
certified=P/'versions/certified';packs=[json.loads(f.read_text(encoding='utf8'))for f in sorted(certified.glob('*.json'))]if certified.exists()else []
worker_source='self.window=self;(()=>{const module={exports:{}};const exports=module.exports;'+(P/'vendor/jszip/jszip.min.js').read_text(encoding='utf8')+';self.DBMWorkerZip=module.exports;})();\n'+(P/'src/zip-worker.js').read_text(encoding='utf-8-sig')
chains=[json.loads(f.read_text(encoding="utf8"))for f in sorted((P/"versions/schema-chain").glob("*.json"))]
delivery_registry=json.loads((P/'versions/delivery/registry.json').read_text(encoding='utf8'))
delivery_registry.update(json.loads((P/'versions/delivery/changes.json').read_text(encoding='utf8')))
def compile_registry(registry):
 # Preserve contract presence separately from reachability. Missing links stay missing.
 layouts=[]; entries=[]
 for entry in registry['entries']:
  c=entry['catalog']; versions=c['versions']; links={}; changes=[]
  components={row['id']:row['contracts'] for row in c['components']}
  for edge in c['edges']:
   key=edge['component']; a,b=edge['from'],edge['to']; i=versions.index(a)
   if (versions[i+1]!=b or edge['operation']!='preserve-layout'
       or edge['status']!='source-reviewed'):raise ValueError('unsupported compact edge')
   if components[key][a]!=components[key][b]:
    changes.append({k:edge[k] for k in ('id','component','from','to','operation','status')})
   else:links[key]=links.get(key,0)|(1<<i)
  rows=[]
  for key,contracts in components.items():
   groups={}
   for node,contract in contracts.items():
    if list(contract['slots'])!=['asset']:raise ValueError('multi-slot compact contract')
    slot=contract['slots']['asset']; shape={k:v for k,v in slot.items() if k!='path'}
    if shape not in layouts:layouts.append(shape)
    group=(slot['path'],layouts.index(shape))
    groups[group]=groups.get(group,0)|(1<<versions.index(node))
   rows.append([key,links.get(key,0),[[p,mask,layout] for (p,layout),mask in groups.items()]])
  entries.append(dict(id=c['id'],versions=versions,rows=rows,changes=changes,source=entry['projectedCatalogHash']))
 runtime=dict(schemaVersion=1,id=registry['id'],nodes=registry['nodes'],entries=entries,
              layouts=layouts,recipes=registry['recipes'],migrations=registry['migrations'],compact=1)
 raw=json.dumps(runtime,ensure_ascii=False,separators=(',',':')).encode()
 runtime['digest']=hashlib.sha256(raw).hexdigest()
 return runtime
delivery_registry=compile_registry(delivery_registry)
application_policies=[json.loads(f.read_text(encoding='utf8')) for f in sorted((P/'versions/application').glob('*.json'))]
implementation_files=['src/application-policy.js','src/manager.js','src/workspace.js','src/delivery-plan.js','src/delivery-catalogs.js','src/workflow.js','src/result-selection.js','src/result-export.js','src/engine.js','src/version-chain.js','src/version-contracts.js','tools/compile-application-policy.cjs','tools/policy_source.py','tools/source-contracts.cjs','tools/frame-contracts.cjs','tools/native-host.cjs','tools/build.py','vendor/acorn/acorn.js','vendor/pngjs/browser.js']
implementation_hashes={name:hashlib.sha256((P/name).read_bytes()).hexdigest() for name in implementation_files}
# Stale evidence is recorded without granting a verified grade or forbidding unknown use.
application_evidence_status=[dict(id=p['id'],status='current' if p.get('implementation')==implementation_hashes else 'stale-implementation') for p in application_policies]
config=dict(deliveryRegistry=delivery_registry,deliveryCatalogHash=hashlib.sha256(json.dumps(delivery_registry,sort_keys=True,separators=(',',':')).encode()).hexdigest(),workspaceUsagePolicy=dict(id='warn-and-deliver-v1',unknown='allow-with-warning',incompatible='block-affected-items'),applicationEvidenceStatus=application_evidence_status,applicationImplementationHashes=implementation_hashes,applicationPolicies=application_policies,applicationPolicyHash=hashlib.sha256(json.dumps(application_policies,sort_keys=True,separators=(',',':')).encode()).hexdigest(),hostIdentities=json.loads((P/'versions/host-identities.json').read_text(encoding='utf8')),versionChains=chains,zipWorkerSource=worker_source,stateCatalogs=[json.loads((P/'versions/0.5.12.13/state-catalog.json').read_text(encoding='utf8'))],profiles=profiles,rulePacks=packs,baselines=[json.loads((P/'versions/0.5.12.13/baseline.json').read_text(encoding='utf8'))]if(P/'versions/0.5.12.13/baseline.json').exists()else [],ruleCatalogHash=hashlib.sha256(json.dumps(packs,sort_keys=True,separators=(',',':')).encode()).hexdigest())
if args.twee_entry:
 placeholder='<button type="button" data-dol-beauty-owner="DoLBeautyManager" data-dbm-origin="twee" style="display:block;width:100%;box-sizing:border-box">美化管理</button>'
 replacements=[];anchors={}
 catalogs=[P/'versions'/v/'anchors.json' for v in ['0.5.8.9','0.5.10.12','0.5.11.9','0.5.12.13']]+[P/'versions/0.5.12.13/runtime-anchors.json']
 for catalog in catalogs:
  d=json.loads(catalog.read_text(encoding='utf8'))
  for kind,passage in [('home','Widgets Clothing Caption'),('ingame','StoryCaption')]:
   a=d[kind]
   if a['matchCount']!=1 or not a['inMemoryStructureValidated']:raise ValueError('unverified-entry-anchor')
   anchors.setdefault(passage,set()).add(a['anchor'])
 for passage,items in anchors.items():
  escaped=[''.join('\\'+c if c in '\\^$.*+?()[]{}|' else c for c in text) for text in sorted(items)]
  replacements.append(dict(passage=passage,findRegex='(?:'+'|'.join(escaped)+')',replace='$&'+placeholder,all=False))
 boot['addonPlugin'].append(dict(modName='TweeReplacer',addonName='TweeReplacerAddon',modVersion='^1.7.0',params=replacements))
 files['boot.json']=json.dumps(boot,ensure_ascii=False,indent=2)
files['config.js']='window.DBMConfig='+json.dumps(config,ensure_ascii=False,separators=(',',':'))+';'
files['vendor.js']+='\n(()=>{const module={exports:{}};const exports=module.exports;'+(P/'vendor/pngjs/browser.js').read_text(encoding='utf8')+';window.DBMPNG=module.exports;})();'
files['LICENSE-pngjs.txt']=(P/'vendor/pngjs/LICENSE').read_bytes()
files['vendor.js']+='\n(()=>{const module={exports:{}};const exports=module.exports;'+(P/'vendor/json5/index.min.js').read_text(encoding='utf8')+';window.DBMJSON5=module.exports;})();'
files['LICENSE-JSON5.txt']=(P/'vendor/json5/LICENSE.md').read_bytes()
name='DoLBeautyManager-Twee.mod.zip' if args.twee_entry else 'DoLBeautyManager.mod.zip'
b=zipped(files);(P/'dist'/name).write_bytes(b)
if args.fixture:
 source=(P/'fixtures-private/m0-source.mod.zip').read_bytes();embed([source,b],'m0-manager-twee.html' if args.twee_entry else 'm0-manager.html')
print(json.dumps(dict(file='dist/'+name,bytes=len(b),sha256=hashlib.sha256(b).hexdigest())))
