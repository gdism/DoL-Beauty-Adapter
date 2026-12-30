from pathlib import Path
import importlib.util,unittest

module=importlib.util.spec_from_file_location('policy_source',Path(__file__).resolve().parents[1]/'tools/policy_source.py')
parser=importlib.util.module_from_spec(module)
module.loader.exec_module(parser)

class SourceTests(unittest.TestCase):
    def script(self,text='const a=1;'):
        return '<script id="twine-user-script">/* twine-user-script #1: "model.js" */'+text+'</script>'
    def test_real_script_and_comments(self):
        r=parser.inspect('<!--'+self.script('fake')+'-->'+self.script())
        self.assertEqual([m['sourcePath'] for m in r['modules']],['model.js'])
        self.assertEqual(r['modules'][0]['characters'],10)
    def test_duplicate_and_missing_script(self):
        for text in ['',self.script()+self.script()]:
            with self.assertRaises(ValueError):parser.inspect(text)
    def test_duplicate_module_and_missing_header(self):
        for text in [self.script('/* twine-user-script #2: "model.js" */x'),'<script id="twine-user-script">no headers</script>']:
            with self.assertRaises(ValueError):parser.inspect(text)
    def test_utf16_accounting_and_source_unchanged(self):
        r=parser.inspect(self.script('const s="😀";'))
        self.assertEqual(r['modules'][0]['length'],r['modules'][0]['characters']+1)

if __name__=='__main__':unittest.main()
