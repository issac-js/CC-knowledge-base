"""Synthetic-data tests for local compilation and coverage gates."""
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from tools.quick_bank import generate,apply_overlay,source_text,normalize_item,points


def bank(count=2):
    return {'source':{'code':'SYNTHETIC'},'topics':[{'id':'test','name':'合成主题'}], 'items':[{'id':f'SYN{i:03}','title':f'合成事项{i}','topic':'test','question':'合成范围如何核对？','answer':[{'text':f'合成测试{i}：仅限{10+i}分钟，不得改变约定用途。'},{'text':f'合成要求{i}：先确认任务，再核对授权。'}],'steps':[{'text':'核实后按任务要求记录。'}],'special':[{'text':'存在特殊情况时按有效规则再次核对。'}]} for i in range(count)]}

class QuickBank(unittest.TestCase):
    def test_full_107_synthetic_items_and_every_source_paragraph(self):
        b=bank(107);original=json.dumps(b,sort_keys=True);o=generate(b);merged,r=apply_overlay(b,o,True)
        self.assertEqual(r['itemsWithQuestions'],107);self.assertEqual(r['mappedPoints'],r['sourcePoints']);self.assertGreaterEqual(r['questions'],107*3)
        self.assertEqual(json.dumps(b,sort_keys=True),original)
        self.assertTrue(all(all(row['kinds'][k]>0 for k in ['single','multi','judge']) for row in r['rows']))

    def test_single_cloze_answer_reconstructs_real_source_fragment(self):
        b=bank(4);o=generate(b)
        for item in b['items']:
            ps={p['id']:p['text'] for p in points(normalize_item(item))}
            for q in o['items'][item['id']]['questions']:
                if q['kind']!='single':continue
                blank=q['question'].split('原文片段：“',1)[1][:-1]
                correct=next(x['text'] for x in q['options'] if x['id'] in q['correct'])
                self.assertIn(blank.replace('____',correct),ps[q['pointIds'][0]])
                for wrong in q['options']:
                    if wrong['id'] not in q['correct']:self.assertNotIn(blank.replace('____',wrong['text']),ps[q['pointIds'][0]])

    def test_changed_source_and_missing_membership_rejected(self):
        b=bank();o=generate(b);b['items'][0]['answer'][0]['text']+='条件更新'
        with self.assertRaisesRegex(ValueError,'source changed'):apply_overlay(b,o,True)
        del o['items']['SYN001']
        with self.assertRaisesRegex(ValueError,'membership'):apply_overlay(bank(),o,True)

    def test_unmapped_or_nonexistent_points_rejected(self):
        b=bank();o=generate(b)
        for q in o['items']['SYN000']['questions']:q['pointIds']=[]
        with self.assertRaisesRegex(ValueError,'coverage incomplete'):apply_overlay(b,o,True)
        o=generate(b);o['items']['SYN000']['questions'][0]['pointIds']=['answer:999']
        with self.assertRaisesRegex(ValueError,'nonexistent'):apply_overlay(b,o,True)

    def test_exact_duplicate_paragraphs_share_questions_and_map_both(self):
        b=bank(1);b['items'][0]['steps']=[b['items'][0]['answer'][0].copy()];o=generate(b)
        qs=o['items']['SYN000']['questions'];matching=[q for q in qs if 'answer:0' in q['pointIds'] and 'steps:0' in q['pointIds']]
        self.assertEqual(len(matching),2);apply_overlay(b,o,True)

    def test_recompiling_an_exported_enriched_bank_is_repeatable(self):
        original=bank();overlay=generate(original);enriched,first=apply_overlay(original,overlay,True)
        regenerated=generate(enriched);again,second=apply_overlay(enriched,regenerated,True)
        self.assertEqual(first['questions'],second['questions'])
        self.assertEqual(again,enriched)

    def test_cli_keeps_private_input_unchanged_and_prints_counts_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=Path(tmp);src=base/'private.json';src.write_text(json.dumps(bank(),ensure_ascii=False),encoding='utf-8');before=src.read_bytes()
            p=subprocess.run([sys.executable,str(ROOT/'tools/quick_bank.py'),'--input',str(src),'--output',str(base/'overlay.json'),'--report',str(base/'report.json'),'--expected-count','2'],capture_output=True,text=True)
            self.assertEqual(p.returncode,0,p.stderr);self.assertEqual(src.read_bytes(),before);self.assertNotIn('合成要求',p.stdout)
            self.assertTrue((base/'report.json').exists())

if __name__=='__main__':unittest.main()
