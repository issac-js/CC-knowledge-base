"""Production guard checks with synthetic data, never the local full bank."""
import hashlib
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

    def test_sample_cannot_impersonate_approved_base(self):
        self.assertEqual(self.run_build('--compress').returncode, 0)
        source = self.stage/'dist'
        result = self.run_build('--from-v2953',str(source))
        self.assertNotEqual(result.returncode,0)
        self.assertIn('v2.9.53', result.stderr)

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

    def test_index_reports_shared_phrases_and_omits_dangling_related_links(self):
        import re
        first = self.synthetic['items'][0]
        first.update(related=['OTHER', 'ABSENT'], phrasings=['请问，样例怎么查？'])
        self.synthetic['items'].append({**first, 'id': 'OTHER', 'related': [], 'phrasings': ['样例怎么查']})
        path = self.stage/'build/data.json'
        source_text = json.dumps(self.synthetic, ensure_ascii=False)
        path.write_text(source_text, encoding='utf-8')
        result = self.run_build('--require-full')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('1 shared phrasing groups, 1 invalid related links removed', result.stdout)
        html = (self.stage/'dist/index.html').read_text(encoding='utf-8')
        bank = json.loads(re.search(r'<script id="bank-data"[^>]*>(.*?)</script>', html)[1])
        self.assertEqual(bank['items'][0]['related'], ['OTHER'])
        self.assertEqual(path.read_text(encoding='utf-8'), source_text)

    def test_reviewed_question_is_reassigned_without_editing_local_sources(self):
        import re
        (self.stage/'src/reviewed-phrase-owners.json').write_text(json.dumps([
            {'from':'SYN', 'to':'OTHER', 'phrase':'样例怎么查？', 'reason':'完整信息在另一条'}
        ]), encoding='utf-8')
        prior = self.synthetic['items'][0]
        prior['phrasings'] = ['样例怎么查？', '其他问法']
        self.synthetic['items'].append({**prior, 'id':'OTHER', 'phrasings':[]})
        path = self.stage/'build/data.json'
        original = json.dumps(self.synthetic, ensure_ascii=False)
        path.write_text(original, encoding='utf-8')
        p = self.run_build('--require-full')
        self.assertEqual(p.returncode, 0, p.stderr)
        html = (self.stage/'dist/index.html').read_text(encoding='utf-8')
        bank = json.loads(re.search(r'<script id="bank-data"[^>]*>(.*?)</script>', html)[1])
        self.assertEqual([item['phrasings'] for item in bank['items']], [['其他问法'], ['样例怎么查？']])
        self.assertEqual([item['answer'] for item in bank['items']], [item['answer'] for item in self.synthetic['items']])
        self.assertEqual(path.read_text(encoding='utf-8'), original)

    def test_offline_check_builds_browser_fixture_without_replacing_candidate_outputs(self):
        (self.stage/'build/data.json').write_text('private inputs are not read by the fixture build',encoding='utf-8')
        (self.stage/'dist').mkdir()
        previous = {
            'dist/index.html': b'candidate index',
            'dist/version.json': b'candidate manifest',
            'E118指挥中心业务知识库.html': b'candidate root copy'
        }
        for name, contents in previous.items():
            (self.stage/name).write_bytes(contents)
        p=subprocess.run(['python','-c','from tools.check import build_sample_fixture; build_sample_fixture()'],
                         cwd=self.stage,capture_output=True,text=True)
        self.assertEqual(p.returncode,0,p.stderr)
        for name, contents in previous.items():
            self.assertEqual((self.stage/name).read_bytes(), contents)
        fixture=(self.stage/'build/.browser-fixture/index.html').read_bytes()
        self.assertIn(b'SYNTHETIC',fixture)
        self.assertNotIn(b'private inputs',fixture)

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

    def test_manifest_identity_covers_same_length_css_and_template_changes(self):
        import hashlib,re
        (self.stage/'build/data.json').write_text(json.dumps(self.synthetic),encoding='utf-8')
        def build_identity():
            p=self.run_build('--compress');self.assertEqual(p.returncode,0,p.stderr)
            html=(self.stage/'dist/index.html').read_bytes()
            manifest=json.loads((self.stage/'dist/version.json').read_text())
            self.assertEqual(manifest['sha256'],hashlib.sha256(html).hexdigest())
            self.assertEqual(manifest['bytes'],len(html))
            self.assertIn(('const BUILD_ID = '+repr(manifest['buildId'])).encode(),html)
            return manifest['buildId'],len(html)
        first,size=build_identity()
        css=self.stage/'src/style.css';text=css.read_text();self.assertIn('#191624',text);css.write_text(text.replace('#191624','#191625',1))
        second,changed_size=build_identity();self.assertNotEqual(first,second);self.assertEqual(size,changed_size)
        template=self.stage/'src/template.html';text=template.read_text();template.write_text(text.replace('业务知识库','业务知识站',1))
        third,changed_size=build_identity();self.assertNotEqual(second,third);self.assertEqual(size,changed_size)
        fourth,_=build_identity();self.assertEqual(third,fourth)

    def test_reviewed_qa_sheet_requires_matching_source_and_unique_question(self):
        source = self.synthetic['items'][0]['answer'][0]['text']
        row = {
            'id': 'synthetic.rule', 'itemId': 'SYN', 'category': 'fee_time', 'intent': '合成规则',
            'scope': dict(place='本校', actor='测试用户', condition='合成条件', excluded='例外'),
            'forms': [[['问一问'], ['费用']]],
            'required': [{'pointId': 'answer:0', 'role': 'rule',
                          'sourceSha256': hashlib.sha256(source.encode()).hexdigest()}],
        }
        sheet = self.stage / 'build/qa.intents.json'
        def save(*rows):
            sheet.write_text(json.dumps({'schemaVersion': 1, 'rules': list(rows)}), encoding='utf-8')
        save(row)
        result = self.run_build('--qa-intents', str(sheet))
        self.assertEqual(result.returncode, 0, result.stderr)
        html = (self.stage / 'dist/index.html').read_bytes()
        save(row, {**row, 'id': 'synthetic.duplicate'})
        result = self.run_build('--qa-intents', str(sheet))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('问法撞到不同意图', result.stderr)
        save({**row, 'required': [{**row['required'][0], 'sourceSha256': '0'*64}]})
        result = self.run_build('--qa-intents', str(sheet))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('原文已变', result.stderr)
        self.assertEqual((self.stage / 'dist/index.html').read_bytes(), html)

    def test_reviewed_templates_keep_required_parts_and_unique_owners(self):
        source = self.synthetic['items'][0]['answer'][0]['text']
        row = {
            'id': 'synthetic.template', 'itemId': 'SYN', 'category': 'procedure', 'intent': '合成范围',
            'scope': dict(place='本校', actor='测试用户', condition='已办', excluded='未办'),
            'forms': [[['合成问法']]],
            'templates': [[['本校'], ['已办'], ['', '一般'], ['要交什么']]],
            'required': [{'pointId': 'answer:0', 'role': 'rule',
                          'sourceSha256': hashlib.sha256(source.encode()).hexdigest()}],
        }
        path = self.stage / 'build/qa.intents.json'

        def build(*rows):
            path.write_text(json.dumps({'schemaVersion': 1, 'rules': list(rows)}), encoding='utf-8')
            return self.run_build('--qa-intents', str(path))

        result = build(row)
        self.assertEqual(result.returncode, 0, result.stderr)
        result = build({**row, 'templates': [[['', '已办'], ['要交什么']]]})
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('至少须保留两个必填位置', result.stderr)
        result = build(row, {**row, 'id': 'synthetic.collision', 'forms': [[['另一问法']]]})
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('组合问句模板归属冲突', result.stderr)

    def test_compressed_raw_size_guard_and_repeatability(self):
        (self.stage/'build/data.json').write_text(json.dumps(self.synthetic),encoding='utf-8')
        first=self.run_build('--compress');self.assertEqual(first.returncode,0,first.stderr)
        initial=(self.stage/'dist/index.html').read_bytes()
        import re,base64
        encoded=re.search(rb'<script id="bank-data"[^>]*>(.*?)</script>',initial,re.S)[1]
        self.assertEqual(base64.b64decode(encoded)[4:8],bytes(4))
        self.assertEqual(base64.b64decode(encoded)[9],255)
        second=self.run_build('--compress');self.assertEqual(second.returncode,0,second.stderr)
        self.assertEqual(initial,(self.stage/'dist/index.html').read_bytes())
        huge=dict(self.synthetic);huge['padding']='x'*(9*1024*1024)
        (self.stage/'build/data.json').write_text(json.dumps(huge),encoding='utf-8')
        self.assertNotEqual(self.run_build('--compress').returncode,0)

if __name__=='__main__':
    unittest.main()
