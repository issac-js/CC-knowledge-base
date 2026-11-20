#!/usr/bin/env python3
"""解析 NYUSH-SAFETY-202 联系手册 Markdown → 题库条目 JSON。

用法：
  python tools/parse_contact_manual.py <manual.md> <out.json>

只解析结构与文本，不改写知识内容、不生成题目。
"""
import json
import re
import sys

HEAD = re.compile(r'^## FAQ-(\d{3})\s+(.+?)\s*$')
SUB = re.compile(r'^### (.+?)\s*$')


def clean(line):
    s = line.strip()
    # Markdown 行尾两个空格是软换行
    s = s.rstrip('  ')
    # 去掉链接语法，保留显示文字
    s = re.sub(r'\[([^\]]+)\]\([^)]+\)', r'\1', s)
    # 反转义 Markdown 中的转义符
    s = s.replace('\\*', '*').replace('\\[', '[').replace('\\]', ']').replace('\\+', '+').replace('\\:', ':')
    return s.strip()


def numbered_block(lines):
    """把 '1. xxx' 列表转成 [{text,label,body,keys,links}]"""
    out = []
    for raw in lines:
        s = clean(raw)
        if not s:
            continue
        m = re.match(r'^(\d+)\.\s*(.+)$', s)
        text = m.group(2) if m else s
        label = ''
        body = text
        # 「标题：内容」拆出 label
        cm = re.match(r'^([^：:]{2,18})[：:]\s*(.+)$', text)
        if cm and len(cm.group(2)) > 3:
            label = cm.group(1).strip()
            body = cm.group(2).strip()
        out.append({'text': text, 'links': [], 'label': label, 'body': body, 'keys': []})
    return out


def bullets(lines):
    out = []
    for raw in lines:
        s = clean(raw)
        if not s:
            continue
        s = re.sub(r'^[-*]\s+', '', s)
        if s:
            out.append(s)
    return out


def parse(path):
    text = open(path, encoding='utf-8').read().split('\n')
    items = []
    cur = None
    section = None

    for line in text + ['## END']:
        h = HEAD.match(line)
        if h:
            if cur:
                items.append(cur)
            cur = {'id': 'FAQ-' + h.group(1), 'title': h.group(2).strip(),
                   'question': '', 'phrasings': [], 'keywords': [],
                   'answer': [], 'steps': [], 'special': [],
                   'related': [], 'links': [], 'anchors': [], 'labels': [],
                   'topic': 'contact', 'rawLen': 0, 'no': h.group(1)}
            section = None
            continue
        if line.startswith('## '):
            if cur:
                items.append(cur)
                cur = None
            section = None
            continue
        if cur is None:
            continue
        sub = SUB.match(line)
        if sub:
            section = sub.group(1).strip()
            continue
        if section is None or not line.strip():
            continue

        if section == '问题':
            cur['question'] += (' ' if cur['question'] else '') + clean(line)
        elif section == '用户可能这样问':
            v = bullets([line])
            if v:
                cur['phrasings'].extend(v)
        elif section == '关键词':
            s = clean(line)
            if s:
                cur['keywords'].extend([x.strip() for x in re.split(r'[、,，]', s) if x.strip()])
        elif section == '标准答案':
            cur['answer'].extend(numbered_block([line]))
        elif section == '操作步骤':
            cur['steps'].extend(numbered_block([line]))
        elif section == '特殊情况':
            cur['special'].extend(numbered_block([line]))
        elif section == '关联FAQ':
            s = clean(line)
            if s:
                cur['related'].extend(re.findall(r'FAQ-\d{3}', s))
        elif section == '相关链接':
            s = line.strip()
            m = re.search(r'\[([^\]]+)\]\(([^)]+)\)', s)
            if m:
                cur['links'].append({'t': m.group(1), 'u': m.group(2)})

    for it in items:
        it['labels'] = [b.get('label') for b in it['answer'] if b.get('label')][:6]
        it['rawLen'] = sum(len(b.get('text', '')) for sec in ('answer', 'steps', 'special') for b in it[sec])
        it['phrasings'] = list(dict.fromkeys(it['phrasings']))[:10]
        it['keywords'] = list(dict.fromkeys(it['keywords']))[:30]
        it['related'] = list(dict.fromkeys(it['related']))[:8]
        it['links'] = it['links'][:6]
    return items


if __name__ == '__main__':
    src, dst = sys.argv[1], sys.argv[2]
    out = parse(src)
    with open(dst, 'w', encoding='utf-8') as f:
        json.dump({'source': 'NYUSH-SAFETY-202', 'items': out}, f, ensure_ascii=False, separators=(',', ':'))
    print(f'parsed {len(out)} items -> {dst}')
    for it in out:
        print(it['id'], it['title'], '| a', len(it['answer']), 's', len(it['steps']), 'x', len(it['special']),
              '| ph', len(it['phrasings']), 'kw', len(it['keywords']), 'len', it['rawLen'])
