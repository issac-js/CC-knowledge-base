"""Rehydrate the reviewed release from a locally held, byte-pinned v2.9.53 or v2.9.55 pair.

Only indexes and matching logic travel with the source. Never evaluate old JS.
"""
import base64
import gzip
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = ('2.9.53', 'aed2406542fec952', 1787405,
        'e93a0cec59285d10d8822105d733e25651a8c9b3cb11ca86b7662b68b73196ab')


BASE55 = ('2.9.55', 'a36b92531ac8f8a6', 1848979,
          'ece69ef4ea8b5fbc2c7954d9394d79b6305215e4eb0acad66143adfbf594d159')


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def load_pair(folder):
    raw = (folder / 'index.html').read_bytes()
    meta = read(folder / 'version.json')
    identity = tuple(meta.get(k) for k in ('version', 'buildId', 'bytes', 'sha256'))
    require(identity in (BASE, BASE55)
            and (len(raw), hashlib.sha256(raw).hexdigest()) == identity[2:], '需要经过核验的 v2.9.53 或 v2.9.55 配套文件')
    html = raw.decode('utf-8')
    payload = re.search(r'<script id="bank-data"[^>]*>(.*?)</script>', html, re.S)[1]
    bank = json.loads(gzip.decompress(base64.b64decode(payload, validate=True)))
    names = ('QA_PERSON_EXTRA', 'QA_NAME_ALIAS_EXTRA', 'QA_INTENTS', 'QA_HANDBOOK')
    values = {key: json.loads(re.search(r'(?m)^const '+key+r' = (.*);$', html)[1]) for key in names}
    if identity == BASE55:
        # The pinned .55 release appended reviewed intents to .53. Rebuild once.
        for key, count in [('rules', 25), ('batches', 54), ('templates', 23)]:
            del values['QA_INTENTS'][key][count:]
        book = values['QA_HANDBOOK']
        old = book['rules'].pop()
        require(old['id'] == 'dorm.fire.power-overview', '手册版本不匹配')
        for form in old['forms']:
            del book['phrases'][form]
    return bank, payload, values


def point(item, ref):
    section, index = ref.split(':')
    require(section in ('answer','steps','special') and index.isdigit(), '不支持的出处')
    return item[section][int(index)]['text'].strip()


def validate_map(items, plan):
    seen = set()
    for key, routes in plan.items():
        item = items[key]
        for index, refs in routes.items():
            require(index.isdigit(), '问法索引须为非负整数')
            question = item['phrasings'][int(index)].strip()
            require(question and question not in seen, '重复或无效问法')
            seen.add(question)
            if isinstance(refs, str):
                require(refs.isalpha(), '转介类型无效')
                continue
            require(refs and isinstance(refs, list), '必须明确选择原文')
            used = set()
            for target in refs:
                ref = target if isinstance(target, str) else target[0]
                text = point(item, ref)
                require(text and ref not in used, '重复或无效原文')
                used.add(ref)
                if isinstance(target, list):
                    _, start, end = target
                    require(0 <= start < end <= len(text), '摘录范围不符')
                    text = text[start:end]
                require(not re.search(r'密码[：:]|用户名[：:]|授权码|\bPIN\s*\d|不对外|不可提供|(?:\d+\.){3}\d+', text, re.I),
                        f'请复核受限字段 {key}/{ref}')
    return len(seen)


def compile_upgrade(js, data, values):
    items = {item['id']:item for item in data['items']}
    intents = values['QA_INTENTS']
    short = read(ROOT / 'release/qa-short-forms.json')
    for key, targets in short['rules']:
        sources = []
        for target in targets:
            ref, _, size = target.partition('/')
            text = point(items[key], ref)
            source = dict(pointId=ref, sourceText=text)
            if size:
                require(0 < int(size) <= len(text), '摘录路径无效')
                source['quote'] = text[:int(size)]
            sources.append(source)
        intents['rules'].append(dict(itemId=key, required=sources))
    for destination, forms in short['forms']:
        intents['batches'].append(dict(forms=[[forms]], destination=destination))
    intents['templates'].extend(short['templates'])

    handbook = values['QA_HANDBOOK']
    require(handbook['pdfSha256'] == 'cc8ff6952c19c99579a2d7e35497bcdc0ef487efc062ed9e233056a7d187e231',
            '手册附件版本不匹配')
    fire = next(e for e in handbook['entries'] if e['id'] == 'HB-FAQ-042')
    for suffix, page, clause, text, summary in [
        ('lighting', 16, 6, 'Halogen lighting equipment', '禁用卤素照明设备。'),
        ('strips', 16, 10, 'Power strips plugged into other power strips', '禁止插线板串联。'),
        ('hallway', 17, 12, 'Appliances plugged into outlets on the floor hallways', '禁止在楼层走廊插座上连接电器。')
    ]:
        pid = 'ev.fire.' + suffix
        ref = fire['id'] + '/' + pid
        section = f'IV.A.6.a.({clause})'
        require(ref not in fire['refs'], '重复手册依据')
        fire['refs'].append(ref)
        handbook['passages'].append(dict(id=pid, entry=fire['id'], source='CSH-F26-POL',
            pageStart=page, pageEnd=page, clause=section, text=text, summary=summary,
            sha256=hashlib.sha256(text.encode()).hexdigest(), point=pid, ref=ref, locator=f'p. {page} · {section}'))
    require(len(handbook['passages']) == 32 and all(hashlib.sha256(p['text'].encode()).hexdigest()
            == p['sha256'] for p in handbook['passages']), '手册原文核对失败')
    handbook['fireLocal'] = [dict(ref=f'FAQ-042/answer:{n}', text=point(items['FAQ-042'], f'answer:{n}'))
                             for n in (0, 4)]

    plan = read(ROOT / 'release/qa-phrase-map.json')
    require(validate_map(items, plan) == 717, '问法审核记录数量变化')
    values['QA_PHRASE_PLAN'] = plan
    for name, value in values.items():
        marker = '/*PRIVATE_' + name + '*/{}'
        require(js.count(marker) == 1, '构建标记缺失 ' + name)
        inline = json.dumps(value, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
        js = js.replace(marker, inline)
    return js
