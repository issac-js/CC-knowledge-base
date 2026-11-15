"""Production guard checks with synthetic data, never the local full bank."""
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]

class BuildGuards(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.stage = Path(self.temp.name)
        shutil.copytree(ROOT / 'src', self.stage / 'src')
        shutil.copyfile(ROOT / 'build.py', self.stage / 'build.py')
        (self.stage / 'build').mkdir()
        self.synthetic = {'source': {'code': 'SYNTHETIC'}, 'topics': [{'id':'test','name':'合成测试'}],
                          'items': [{'id':'SYN','title':'合成','topic':'test','question':'合成测试题','answer':[{'text':'合成答案'}]}]}
        (self.stage/'build/data.sample.json').write_text(json.dumps(self.synthetic), encoding='utf-8')

    def tearDown(self):
        self.temp.cleanup()

    def run_build(self, *args):
        return subprocess.run(['python','build.py',*args], cwd=self.stage, capture_output=True, text=True)

    def test_require_full_never_falls_back_to_sample(self):
        p=self.run_build('--require-full')
        self.assertNotEqual(p.returncode,0)
        self.assertIn('缺少本地',p.stderr)
        self.assertFalse((self.stage/'dist/index.html').exists())

    def test_unexpected_count_blocks_output(self):
        (self.stage/'build/data.json').write_text(json.dumps(self.synthetic),encoding='utf-8')
        p=self.run_build('--require-full','--expected-count','107')
        self.assertNotEqual(p.returncode,0)
        self.assertFalse((self.stage/'dist/index.html').exists())

    def test_matching_authorized_full_build_succeeds(self):
        (self.stage/'build/data.json').write_text(json.dumps(self.synthetic),encoding='utf-8')
        p=self.run_build('--require-full','--expected-count','1')
        self.assertEqual(p.returncode,0,p.stderr)
        self.assertTrue((self.stage/'dist/index.html').exists())

if __name__=='__main__':
    unittest.main()
