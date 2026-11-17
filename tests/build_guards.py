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
        shutil.copytree(ROOT / 'tools', self.stage / 'tools', ignore=shutil.ignore_patterns('__pycache__'))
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

    def generate_overlay(self):
        (self.stage/'build/data.json').write_text(json.dumps(self.synthetic),encoding='utf-8')
        subprocess.run(['python','tools/quick_bank.py','--input','build/data.json','--output','build/quick.generated.json','--report','build/quick.coverage.json'],cwd=self.stage,check=True,capture_output=True)

    def test_coverage_gate_refuses_bank_without_bound_questions(self):
        (self.stage/'build/data.json').write_text(json.dumps(self.synthetic),encoding='utf-8')
        p=self.run_build('--require-full','--require-quick-coverage')
        self.assertNotEqual(p.returncode,0)
        self.assertFalse((self.stage/'dist/index.html').exists())

    def test_generated_overlay_passes_strict_full_build(self):
        self.generate_overlay()
        p=self.run_build('--require-full','--quick-bank','build/quick.generated.json','--require-quick-coverage')
        self.assertEqual(p.returncode,0,p.stderr)
        self.assertIn('source paragraphs mapped',p.stdout)

    def test_source_revision_rejects_stale_overlay_before_output(self):
        self.generate_overlay()
        self.synthetic['items'][0]['answer'][0]['text']+='版本变了'
        (self.stage/'build/data.json').write_text(json.dumps(self.synthetic),encoding='utf-8')
        p=self.run_build('--require-full','--quick-bank','build/quick.generated.json','--require-quick-coverage')
        self.assertNotEqual(p.returncode,0)
        self.assertFalse((self.stage/'dist/index.html').exists())

    def test_literal_coverage_cannot_pass_reviewed_practical_gate(self):
        self.generate_overlay()
        p=self.run_build('--require-full','--quick-bank','build/quick.generated.json','--require-quick-coverage','--require-practical-coverage')
        self.assertNotEqual(p.returncode,0)
        self.assertIn('practical coverage incomplete',p.stderr)

    def arena_fixture(self, judge_only=False):
        bank=json.loads((ROOT/'tests/fixtures/plain-questions.json').read_text(encoding='utf-8'))
        if judge_only:bank['items']=[bank['items'][2]]
        for item in bank['items']:
            questions=item.pop('teachingQuestions')
            if judge_only:questions=[q for q in questions if q['kind']=='judge']
            source=json.dumps({'question':item['question'],**{k:[b['text'] for b in item[k]] for k in ['answer','steps','special']}},ensure_ascii=False,separators=(',',':'))
            item['quickQuiz']={'sourceText':source,'questions':questions}
        (self.stage/'build/data.json').write_text(json.dumps(bank),encoding='utf-8')

    def test_judgments_alone_cannot_pass_arena_recall_gate(self):
        self.arena_fixture(judge_only=True)
        p=self.run_build('--require-full','--require-practical-coverage','--require-arena-ready')
        self.assertNotEqual(p.returncode,0)
        self.assertIn('可独立回忆',p.stderr)
        self.assertFalse((self.stage/'dist/index.html').exists())

    def test_reviewed_independent_questions_pass_arena_gate(self):
        self.arena_fixture()
        p=self.run_build('--require-full','--expected-count','3','--require-practical-coverage','--require-arena-ready','--compress')
        self.assertEqual(p.returncode,0,p.stderr)

    def test_compressed_raw_size_guard_and_repeatability(self):
        (self.stage/'build/data.json').write_text(json.dumps(self.synthetic),encoding='utf-8')
        first=self.run_build('--compress');self.assertEqual(first.returncode,0,first.stderr)
        initial=(self.stage/'dist/index.html').read_bytes()
        import re,base64
        encoded=re.search(rb'<script id="bank-data"[^>]*>(.*?)</script>',initial,re.S)[1]
        self.assertEqual(base64.b64decode(encoded)[4:8],bytes(4))
        second=self.run_build('--compress');self.assertEqual(second.returncode,0,second.stderr)
        self.assertEqual(initial,(self.stage/'dist/index.html').read_bytes())
        huge=dict(self.synthetic);huge['padding']='x'*(9*1024*1024)
        (self.stage/'build/data.json').write_text(json.dumps(huge),encoding='utf-8')
        self.assertNotEqual(self.run_build('--compress').returncode,0)

if __name__=='__main__':
    unittest.main()
