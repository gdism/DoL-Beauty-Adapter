from pathlib import Path
import unittest,importlib.util,json,zipfile,io,contextlib,tempfile
ROOT=Path(__file__).resolve().parents[1];spec=importlib.util.spec_from_file_location('dbm_base_identity',ROOT/'tools/base-identity.py');B=importlib.util.module_from_spec(spec);spec.loader.exec_module(B)
WORK=ROOT/'reports/test-runs';WORK.mkdir(parents=True,exist_ok=True)
SCRIPT='/* twine-user-script #1: "game/test.js" */\nfunction untouched(){throw Error("source must not run");}'
def html(mod='a',extra=''):
 return '<!doctype html><html><head><script type="text/javascript">window.modDataValueZipList = '+json.dumps([mod])+';</script><script id="twine-user-script" type="text/twine-javascript">'+SCRIPT+'</script></head><body>'+extra+'</body></html>'
def archive(entries):
 out=io.BytesIO()
 with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED)as z:
  for name,data in entries:z.writestr(name,data)
 return out.getvalue()
class TestBaseIdentity(unittest.TestCase):
 def test_core_only_one_specific_array_excluded(self):
  a,b=B.core(html('a')),B.core(html('different'))
  self.assertEqual(a['normalizedHtmlSha256'],b['normalizedHtmlSha256']);self.assertNotEqual(a['embeddedModList'],b['embeddedModList']);self.assertEqual(a['userScriptSha256'],B.sha(SCRIPT.encode()));self.assertEqual(len(a['modules']),1)
  self.assertNotEqual(a['normalizedHtmlSha256'],B.core(html('a','<img src="other">'))['normalizedHtmlSha256'])
 def test_lf_normalization(self):
  a=html('a').replace('><','>\n<');self.assertEqual(B.core(a)['normalizedHtmlSha256'],B.core(a.replace('\n','\r\n'))['normalizedHtmlSha256'])
 def test_invalid_masks(self):
  for source in [html().replace('window.modDataValueZipList = ["a"];','window.modDataValueZipList = [1];'),html().replace('window.modDataValueZipList = ["a"];','if(false){window.modDataValueZipList = ["a"];}'),html().replace('window.modDataValueZipList = ["a"];','/*comment*/window.modDataValueZipList = ["a"];'),html().replace('type="text/javascript"','type="application/json"'),html().replace('</head>','<script>window.modDataValueZipList=[];</script></head>'),html().replace('<head>','<head><!--').replace('</head>','--></head>')]:
   with self.subTest(source=source[:60]):
    with self.assertRaises((ValueError,json.JSONDecodeError)):B.core(source)
 def test_script_shape_and_source_headers(self):
  for source in [html().replace('id="twine-user-script"','id="other"'),html().replace('type="text/javascript"','type="text/javascript" type="text/javascript"'),html().replace('game/test.js','no-marker.txt'),html().replace('</body>','<script/></body>')]:
   with self.assertRaises(ValueError):B.core(source)
 def test_complete_img_inventory(self):
  raw=archive([('img/.hidden',b''),('img/a/raw.bin',b'nonimage'),('img/empty/',b''),('other.txt',b'ignore')])
  with zipfile.ZipFile(io.BytesIO(raw))as z:r=B.inventory(z)
  self.assertEqual([x['path']for x in r['files']],['img/.hidden','img/a/raw.bin']);self.assertEqual(r['directories'],['img','img/a','img/empty']);self.assertEqual(r['files'][0]['sha256'],B.sha(b''));self.assertEqual(r['bytes'],8)
 def test_unsafe_and_colliding_members(self):
  for entries in [[('img/../x',b'1')],[('img/x',b'a'),('img/x',b'b')],[('img/x',b'a'),('img/x/y',b'a')],[('IMG/x',b'a')]]:
   with zipfile.ZipFile(io.BytesIO(archive(entries)))as z:
    with self.assertRaises(ValueError):B.inventory(z)
 def test_case_ambiguity_retained_without_windows_claim(self):
  with zipfile.ZipFile(io.BytesIO(archive([('img/A/x',b'a'),('img/a/y',b'b')])))as z:r=B.inventory(z)
  self.assertFalse(r['caseExactMappingSafe']);self.assertEqual(len(r['files']),2);self.assertEqual(r['caseCollisions'][0]['paths'],['img/A','img/a']);self.assertEqual(r['caseAmbiguousFiles'],['img/A/x','img/a/y'])
 def test_budgets_and_special_entries(self):
  with zipfile.ZipFile(io.BytesIO(archive([('img/x',b'123')])))as z:
   with self.assertRaises(ValueError):B.inventory(z,max_bytes=2)
   with self.assertRaises(ValueError):B.inventory(z,max_members=0)
  entry=zipfile.ZipInfo('img/link');entry.create_system=3;entry.external_attr=0o120777<<16;raw=archive([(entry,b'target')])
  with zipfile.ZipFile(io.BytesIO(raw))as z:
   with self.assertRaises(ValueError):B.inventory(z)
 def test_pair_differences_not_hidden(self):
  def row(data,extra=''):
   with zipfile.ZipFile(io.BytesIO(archive([('img/x',data)])))as z:tree=B.inventory(z)
   return {'version':'test','core':B.core(html('a',extra)),'inventory':tree}
  a,b=row(b'a'),row(b'b');r=B.compare(a,b);self.assertFalse(r['baseSnapshotIdentical']);self.assertEqual(r['changes']['changed'],['img/x']);self.assertFalse(B.compare(a,row(b'a','changed'))['baseSnapshotIdentical']);self.assertTrue(B.compare(a,a)['baseSnapshotIdentical'])
 def test_full_fixed_verification(self):
  work=Path(tempfile.mkdtemp(prefix='base-identity-',dir=WORK));versions=[];scan=[]
  for i in range(2):
   text=html(str(i));raw=archive([('Degrees of Lewdity.html',text.encode()),('img/.hidden',b''),('img/raw.bin',b'art-data'),('img/empty/',b'')]);name=str(i)+'.zip';(work/name).write_bytes(raw);c=B.core(text);version={'id':'v'+str(i),'archiveSha256':B.sha(raw),'buildArtifactSha256':B.sha(text.encode()),'userScriptSha256':c['userScriptSha256'],'userScriptLength':c['userScriptLength'],'modules':[{'sourcePath':k,**v}for k,v in c['modules'].items()]};versions.append(version);scan.append({'id':version['id'],'archive':name,'archiveSha256':version['archiveSha256']})
  (work/'index.json').write_text(json.dumps({'versions':versions}),encoding='utf8');(work/'scan.json').write_text(json.dumps({'versions':scan}),encoding='utf8');(work/'spec.json').write_text(json.dumps({'sourceIndex':'index.json','scanConfig':'scan.json'}),encoding='utf8')
  with contextlib.redirect_stdout(io.StringIO()):r=B.verify(work/'spec.json',work/'out')
  self.assertEqual(r['status'],'passed-base-snapshot-comparison');self.assertTrue(r['pairs'][0]['baseSnapshotIdentical']);self.assertFalse(r['pairs'][0]['sameEmbeddedModList']);self.assertFalse(r['defaultAdmissionChanged'])
  with self.assertRaises(FileExistsError):B.verify(work/'spec.json',work/'out')
  (work/'0.zip').write_bytes(b'changed')
  with self.assertRaisesRegex(ValueError,'integrity'):B.verify(work/'spec.json',work/'bad')
  self.assertFalse((work/'bad').exists())
if __name__=='__main__':unittest.main()
