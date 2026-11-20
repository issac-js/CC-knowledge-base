#!/usr/bin/env python3
"""从本地精编规格生成 FAQ 白话题。规格由人工逐条编写，本脚本只做结构组装与门禁校验。"""
import json
import sys

sys.path.insert(0, 'tools')
from plain_quiz import practice_ready, language_issues


def q(qid, focus, question, correct, wrong, reasons, points, plain, steps, change, memory, kind='single', right2=None):
    opts = [{'id': 'A', 'text': correct, 'reason': reasons[0]}]
    for i, w in enumerate(wrong):
        opts.append({'id': chr(66 + i), 'text': w, 'reason': reasons[i + 1] if i + 1 < len(reasons) else '不选：与本题场景不符。'})
    ans = ['A'] if kind == 'single' else ['A', 'B']
    if kind == 'multi':
        opts[1]['reason'] = reasons[1] if len(reasons) > 1 else '应选：原文同时要求此项。'
    return {
        'id': qid, 'kind': kind, 'mode': 'practical', 'reviewed': True,
        'focus': focus, 'question': question, 'options': opts, 'correct': ans,
        'pointIds': points, 'plain': plain, 'steps': steps, 'change': change, 'memory': memory
    }


def validate(spec):
    bad = []
    for item_id, qs in spec.items():
        for x in qs:
            iss = language_issues(x)
            if iss or not practice_ready(x):
                bad.append((item_id, x['id'], iss or ['not practice_ready']))
        covered = {p for x in qs for p in x['pointIds']}
        # 段落覆盖由 build 门禁统一校验，这里只报告
    return bad


def main(spec_path, out_path):
    spec = json.load(open(spec_path, encoding='utf-8'))
    bad = validate(spec)
    if bad:
        for b in bad:
            print('BAD', b)
        raise SystemExit('spec validation failed: %d' % len(bad))
    json.dump({'v': 1, 'questionsByItem': spec}, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('ok items', len(spec), 'questions', sum(len(v) for v in spec.values()))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
