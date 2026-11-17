"""Prepare a private editorial workbook. No model calls or automatic approval.
Fill questions locally, review source/gold/distractors, then mark reviewed=true.
"""
import argparse
import json
from pathlib import Path
import re
try:
    from .quick_bank import normalized_bank,source_text,points,write_json,apply_overlay
except ImportError:
    from quick_bank import normalized_bank,source_text,points,write_json,apply_overlay


def suggestion(item,p):
    s=p['text'];focus={'answer':'办理要求','steps':'下一步操作','special':'例外与限制'}[p['section']]
    m=re.search(r'([^，。；：]{2,16}?)(\d+(?:\.\d+)?(?:个)?小时)(值守|值班)',s)
    if m:return '值守时长',f'{m[1]}需要{m[3]}多长时间？'
    m=re.search(r'([^，。；：]{0,16}有效期)(?:为|是|：|:)?\s*\d+(?:个)?(?:天|日|周|月|年)',s)
    if m:return '有效期限',m[1]+'是多久？'
    m=re.match(r'^([^：:]{2,12})[：:]',s)
    if m and any(k in m[1] for k in ['岗位','室','中心','值班员','主管']):return '岗位分工',m[1]+'负责哪些工作？'
    return focus,''


def workbook(bank):
    items=normalized_bank(bank);out={'v':1,'generator':'private-editorial-workbook-v1','items':{}}
    for raw,item in zip(bank['items'],items):
        existing=raw.get('quickQuiz') or {}
        if existing and existing.get('sourceText')!=source_text(item):raise ValueError('Existing question source changed; review before preparing workbook: '+item['id'])
        kept=[q for q in existing.get('questions',[]) if q.get('mode')=='practical']
        tasks=[]
        for p in points(item):
            focus,hint=suggestion(item,p)
            tasks.append({'pointId':p['id'],'source':p['text'],'suggestedFocus':focus,'suggestedQuestion':hint,'status':'needs_authoring',
              'checklist':['题目离开原文位置也能看懂','每题只问一个重点，必要条件齐全','正确答案与原文一致，其他选项确实不适用','重点和情境不提前给出答案','解释说清原因与下一步，不要求逐字复述']})
        out['items'][item['id']]={'sourceText':source_text(item),'questions':kept,'rewriteTasks':tasks,
          'legacyQuestionIds':[q.get('id') for q in existing.get('questions',[]) if q.get('mode')!='practical']}
    return out


def merge_existing(book,previous):
    if not isinstance(previous,dict) or previous.get('v')!=1 or not isinstance(previous.get('items'),dict):raise ValueError('Existing workbook invalid; preserved without overwriting')
    for item_id,old in previous['items'].items():
        current=book['items'].get(item_id)
        if not current or old.get('sourceText')!=current['sourceText']:raise ValueError('Source changed; existing workbook preserved for review: '+item_id)
        qs={q['id']:q for q in current['questions']}
        for q in old.get('questions',[]):
            if q['id'] in qs and qs[q['id']]!=q:raise ValueError('Authored question conflict; existing workbook preserved: '+item_id)
            qs[q['id']]=q
        current['questions']=list(qs.values())
        tasks={t['pointId']:t for t in old.get('rewriteTasks',[])}
        current['rewriteTasks']=[{**t,**tasks.get(t['pointId'],{})} for t in current['rewriteTasks']]
    return book


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--input',required=True);p.add_argument('--output',required=True);p.add_argument('--report',required=True);p.add_argument('--expected-count',type=int);a=p.parse_args()
    files=[Path(x).resolve() for x in [a.input,a.output,a.report]]
    if len(set(files))!=3:raise SystemExit('Input, workbook and report need separate paths')
    try:
        bank=json.loads(files[0].read_text(encoding='utf-8'))
        if a.expected_count is not None and len(bank.get('items',[]))!=a.expected_count:raise ValueError('Source item count differs from expected count')
        out=workbook(bank)
        if files[1].exists():out=merge_existing(out,json.loads(files[1].read_text(encoding='utf-8')))
        _,report=apply_overlay(bank,out,editorial=True)
        report['editorialStatus']='needs local source/content review; templates are not approval'
        write_json(files[1],out);write_json(files[2],report)
        print('Prepared private rewrite workbook: %d items; %d source paragraphs; %d reviewed practical questions. No question auto-approved.'%(report['items'],report['sourcePoints'],report['practicalQuestions']))
    except (ValueError,KeyError,TypeError) as e:raise SystemExit(str(e))

if __name__=='__main__':main()
