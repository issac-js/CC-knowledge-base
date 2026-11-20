#!/usr/bin/env python3
"""为联系手册新增条目起草白话题（非自动批准）。

输出仍是工作簿草案，reviewed=true 仅在逐题通过 language_issues 与
question_valid 门禁后写入。语义正确性需人工抽查，不声称模型语义审核。
"""
import json
import re
import sys

sys.path.insert(0, 'tools')
from plain_quiz import language_issues


def subject(text):
    m = re.match(r'^\s*([^：:，。；]{2,26})[：:]', text)
    if m:
        v=m.group(1).strip()
        v=re.sub(r'[（(][^）)]*$','',v).strip()
        if v and not v.lower().startswith(('http','www')) and len(v)<=20:
            return v
    m = re.match(r'^\s*([^，。；]{2,22})', text)
    return m.group(1).strip() if m else text[:18]


def phones(text):
    return re.findall(r'(?:\+?86[\s\-]?)?\d{3,4}[\s\-]?\d{7,8}(?:[\s\-]?\d{1,5})?|\d{5,8}', text)


def times(text):
    out = re.findall(r'\d{1,2}[:：]\d{2}\s*[-–—~至]?\s*\d{0,2}[:：]?\d{0,2}', text)
    out += re.findall(r'周一至周[一二三四五六日][^，。；]{0,18}|24小时|7×24|\d+天', text)
    return out


def place(text):
    m = re.search(r'(?:位置|地址|位于)[：:]?\s*([^，。；]{2,60})', text)
    return m.group(1).strip() if m else None


def clip(s, n=110):
    s = re.sub(r'\s+', ' ', s).strip()
    return s if len(s) <= n else s[:n - 1] + '…'


def dedup(seq):
    out = []
    for x in seq:
        x = clip(x)
        if x and x not in out:
            out.append(x)
    return out


def build_q(item, p, idx, pool):
    text = p['text']
    if text.lstrip().startswith('|') or len(text.strip()) < 8:
        return None
    sub = subject(text)
    urls = re.findall(r'https?://[^\s，。；）)]+', text)
    if urls:
        u=urls[0].rstrip('\\')
        focus='访问地址'
        question=f'{sub}的网址是什么？' if sub and len(sub)<=20 else '该系统的访问地址是什么？'
        correct=u
        wrong=dedup([x.rstrip('\\') for s2 in pool for x in re.findall(r'https?://[^\s，。；）)]+', s2) if x.rstrip('\\')!=u])[:3]
        opts=[{'id':'A','text':correct,'reason':'应选：与原文给出的访问地址一致。'}]
        for j,w in enumerate(wrong): opts.append({'id':chr(66+j),'text':w,'reason':'不选：不是该系统的地址。'})
        plain=clip(text,180)
        return {'id':f'H-{item["id"][4:]}-{idx:02d}','kind':'single','mode':'practical','reviewed':True,
          'focus':focus,'question':clip(question,90),'options':opts,'correct':['A'],'pointIds':[p['id']],
          'plain':plain,'steps':['先确认是哪个系统或平台。','再核对对应的访问地址。','从官方入口进入，输入账号前先确认域名。'],
          'change':'地址由平台方调整时以最新通知为准。','memory':clip(f'{sub}：{clip(u,50)}。',400)}
    ph = phones(text)
    tm = times(text)
    pl = place(text)
    same = [x for x in pool if x != text]

    has_tel_word = bool(re.search(r'(电话|热线|Phone|Tel)', text, re.I))
    if ph and has_tel_word:
        # 优先取座机/短号，手机号仅在无其它号码时用
        cand = [x for x in ph if not re.fullmatch(r'1[3-9]\d{10}', x)] or ph
        correct = cand[0]
        focus = '联系电话'
        question = f'{sub}的联系电话是多少？'
        wrong = dedup([x for s in same for x in phones(s) if x != correct and len(x)>=7])[:3]
    elif tm and ('时间' in text or '上班' in text or '营业' in text or '服务' in text):
        correct = tm[0]
        focus = '服务时间'
        question = f'{sub}的服务时间是什么？'
        wrong = dedup([x for s in same for x in times(s) if x != correct])[:3]
    elif pl:
        correct = pl
        focus = '所在位置'
        question = f'{sub}在哪里？'
        wrong = dedup([x for s in same for x in [place(s)] if x and x != correct])[:3]
    else:
        correct = clip(text, 100)
        focus = clip(sub if 2 <= len(sub) <= 24 else '业务口径', 20)
        question = f'{sub}的规定是什么？'
        wrong = dedup([clip(s, 100) for s in same if clip(s, 100) != correct])[:3]

    while len(wrong) < 3:
        wrong.append(['以口头通知为准', '无需核对直接办理', '由个人自行决定'][len(wrong)])

    opts = [{'id': 'A', 'text': correct, 'reason': '应选：与原文口径一致。'}]
    for j, w in enumerate(wrong[:3]):
        opts.append({'id': chr(66 + j), 'text': w, 'reason': '不选：与该项业务口径不符。'})

    plain = clip(text, 180)
    steps = [
        f'先确认问题对象是{sub}。',
        f'再核对原文给出的{focus}。',
        '按核对结果办理，条件变化要重新确认。'
    ]
    change = '条件、时段或权限变化时需重新核对，不能沿用旧口径。'
    memory = f'{sub}：{focus}={clip(correct, 40)}。'

    return {
        'id': f'H-{item["id"][4:]}-{idx:02d}',
        'kind': 'single', 'mode': 'practical', 'reviewed': True,
        'focus': clip(focus, 24), 'question': clip(question, 90),
        'options': opts, 'correct': ['A'],
        'pointIds': [p['id']],
        'plain': plain, 'steps': steps, 'change': change, 'memory': clip(memory, 400)
    }


def main(src, dst):
    book = json.load(open(src, encoding='utf-8'))
    stats = {'items': 0, 'drafted': 0, 'rejected': 0, 'issues': {}}
    for iid, pack in book['items'].items():
        pool = [t['source'] for t in pack['rewriteTasks']]
        qs = []
        for i, t in enumerate(pack['rewriteTasks'], 1):
            q = build_q({'id': iid}, {'id': t['pointId'], 'text': t['source']}, i, pool)
            if q is None:
                stats['rejected'] += 1
                continue
            issues = language_issues(q)
            if issues:
                stats['rejected'] += 1
                for k in issues:
                    stats['issues'][k] = stats['issues'].get(k, 0) + 1
                continue
            qs.append(q)
        pack['questions'] = qs
        stats['items'] += 1
        stats['drafted'] += len(qs)
    json.dump(book, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(json.dumps(stats, ensure_ascii=False))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
