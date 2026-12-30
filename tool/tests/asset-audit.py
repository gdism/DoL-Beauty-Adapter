import os,concurrent.futures,importlib.util,io,json,sys,tempfile,unittest,warnings,zipfile
from pathlib import Path
from unittest import mock
from PIL import Image
TMP=Path(os.environ.get('DBM_AUDIT_TEST_TMP',Path(__file__).resolve().parents[1]/'reports/audit-tmp')).resolve();TMP.mkdir(parents=True,exist_ok=True)
MODULE=Path(__file__).resolve().parents[1]/'tools/asset_audit.py'
spec=importlib.util.spec_from_file_location('asset_audit',MODULE);A=importlib.util.module_from_spec(spec);spec.loader.exec_module(A)
sys.path.insert(0,str(MODULE.parent));import asset_review as R
def png(color='red',level=6):
 out=io.BytesIO();Image.new('RGBA',(16,8),color).save(out,format='PNG',compress_level=level);return out.getvalue()
def gif(duration=100,second='blue'):
 out=io.BytesIO();images=[Image.new('RGBA',(16,8),c)for c in ['red',second]];images[0].save(out,format='GIF',save_all=True,append_images=images[1:],duration=duration,loop=0);return out.getvalue()
def manifest(id,files):return dict(id=id,files=[dict(path=p,bytes=len(b),sha256=A.digest(b))for p,b in files.items()],directories=['img'],inventoryComplete=True,manifestSha256=id)
class AuditTests(unittest.TestCase):
 def test_rgba_equivalence_and_animation_all_frames_timing(self):
  a,b=A.feature(png(level=0)),A.feature(png(level=9));self.assertEqual(a['rgbaSequenceSha256'],b['rgbaSequenceSha256'])
  self.assertNotEqual(A.feature(gif())['rgbaSequenceSha256'],A.feature(gif(second='green'))['rgbaSequenceSha256'])
  self.assertNotEqual(A.feature(gif())['rgbaSequenceSha256'],A.feature(gif(duration=200))['rgbaSequenceSha256'])
  self.assertEqual(A.feature(gif())['frames'],2)
 def test_all_folders_hidden_nonimages_empty_and_extensionless(self):
  with tempfile.TemporaryDirectory(dir=TMP)as d:
   root=Path(d)/'img';(root/'a/b').mkdir(parents=True);(root/'empty').mkdir();(root/'a/b/.hidden').write_text('hello');(root/'tool.bat').write_text('do not execute');(root/'marker').write_bytes(png())
   source=A.Source(dict(id='a',root=str(root)))
   with concurrent.futures.ThreadPoolExecutor(2)as pool:r=A.scan_source(source,pool)
   self.assertTrue(r['inventoryComplete']);self.assertEqual(r['fileCount'],3);self.assertIn('img/empty',r['directories']);self.assertTrue(next(x for x in r['files']if x['path']=='img/marker')['imageCandidate'])
 def test_change_accounting_unique_draft_and_transparent_ambiguity(self):
  red,blank=png(),png((0,0,0,0));old={'img/old.png':red,'img/x.png':blank,'img/y.png':blank,'img/same.txt':b'1'};new={'img/new.png':red,'img/z.png':blank,'img/same.txt':b'2','img/added.dat':b'3'}
  features={A.digest(b):A.feature(b)for b in [red,blank]};diff=A.correspondence(manifest('a',old),manifest('b',new),features)
  self.assertEqual(diff['ruleDrafts'][0]['source'],'img/old.png');self.assertFalse(diff['ruleDrafts'][0]['certified']);self.assertEqual(len(diff['ruleDrafts']),1)
  duplicate=next(g for g in diff['exactContentGroups']if len(g['sources'])==2);self.assertFalse(duplicate['bijective'])
  self.assertEqual(diff['modified'][0]['path'],'img/same.txt');self.assertEqual(diff['unresolvedAdded'],['img/added.dat','img/z.png']);self.assertEqual(len(diff['unresolvedRemoved']),2)
  self.assertTrue(diff['fileAccountingComplete']);self.assertFalse(diff['certifiedForRuntime'])
 def test_reencoding_does_not_become_art_change(self):
  a,b=png(level=0),png(level=9);diff=A.correspondence(manifest('a',{'img/a.png':a}),manifest('b',{'img/a.png':b}),{A.digest(a):A.feature(a),A.digest(b):A.feature(b)})
  self.assertIn('encoding-or-file-metadata-only',diff['modified'][0]['changeKinds'])
 def test_zip_case_aliases_preserved_and_directory_discrepancy(self):
  with tempfile.TemporaryDirectory(dir=TMP)as d:
   p=Path(d);zpath=p/'input.zip'
   with zipfile.ZipFile(zpath,'w')as z:z.writestr('img/A.png',png());z.writestr('img/a.png',png('blue'));z.writestr('img/.keep',b'')
   source=A.Source(dict(id='case',archive=str(zpath),archiveSha256=A.file_hash(zpath)))
   try:
    with concurrent.futures.ThreadPoolExecutor(2)as pool:
     r=A.scan_source(source,pool);root=p/'manual/img';root.mkdir(parents=True);(root/'a.png').write_bytes(png('blue'));check=A.verify_directory(root,r,pool)
    self.assertEqual(r['fileCount'],3);self.assertEqual(len(r['portabilityWarnings']),1);self.assertFalse(check['matchesArchive']);self.assertIn('img/A.png',check['missing'])
   finally:source.close()
 def test_bad_archive_hash_unsafe_or_duplicate_members_refused(self):
  with tempfile.TemporaryDirectory(dir=TMP)as d:
   p=Path(d)/'input.zip'
   with zipfile.ZipFile(p,'w')as z:z.writestr('img/a.png',png())
   with self.assertRaisesRegex(ValueError,'sha256-mismatch'):A.Source(dict(id='bad',archive=str(p),archiveSha256='0'*64))
   with zipfile.ZipFile(p,'w')as z:z.writestr('../escape',b'1');z.writestr('img/a.png',png())
   with self.assertRaisesRegex(ValueError,'unsafe-archive'):A.Source(dict(id='bad',archive=str(p),archiveSha256=A.file_hash(p)))
   with warnings.catch_warnings():
    warnings.simplefilter('ignore')
    with zipfile.ZipFile(p,'w')as z:z.writestr('img/a.png',b'a');z.writestr('img/a.png',b'b')
   with self.assertRaisesRegex(ValueError,'duplicate-archive'):A.Source(dict(id='bad',archive=str(p),archiveSha256=A.file_hash(p)))
 def test_mutation_and_read_failure_never_report_full_inventory(self):
  with tempfile.TemporaryDirectory(dir=TMP)as d:
   root=Path(d)/'img';root.mkdir();(root/'a.png').write_bytes(png());source=A.Source(dict(id='a',root=str(root)));(root/'new.dat').write_bytes(b'new');self.assertFalse(source.stable())
   source.hash_entry=lambda name:(_ for _ in ()).throw(PermissionError('synthetic read denied'))
   with concurrent.futures.ThreadPoolExecutor(2)as pool:r=A.scan_source(source,pool)
   self.assertFalse(r['inventoryComplete']);self.assertTrue(any('synthetic read denied'in x['error']for x in r['errors']))
 def test_complete_three_node_chain_and_content_cache(self):
  with tempfile.TemporaryDirectory(dir=TMP)as d:
   p=Path(d);descriptors=[]
   for i in range(3):
    root=p/'inputs'/str(i)/'img';root.mkdir(parents=True);(root/('stage'+str(i)+'.png')).write_bytes(png());(root/'.hidden').write_text('metadata');descriptors.append(dict(id='v'+str(i),root=str(root)))
   config=p/'config.json';config.write_text(json.dumps(dict(schemaVersion=1,versions=descriptors)));cache=p/'cache/features.sqlite3'
   first=A.run(config,p/'run1',cache,2);second=A.run(config,p/'run2',cache,2)
   self.assertEqual(first['filesScanned'],6);self.assertEqual(len(first['edges']),2);self.assertEqual(first['newDecodes'],1);self.assertEqual(second['newDecodes'],0);self.assertEqual(second['cacheHits'],1)
   self.assertTrue(all(e['fileAccountingComplete']for e in second['edges']));self.assertFalse(second['certifiedForRuntime'])
   review=R.compile_review(p/'run2/chain.json',p/'review2');self.assertEqual(review['totalUniqueDrafts'],2);self.assertFalse(review['certifiedForRuntime'])
   damaged=p/'run2/v0.manifest.json';value=json.loads(damaged.read_text(encoding='utf8'));value['files'][0]['sha256']='tampered';damaged.write_text(json.dumps(value))
   with self.assertRaisesRegex(ValueError,'integrity-mismatch'):R.compile_review(p/'run2/chain.json',p/'bad-review')
   (Path(descriptors[1]['root'])/'stage1.png').write_bytes(png('blue'));third=A.run(config,p/'run3',cache,2);self.assertEqual(third['newDecodes'],1)
   with self.assertRaises(FileExistsError):A.run(config,p/'run3',cache,2)
   with self.assertRaisesRegex(ValueError,'inside-input'):A.run(config,Path(descriptors[0]['root'])/'out',cache,2)
 def test_corrupt_image_still_in_file_inventory_and_analysis_error_explicit(self):
  self.assertEqual(A.feature(b'not a valid png')['status'],'decode-error')
 def test_candidate_comparisons_are_bounded_for_large_shape_bucket(self):
  old={'img/old/p'+str(i)+'.png':str(i).encode()for i in range(10)}
  new={'img/new/p'+str(i)+'.png':('new'+str(i)).encode()for i in range(1000)}
  features={A.digest(b):dict(status='decoded',width=16,height=8,frames=1,firstFrameDHash='0'*16)for b in list(old.values())+list(new.values())}
  with mock.patch.object(A.difflib,'SequenceMatcher',wraps=A.difflib.SequenceMatcher)as compare:
   diff=A.correspondence(manifest('a',old),manifest('b',new),features)
  self.assertLessEqual(compare.call_count,10*300);self.assertEqual(len(diff['unresolvedAdded']),1000)
  self.assertTrue(all(p['searchTruncated']for p in diff['heuristicCandidates']))
 def test_numeric_and_folder_families_require_matching_parameter_values(self):
  self.assertEqual(R.family_key('img/breasts1.png','img/breasts-1.png'),R.family_key('img/breasts2.png','img/breasts-2.png'))
  self.assertEqual(R.family_key('img/old/a.png','img/new/a.png'),R.family_key('img/old/b.png','img/new/b.png'))
  self.assertEqual(R.family_key('img/old/1.png','img/new/2.png')[0],'individual-path')
if __name__=='__main__':unittest.main()
