# -*- coding: utf-8 -*-
"""把《E118日常业务》幕布导图补充进题库（新增 OPS-xx 条目）"""
import xml.etree.ElementTree as ET, json, re

MM = r"E:/AI/资料/幕布资料/E118日常业务.mm"
tree = ET.parse(MM); root = tree.getroot()

def txt(n):
    return re.sub(r'<[^>]+>', '', (n.get('TEXT') or '')).strip()

def kids(n): return [c for c in list(n) if c.tag == 'node']
def is_leaf(n): return not kids(n)

def find(path):
    node = root
    # 幕布根节点通常只挂一个主分支，自动下潜
    while len(kids(node)) == 1 and is_leaf(kids(node)[0]) is False and txt(kids(node)[0]) != path[0]:
        node = kids(node)[0]
    for name in path:
        nxt = None
        for c in kids(node):
            if txt(c) == name:
                nxt = c; break
        if nxt is None: raise KeyError(' / '.join(path))
        node = nxt
    return node

def clean(s, cap=280):
    s = re.sub(r'\s+', ' ', s or '').strip()
    return s[:cap]

def leaves(n):
    if is_leaf(n): return [clean(txt(n))]
    out = []
    for c in kids(n): out += leaves(c)
    return out

def deep_leaves(n, parent=''):
    ks = kids(n)
    if not ks:
        s = clean(txt(n))
        if not s: return []
        if len(s) < 12 and parent and s != parent and not s.startswith(parent):
            s = parent + '：' + s
        return [s]
    out = []
    for c in ks:
        label = clean(txt(c), 20)
        nxt_parent = label if (kids(c) and 2 <= len(label) <= 14) else parent
        out += deep_leaves(c, nxt_parent)
    return out

def bullets(node, max_b=10, with_note=True):
    res = []
    # 目标节点若带一句总说明（首个子节点仍有子节点且较长），先作为首条
    ks = kids(node)
    if ks and kids(ks[0]):
        head = clean(txt(ks[0]), 160)
        if len(head) >= 18:
            res.append(head)
    raw = deep_leaves(node, clean(txt(node), 12))
    seen = set(res)
    for b in raw:
        b = clean(b)
        if not b or b in seen: continue
        seen.add(b); res.append(b)
    # 只有名词、没有细节的短标签，合并成一条「涉及情形」
    shorts = [x for x in res if len(x) <= 8 and '：' not in x and not re.search(r'[，。；]', x)]
    if len(shorts) >= 3:
        rest = [x for x in res if x not in shorts]
        res = rest + ['涉及情形：' + '、'.join(shorts[:12])]
    if len(res) > max_b:
        res = res[:max_b] + ([f'… 另见导图其余 {len(res) - max_b} 条'] if with_note else [])
    return res

MAP = [
    # (path, id, title, topic, keywords)
    (['7*24小时安全支持','信息咨询','业务内','访客及活动支持'], 'OPS-01', '访客与活动咨询口径', 'visitor', ['访客限额','活动支持','咨询口径']),
    ([['7*24小时安全支持','信息咨询','业务内','户政'], ['7*24小时安全支持','信息咨询','业务内','无犯罪记录/无不良记录']], 'OPS-02', '户政与无犯罪记录咨询口径', 'admin', ['户政','无犯罪记录','S103']),
    (['7*24小时安全支持','信息咨询','业务内','班车问题'], 'OPS-03', '班车咨询口径', 'vehicle', ['班车','车辆预约系统']),
    (['7*24小时安全支持','信息咨询','业务内','12345投诉/信访'], 'OPS-04', '投诉与信访转办', 'duty', ['12345','信访','转办']),
    (['7*24小时安全支持','信息咨询','业务内','门禁授权/查询'], 'OPS-05', '门禁授权与查询口径', 'card', ['门禁授权','NFC','Role权限']),
    (['7*24小时安全支持','信息咨询','业务内','监控调阅'], 'OPS-06', '监控调阅咨询口径', 'security', ['监控调阅','申请表','119监控室']),
    (['7*24小时安全支持','信息咨询','业务内','校园卡办理'], 'OPS-07a', '校园卡办理咨询口径', 'card', ['校园卡','办卡','Bursar']),
    (['7*24小时安全支持','信息咨询','业务内','校园卡失效'], 'OPS-07b', '校园卡失效排查口径', 'card', ['校园卡失效','门禁权限','注册办公室']),
    (['7*24小时安全支持','信息咨询','业务内','失物招领'], 'OPS-08', '失物招领处理路径', 'duty', ['失物招领','S103','保洁']),
    (['7*24小时安全支持','信息咨询','业务内','访客车辆问题'], 'OPS-09', '访客车辆问题处置', 'vehicle', ['访客车辆','停车','报备']),
    ([['7*24小时安全支持','信息咨询','业务内','消防'], ['7*24小时安全支持','信息咨询','业务内','实验室']], 'OPS-10', '消防与实验室咨询转办', 'rule', ['消防','实验室','转办']),
    (['7*24小时安全支持','信息咨询','业务内','无人机'], 'OPS-11', '无人机飞行合规咨询', 'security', ['无人机','实名登记','适飞区','报备']),
    (['7*24小时安全支持','信息咨询','业务内','应急响应'], 'OPS-12', '应急响应咨询口径', 'response', ['应急响应','保安主管','陪同处置']),
    (['7*24小时安全支持','信息咨询','业务外'], 'OPS-13', '非业务范围咨询转办', 'duty', ['业务外','转办','指引']),
    (['7*24小时安全支持','求助','一般'], 'OPS-14', '一般求助处置', 'response', ['求助','一般','处置']),
    (['7*24小时安全支持','求助','紧急','校内'], 'OPS-15', '校内紧急求助处置', 'response', ['紧急','校内','处置']),
    (['7*24小时安全支持','求助','紧急','校外'], 'OPS-16', '校外紧急求助与领事协助', 'response', ['校外','领事','报警']),
    (['其他','业务处置原则'], 'OPS-17', '业务处置三原则', 'duty', ['讲原则','有步骤','有温度']),
    (['其他','棘手事情处置策略'], 'OPS-18', '棘手事情处置策略', 'duty', ['棘手','疑难','升级']),
    (['其他','119监控调阅逻辑'], 'OPS-19', '119 监控调阅流程', 'security', ['119','监控调阅','20分钟']),
    (['其他','宿舍监控调阅逻辑'], 'OPS-20', '宿舍监控调阅流程', 'security', ['宿舍监控','双语岗','菜鸟驿站']),
    (['其他','临时车辆登记'], 'OPS-21', '临时车辆登记', 'vehicle', ['临时车辆','体育部','用车']),
    (['其他','全女生楼层'], 'OPS-22', '全女生楼层执行细则', 'visitor', ['JY2-26','全女生楼层','女性陪同']),
    (['其他','学生信息查询'], 'OPS-23', '学生信息查询渠道', 'duty', ['UDW','注册办公室','值班老师']),
    (['其他','电话号码查询'], 'OPS-24', '电话号码查询路径', 'duty', ['电话','OA户口','停车证']),
    (['其他','应急响应事件分类整理'], 'OPS-25', '应急响应事件分类', 'response', ['事件分类','应急']),
    (['其他','应急响应常用英语话术及英语句型'], 'OPS-26', '应急响应英语话术', 'response', ['英语','话术','应急']),
    (['其他','处置公式'], 'OPS-27', '处置公式与三段思路', 'duty', ['收集信息','处置','复盘']),
    (['其他','通知手段'], 'OPS-28', '通知手段与留痕', 'duty', ['通知','OA','Role备注']),
    (['保安队列培训'], 'OPS-29', '保安队列培训内容', 'duty', ['队列培训','交接班','舆情']),
    (['年度主要活动'], 'OPS-30', '年度五大活动', 'duty', ['Move-in Day','毕业典礼','消防演练']),
    (['户政支持'], 'OPS-31', '户政支持流程', 'admin', ['户口迁移证','居住证','集体宿舍证明']),
]

data = json.load(open('data.json', encoding='utf-8'))
data['items'] = [i for i in data['items'] if not str(i.get('id', '')).startswith('OPS-')]
new_items = []
for idx, (path, oid, title, topic, kws) in enumerate(MAP):
    paths = path if isinstance(path[0], list) else [path]
    bs = []
    for pth in paths:
        try:
            node = find(pth)
        except KeyError:
            print('SKIP missing', pth); continue
        for b in bullets(node):
            if b not in bs: bs.append(b)
    if not bs:
        print('SKIP empty', paths); continue
    answer = []
    anchors = []
    for b in bs:
        urls = re.findall(r'https?://[^\s，、；)）]+', b)
        text = re.sub(r'https?://[^\s，、；)）]+', '', b).strip(' ：，')
        answer.append({'text': text or b, 'links': [{'t': '', 'u': u} for u in urls], 'label': '', 'body': text or b, 'keys': []})
        for m in re.finditer(r'\d{1,2}:\d{2}|\d{3,4}-\d{7,8}|\d+(?:\.\d+)?\s*(?:单|名|人|天|小时|分钟|分|秒|点|层|元|米|号|台|个|张|次|行|%|楼|周|月|年|岁|间|倍|码|公里|处|条|项)', b):
            if not any(a['v'] == m.group(0) for a in anchors):
                anchors.append({'v': m.group(0), 'ctx': b[max(0, m.start() - 10):m.end() + 10]})
    links = []
    for a in answer:
        links += a['links']
    for a in answer:
        a['links'] = []
    kws = list(dict.fromkeys([title] + kws + ['业务导图']))
    new_items.append({
        'id': oid, 'no': 100 + idx, 'title': title, 'topic': topic,
        'question': f'（业务导图）{title}：具体口径、分工与执行要点是什么？',
        'phrasings': [], 'keywords': kws,
        'answer': answer, 'steps': [], 'special': [],
        'related': [], 'links': links[:6], 'anchors': anchors[:8],
        'labels': []
    })

data['items'].extend(new_items)
data['items'].sort(key=lambda x: (x['no'], x['id']))
data['source']['count'] = len(data['items'])
data['source']['supplement'] = 'E118日常业务（幕布导图）'
json.dump(data, open('data.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))

print('added', len(new_items), 'items; total', len(data['items']))
for it in new_items[:3]:
    print('--', it['id'], it['title'], len(it['answer']))
    for b in it['answer'][:2]: print('   *', b['text'][:100])
