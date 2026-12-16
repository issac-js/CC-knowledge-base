"""Create a private catalog and verify the entry/source links of a local build."""
import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from build import search_phrase_key
from tools.qa_intents import compile_intents

SECTIONS = ('answer', 'steps', 'special')


def load(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def sha(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def inventory(bank, sheet):
    compile_intents(sheet, bank, search_phrase_key)
    items = bank['items']
    ids = {item['id'] for item in items}
    titles = {search_phrase_key(item['title']) for item in items}
    if len(ids) != len(items) or len(titles) != len(items) or '' in titles:
        raise ValueError('条目编号或标题缺失或重复')
    phrases = defaultdict(set)
    rules = defaultdict(list)
    for rule in sheet['rules']:
        rules[rule['itemId']].append(rule['id'])
    for item in items:
        for phrase in item.get('phrasings', []):
            phrases[search_phrase_key(phrase)].add(item['id'])

    entries, gate = [], []
    for item in items:
        item_id, title = item['id'], item['title']
        related = item.get('related', [])
        if set(related) - ids or item_id in related:
            raise ValueError(f'{item_id} 的关联编号需核对')
        passages = []
        for sec in SECTIONS:
            for i, passage in enumerate(item[sec]):
                text = passage['text'].strip()
                if not text:
                    raise ValueError(f'{item_id}/{sec}:{i} 的原文为空')
                passages.append({'pointId': f'{sec}:{i}', 'section': sec, 'order': i + 1,
                                 'sha256': sha(text), 'text': text})
        if not passages or passages[0]['pointId'] != 'answer:0':
            raise ValueError(f'{item_id} 缺少首段摘录')
        forms = [f'查看条目 {item_id} 原文', f'查看{title}的知识库原文']
        entries.append({
            'itemId': item_id, 'title': title, 'topic': item['topic'], 'related': related,
            'purpose': '查看指定条目的知识库原文', 'forms': forms, 'extractRef': 'answer:0',
            'scope': '按完整编号或标题查询该条目。业务条件以对应原文和已审核的场景条款为准。',
            'passages': passages, 'intentRules': rules[item_id],
            'aliasOwners': [{'question': phrase, 'declaredItems': sorted(phrases[search_phrase_key(phrase)])}
                            for phrase in item.get('phrasings', [])],
        })
        ref = item_id + '/answer:0'
        for form in forms:
            gate.append({'question': form, 'expectedItems': [item_id], 'expectedState': 'grounded',
                         'requireTop3': True, 'requiredRefs': [ref], 'requiredLocalCitations': [ref],
                         'requiredVisible': ['首段摘录'], 'verifyDrawerText': True})
    return entries, gate


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('bank', type=Path)
    parser.add_argument('sheet', type=Path)
    parser.add_argument('out', type=Path)
    args = parser.parse_args()
    entries, gate = inventory(load(args.bank), load(args.sheet))
    args.out.mkdir(parents=True, exist_ok=True)
    for name, content in [('qa.catalog.json', entries), ('qa.catalog-gate.json', gate)]:
        (args.out / name).write_text(json.dumps(content, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'{len(entries)} 条目 / {sum(len(x["passages"]) for x in entries)} 段 / {len(gate)} 条原文入口用例')


if __name__ == '__main__':
    main()
