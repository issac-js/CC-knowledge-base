# -*- coding: utf-8 -*-
"""把导图中被截断的叶子全部补回对应 OPS 条目（不再按 10 条截断）。"""
import json, re, xml.etree.ElementTree as ET

MM = r"E:/AI/资料/幕布资料/E118日常业务.mm"
root = ET.parse(MM).getroot()

def t(n): return re.sub(r'<[^>]+>', '', (n.get('TEXT') or '')).strip()
def kids(n): return [c for c in list(n) if c.tag == 'node']
def find(path):
    node = root
    while len(kids(node)) == 1 and kids(kids(node)[0]) and t(kids(node)[0]) != path[0]:
        node = kids(node)[0]
    for name in path:
        node = next(c for c in kids(node) if t(c) == name)
    return node
def clean(s, cap=280): return re.sub(r'\s+', ' ', s or '').strip()[:cap]
def norm(s): return (s or '').strip(' 　，。；、：:.,;!?！？')
def leaves(n, parent=''):
    ks = kids(n)
    if not ks:
        s = clean(t(n))
        if not s: return []
        if len(s) < 12 and parent and s != parent and not s.startswith(parent):
            s = parent + '：' + s
        return [s]
    out = []
    for c in ks:
        label = clean(t(c), 20)
        nxt = label if (kids(c) and 2 <= len(label) <= 14) else parent
        out += leaves(c, nxt)
    return out

MAP = {
 'OPS-01': ['7*24小时安全支持','信息咨询','业务内','访客及活动支持'],
 'OPS-06': ['7*24小时安全支持','信息咨询','业务内','监控调阅'],
 'OPS-07b':['7*24小时安全支持','信息咨询','业务内','校园卡失效'],
 'OPS-13': ['7*24小时安全支持','信息咨询','业务外'],
 'OPS-14': ['7*24小时安全支持','求助','一般'],
 'OPS-15': ['7*24小时安全支持','求助','紧急','校内'],
 'OPS-16': ['7*24小时安全支持','求助','紧急','校外'],
}

data = json.load(open('build/data.json', encoding='utf-8'))
by = {i['id']: i for i in data['items']}
NUM = re.compile(r'\d{1,2}:\d{2}|\d+(?:\.\d+)?\s*(?:(?:个)?(?:分钟|小时|公里|平方米|毫升|厘米|秒|天|日|周|月|年|人|名|次|米|层|处|台|元|%|单|号|楼|岁|倍|码)|个)')

for oid, path in MAP.items():
    raw = leaves(find(path))
    seen = set(); texts = []
    for s in raw:
        s = norm(s)
        if s and s not in seen:
            seen.add(s); texts.append(s)
    item = by[oid]
    item['answer'] = [{'text': s, 'links': [], 'label': '', 'body': s, 'keys': []} for s in texts]
    anchors = []
    for s in texts:
        for m in NUM.finditer(s):
            if not any(a['v'] == m.group(0) for a in anchors):
                anchors.append({'v': m.group(0), 'ctx': s[max(0, m.start()-10):m.end()+10]})
    item['anchors'] = anchors[:8]
    item['note'] = '资料附注：来源《E118日常业务》导图 · ' + '/'.join(path[1:]) + f'；导图 {len(raw)} 条叶子，已全部入库（{len(texts)} 条去重后）'
    print(oid, 'leaves', len(raw), '-> bullets', len(texts))

json.dump(data, open('build/data.json','w',encoding='utf-8'), ensure_ascii=False, separators=(',',':'))
print('restored')
