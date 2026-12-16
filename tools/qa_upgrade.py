"""Rehydrate the reviewed release from a locally held, byte-pinned v2.9.53 pair.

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


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def load_pair(folder):
    raw = (folder / 'index.html').read_bytes()
    meta = read(folder / 'version.json')
    require(tuple(meta.get(k) for k in ('version', 'buildId', 'bytes', 'sha256')) == BASE
            and (len(raw), hashlib.sha256(raw).hexdigest()) == BASE[2:], '需要经过核验的 v2.9.53 配套文件')
    html = raw.decode('utf-8')
    payload = re.search(r'<script id="bank-data"[^>]*>(.*?)</script>', html, re.S)[1]
    bank = json.loads(gzip.decompress(base64.b64decode(payload, validate=True)))
    names = ('QA_PERSON_EXTRA', 'QA_NAME_ALIAS_EXTRA', 'QA_INTENTS', 'QA_HANDBOOK')
    values = {key: json.loads(re.search(r'(?m)^const '+key+r' = (.*);$', html)[1]) for key in names}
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
    # Reuse the two separately sourced power limits, keeping private wording local.
    power = ['ev.fire.apartment', 'ev.fire.common']
    rules = [next(r for r in handbook['rules'] if r['required'] == [ev]) for ev in power]
    forms = ['宿舍用电限制','宿舍电器功率限制','宿舍用电功率要求','宿舍用电规定']
    for form in forms:
        handbook['phrases'][form] = len(handbook['rules'])
    handbook['rules'].append(dict(id='dorm.fire.power-overview', entry=rules[0]['entry'],
        forms=forms, patterns=[], required=power, refs=[r['refs'][0] for r in rules],
        conditions=[c for r in rules for c in r['conditions']],
        answer='。'.join(r['answer'].split('。')[0] for r in rules)+'。具体设备还需核对禁用品类和现场规定。'))

    plan = read(ROOT / 'release/qa-phrase-map.json')
    require(validate_map(items, plan) == 717, '问法审核记录数量变化')
    values['QA_PHRASE_PLAN'] = plan
    for name, value in values.items():
        marker = '/*PRIVATE_' + name + '*/{}'
        require(js.count(marker) == 1, '构建标记缺失 ' + name)
        inline = json.dumps(value, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
        js = js.replace(marker, inline)
    return js
