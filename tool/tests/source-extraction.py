from pathlib import Path
import hashlib, importlib.util, json, tempfile, unittest, zipfile

tool = Path(__file__).resolve().parents[1] / 'tools' / 'extract_source_contracts.py'
spec = importlib.util.spec_from_file_location('extract_source_contracts', tool)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class Extract(unittest.TestCase):
    def setUp(self):
        reports = Path(__file__).resolve().parents[1] / 'reports'
        reports.mkdir(exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=reports, prefix='extract-test-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def fixture(self, script, archive_hash=None):
        archive = self.root / 'game.zip'
        with zipfile.ZipFile(archive, 'w') as z:
            z.writestr('Degrees of Lewdity.html', '<script id="twine-user-script">' + script + '</script>')
        config = self.root / 'config.json'
        config.write_text(json.dumps(dict(versions=[dict(id='v1', archive='game.zip', archiveSha256=archive_hash or hashlib.sha256(archive.read_bytes()).hexdigest())])), encoding='utf8')
        return config

    def test_extract_normalizes_lines_without_executing(self):
        script = '/* twine-user-script #1: "game\\\\model.js" */\r\nthrow Error("never execute 😀");\r\n'
        result = module.extract(self.fixture(script), self.root / 'out')
        version = result['versions'][0]
        self.assertEqual(version['userScriptLength'], len(script.replace('\r\n', '\n').strip().encode('utf-16-le')) // 2)
        self.assertEqual((self.root / 'out' / version['modules'][0]['file']).read_text(encoding='utf8'), 'throw Error("never execute 😀");')
        with self.assertRaises(FileExistsError):
            module.extract(self.root / 'config.json', self.root / 'out')

    def test_archive_integrity_failure_creates_no_output(self):
        with self.assertRaisesRegex(ValueError, 'archive-integrity'):
            module.extract(self.fixture('x', '0' * 64), self.root / 'out')
        self.assertFalse((self.root / 'out').exists())

    def test_missing_markers_never_produces_complete_index(self):
        with self.assertRaisesRegex(ValueError, 'missing-source-module'):
            module.extract(self.fixture('x'), self.root / 'out')
        self.assertFalse((self.root / 'out' / 'index.json').exists())

    def test_traversal_version_id_is_rejected_before_writing(self):
        config = self.fixture('x')
        data = json.loads(config.read_text(encoding='utf8'))
        data['versions'][0]['id'] = '..'
        config.write_text(json.dumps(data), encoding='utf8')
        with self.assertRaisesRegex(ValueError, 'unsafe-or-duplicate-version-id'):
            module.extract(config, self.root / 'out')
        self.assertFalse((self.root / 'out').exists())


if __name__ == '__main__':
    unittest.main()
