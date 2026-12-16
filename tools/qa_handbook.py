"""Validate versioned handbook excerpts and compile the local QA source collection."""
import hashlib
import re

OFFICIAL = 'https://shanghai.nyu.edu/campuslife/community-standards/'


def verify(condition, message):
    if not condition:
        raise ValueError(message)


def index(rows, label):
    verify(isinstance(rows, list) and rows, f'{label}为空')
    result = {}
    for row in rows:
        key = row['id']
        verify(re.fullmatch(r'[a-zA-Z0-9.-]+', key) and key not in result, f'{label}编号无效或重复：{key}')
        result[key] = row
    return result


def digest(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def compile_handbook(data, bank, normalize):
    verify(data['schemaVersion'] == 1 and data['officialURL'] == OFFICIAL, '来源格式或官网链接不符')
    verify(re.fullmatch(r'[0-9a-f]{64}', data['pdfSha256']), '缺电子原件摘要')
    sources = index(data['sources'], '来源版本')
    entries = index(data['entries'], '来源主题')
    passages = index(data['passages'], '段落')
    rules = index(data['rules'], '意图')
    verify(all(s['title'] and 1 <= s['pageStart'] <= s['pageEnd'] <= 40 for s in sources.values()),
           '来源章节页码或版本无效')

    bank_points = {}
    for item in bank['items']:
        for sec in ('answer', 'steps', 'special'):
            for i, point in enumerate(item[sec]):
                bank_points[f"{item['id']}/{sec}:{i}"] = point['text'].strip()

    refs = {}
    refs_by_entry = {entry: [] for entry in entries}
    for passage in passages.values():
        source = sources[passage['source']]
        entry = passage['entry']
        verify(entry in entries and source['pageStart'] <= passage['pageStart'] <= passage['pageEnd'] <= source['pageEnd'],
               f"段落归属或页码无效：{passage['id']}")
        verify(passage['text'].strip() and passage['sha256'] == digest(passage['text']), f"段落原文变动：{passage['id']}")
        point = passage['id']
        ref = f'{entry}/{point}'
        refs_by_entry[entry].append(ref)
        page = str(passage['pageStart'])
        if passage['pageStart'] != passage['pageEnd']:
            page += '–' + str(passage['pageEnd'])
        refs[passage['id']] = {**passage, 'point': point, 'ref': ref, 'locator': 'p. ' + page + ' · ' + passage['clause']}

    def compile_refs(raw):
        verify(isinstance(raw, list) and len(set(raw)) == len(raw), '必需出处无效或重复')
        resolved = []
        for key in raw:
            if key in refs:
                resolved.append(refs[key]['ref'])
            else:
                current = bank_points.get(key)
                verify(current and data['e118EvidenceSha256'].get(key) == digest(current), '岗位依据缺失或变动：' + key)
                resolved.append({'ref': key, 'text': current})
        return resolved

    phrases = {}
    compiled_rules = []
    for rule in rules.values():
        rule_id, entry = rule['id'], rule['entry']
        verify(entry in entries and rule['answer'].strip(), '意图缺主题或答文：' + rule_id)
        required = compile_refs(rule['required'])
        verify(required and isinstance(required[0], str) and required[0].split('/')[0] == entry,
               '首条必需出处应归于对应手册主题：' + rule_id)
        for question in rule['forms']:
            key = normalize(question)
            verify(key and (key not in phrases or phrases[key] == len(compiled_rules)), '问法冲突：' + rule_id)
            phrases[key] = len(compiled_rules)
        for pattern in rule.get('patterns', []):
            re.compile(pattern)
        conditions = rule['conditions']
        verify(all(condition['evidence'] in passages for condition in conditions), '规则条件缺少原文：' + rule_id)
        compiled_rules.append({**rule, 'refs': required})

    guards = []
    for guard in data['guards']:
        re.compile(guard['pattern'])
        verify(guard.get('entry') in (None, *entries) and guard['clarify'].strip(), '边界条件无澄清口径')
        guards.append({**guard, 'refs': compile_refs(guard.get('evidence', []))})

    compiled_entries = []
    for entry_id, entry in entries.items():
        verify(refs_by_entry[entry_id] and re.fullmatch(r'HB-[A-Z0-9-]+', entry_id), '手册主题缺少原文或编号无效')
        compiled_entries.append({**entry, 'handbook': True, 'lookup': normalize(entry_id),
                                 'titleKey': normalize(entry['title']), 'topicKey': normalize(entry['topic']),
                                 'keywords': [], 'refs': refs_by_entry[entry_id]})
    return {**{key: data[key] for key in ('schemaVersion', 'officialURL', 'pdfSha256')},
            'sources': sources, 'entries': compiled_entries, 'passages': list(refs.values()),
            'rules': compiled_rules, 'guards': guards, 'phrases': phrases}
