# -*- coding: utf-8 -*-
import re, json

d = json.load(open('parsed.json', encoding='utf-8'))
items = d['items']

TOPICS = [
    ('visitor', '访客与入校', '访客、校友、媒体、入校政策'),
    ('card',    '校园卡与门禁', '校园卡、门禁、钥匙、制卡'),
    ('vehicle', '车辆与交通', '停车证、车库、班车、非机动车'),
    ('security','监控与技防', '监控调阅、平台、设备、无人机'),
    ('response','应急处置', '医疗、失踪、动物、漏水、冲突降级'),
    ('rule',    '安全规范与法规', '消防、施工、实验室、法律定义'),
    ('admin',   '户政与行政', '户口、居住证、报销、活动、点名'),
    ('duty',    '岗位与联络', '职责、纪律、礼仪、地址电话'),
]
TMAP = {}
def assign(topic, ids):
    for i in ids: TMAP[i] = topic
assign('visitor', ['FAQ-001','FAQ-002','FAQ-003','FAQ-025','FAQ-043','FAQ-052'])
assign('card', ['FAQ-006','FAQ-007','FAQ-008','FAQ-009','FAQ-026','FAQ-027','FAQ-030','FAQ-031','FAQ-033','FAQ-035','FAQ-044','FAQ-049','FAQ-053','FAQ-054'])
assign('vehicle', ['FAQ-010','FAQ-011','FAQ-012','FAQ-013','FAQ-014','FAQ-055','FAQ-075'])
assign('security', ['FAQ-004','FAQ-024','FAQ-032','FAQ-034','FAQ-056'])
assign('response', ['FAQ-005','FAQ-016','FAQ-020','FAQ-022','FAQ-036','FAQ-038','FAQ-041','FAQ-062','FAQ-063','FAQ-064','FAQ-065'])
assign('rule', ['FAQ-021','FAQ-042','FAQ-050','FAQ-057','FAQ-058','FAQ-070','FAQ-071','FAQ-072','FAQ-073','FAQ-074'])
assign('admin', ['FAQ-015','FAQ-017','FAQ-018','FAQ-019','FAQ-023','FAQ-028','FAQ-029','FAQ-037','FAQ-045','FAQ-046','FAQ-047','FAQ-048'])
assign('duty', ['FAQ-039','FAQ-040','FAQ-051','FAQ-059','FAQ-060','FAQ-061','FAQ-066','FAQ-067','FAQ-068','FAQ-069'])

URL_RE = re.compile(r'https?://[^\s\)，、；]+')

NUM_RE = re.compile(r'(?:\d{1,2}:\d{2})|(?:\d{3,4}-\d{7,8})|(?:\d+(?:\.\d+)?\s*(?:单|名|人|天|小时|分钟|分|秒|点|层|元|米|号|台|个|张|次|行|%|楼|周|月|年|岁|间|倍|码|公里|千米|处|盏|套|份|批|项|条|家|所|辆|平方米|㎡))|(?:\d{2,})')
LAT_RE = re.compile(r'[A-Za-z][A-Za-z0-9\-\._/]{1,}')

EMPH = ['必须','严禁','禁止','不得','仅限','唯一','立即','第一时间','无需','不可','只能','全程','当场','立即上报']

def strip_urls(t):
    return URL_RE.sub('', t).strip()

def split_label(t):
    """split leading '标签：' prefix"""
    m = re.match(r'^([^：:，。；、]{2,16})[：:]\s*(.+)$', t)
    if m:
        return m.group(1).strip(), m.group(2).strip()
    return '', t

def tokens_for(text, keywords):
    toks = []
    for m in NUM_RE.finditer(text):
        toks.append(m.group(0).strip())
    for m in LAT_RE.finditer(text):
        w = m.group(0)
        if w not in toks: toks.append(w)
    # keywords present in text, longest first, avoid being substring of existing token
    kws = sorted([k for k in keywords if len(k) >= 2 and k in text], key=len, reverse=True)
    for k in kws:
        if any(k in t for t in toks):
            continue
        toks.append(k)
    # dedupe keep order
    out = []
    for t in toks:
        if t and t not in out: out.append(t)
    return out

def nums_for(text):
    res = []
    for m in NUM_RE.finditer(text):
        v = m.group(0).strip()
        s, e = m.span()
        ctx = text[max(0, s-8):min(len(text), e+8)]
        res.append({'v': v, 'ctx': ctx})
    return res

for it in items:
    it['topic'] = TMAP.get(it['id'], 'duty')
    it['question'] = strip_urls(it['question'])
    it['phrasings'] = [strip_urls(p) for p in it['phrasings'] if strip_urls(p)]
    # move inline urls from steps/answers into links
    for sec in ('answer', 'steps', 'special'):
        for b in it[sec]:
            for u in URL_RE.findall(b['text']):
                if not any(l['u'] == u for l in it['links']):
                    it['links'].append({'t': '', 'u': u})
            b['text'] = strip_urls(b['text'])
    it['links'] = [l for l in it['links'] if l.get('u')]
    # bullets: label + keys
    for sec in ('answer', 'steps', 'special'):
        for b in it[sec]:
            lab, rest = split_label(b['text'])
            b['label'] = lab
            b['body'] = rest if lab else b['text']
            b['keys'] = tokens_for(b['text'], it['keywords'])
    it['anchors'] = []
    seen = set()
    for b in it['answer']:
        for n in nums_for(b['text']):
            if n['v'] in seen: continue
            seen.add(n['v'])
            it['anchors'].append(n)
    it['anchors'] = it['anchors'][:8]
    it['labels'] = [b['label'] for b in it['answer'] if b['label']]
    it['no'] = int(it['id'].split('-')[1])

json.dump({'source': d['source'], 'topics': [{'id': i, 'name': n, 'desc': ds} for i, n, ds in TOPICS], 'items': items},
          open('data.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))

print('ok', len(items))
from collections import Counter
c = Counter(i['topic'] for i in items)
print(c)
print('no-keys bullets:', sum(1 for i in items for b in i['answer'] if not b['keys']))
for i in items[:3]:
    print(i['id'], [(b['label'], b['keys']) for b in i['answer']])
print('anchors sample:', items[0]['anchors'])
print('size:', len(open('data.json',encoding='utf-8').read()))
