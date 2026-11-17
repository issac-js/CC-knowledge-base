import json
from pathlib import Path
import sys
import unittest
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT))
from tools.quick_bank import apply_overlay,normalized_bank,source_text,question_valid,points
from tools.quick_rewrite import workbook,merge_existing
from tools.plain_quiz import language_issues

def fixture():
    b=json.loads((ROOT/'tests/fixtures/plain-questions.json').read_text())
    for raw,item in zip(b['items'],normalized_bank(b)):
        raw['quickQuiz']={'sourceText':source_text(item),'questions':raw.pop('teachingQuestions')}
    return b

class PlainQuestions(unittest.TestCase):
    def test_natural_business_fixtures_cover_sources_without_word_position_templates(self):
        b=fixture();_,r=apply_overlay(b,None,True,True)
        self.assertEqual(r['practicalItems'],3);self.assertEqual(r['practicalMappedPoints'],4)
        for raw in b['items']:
            for q in raw['quickQuiz']['questions']:self.assertEqual(language_issues(q),[])

    def test_three_reported_template_families_are_rejected_if_marked_reviewed(self):
        template=fixture()['items'][0]['quickQuiz']['questions'][0]
        for stem in ['「申请」操作步骤第2条，空缺处原文是什么？','对照「飞行管理」，哪些内容在这一部分原文中列出？','下面的片段是否与原句逐字一致？']:
            with self.assertRaisesRegex(ValueError,'rewriting'):question_valid({**template,'question':stem},{'steps:0'})

    def test_drafts_never_satisfy_practical_release_gate(self):
        b=fixture()
        for raw in b['items']:
            for q in raw['quickQuiz']['questions']:q['reviewed']=False
        with self.assertRaisesRegex(ValueError,'practical coverage'):apply_overlay(b,None,True,True)

    def test_restemming_a_literal_question_without_rewriting_teaching_is_not_enough(self):
        q=fixture()['items'][0]['quickQuiz']['questions'][0]
        self.assertTrue(language_issues({**q,'steps':['把选项放回空缺，核对原文写法。','本题只判断原文。']}))

    def test_workbook_is_not_an_automatic_approval(self):
        b=fixture()
        for raw in b['items']:raw.pop('quickQuiz')
        w=workbook(b);self.assertTrue(all(not p['questions'] for p in w['items'].values()))
        self.assertEqual(sum(len(p['rewriteTasks']) for p in w['items'].values()),4)
        self.assertTrue(all(t['status']=='needs_authoring' for p in w['items'].values() for t in p['rewriteTasks']))

    def test_editorial_workbook_can_update_an_existing_authored_question(self):
        b=fixture();w=workbook(b)
        w['items']['SYN-PARK']['questions'][0]['memory']='先上传，再核对日期。'
        merged,r=apply_overlay(b,w,True,True,editorial=True)
        self.assertEqual(merged['items'][0]['quickQuiz']['questions'][0]['memory'],'先上传，再核对日期。')
        self.assertEqual(r['practicalItems'],3)

    def test_rerun_keeps_existing_curated_questions(self):
        b=fixture();old=workbook(b)
        for raw in b['items']:raw.pop('quickQuiz')
        fresh=workbook(b);merged=merge_existing(fresh,old)
        self.assertEqual(merged['items']['SYN-PARK']['questions'],old['items']['SYN-PARK']['questions'])

    def test_changed_source_does_not_overwrite_previous_workbook(self):
        b=fixture();old=workbook(b);b['items'][0].pop('quickQuiz');b['items'][0]['steps'][0]['text']+='新条件'
        with self.assertRaisesRegex(ValueError,'preserved'):merge_existing(workbook(b),old)

    def test_answer_leaking_focus_and_meaningless_options_rejected(self):
        q=fixture()['items'][0]['quickQuiz']['questions'][0]
        self.assertTrue(language_issues({**q,'focus':'申请日期'}))
        self.assertTrue(language_issues({**q,'options':[{'text':'（原文此处为空）'}]}))

if __name__=='__main__':unittest.main()
