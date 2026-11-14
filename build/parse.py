# -*- coding: utf-8 -*-
import re, json, io, os

SRC = r"C:/Users/Flynn Lee/Desktop/新建文件夹/MD指挥中心业务复习手册V6 .md"
raw = open(SRC, encoding='utf-8').read().replace('\r\n', '\n')

def unescape(t):
    # markdown escaped pipes/underscores/colons
    t = t.replace('\\|', '|').replace('\\_', '_').replace('\\:', ':').replace('\\#', '#')
    t = t.replace('\\[', '[').replace('\\]', ']')
    return t

LINK_RE = re.compile(r'\[([^\]]+)\]\((https?://[^\)]+)\)')

def clean_inline(t):
    t = unescape(t).strip()
    t = re.sub(r'[ \t]+', ' ', t)
    return t.strip(' ')

def split_links(t):
    """return (plain_text_without_urls, [{t,u}])"""
    links = []
    def rep(m):
        links.append({'t': clean_inline(m.group(1)), 'u': m.group(2).strip()})
        return m.group(1)
    plain = LINK_RE.sub(rep, t)
    # bare urls
    for m in re.finditer(r'(?<!\]\()(https?://[^\s\)，、]+)', plain):
        links.append({'t': '', 'u': m.group(1)})
    plain = re.sub(r'(?<!\]\()https?://[^\s\)，、]+', '', plain)
    return clean_inline(plain), links

def parse_block(body):
    lines = body.split('\n')
    # strip common leading whitespace of section headings (file has inconsistent indent)
    sections = []
    cur = None
    for ln in lines:
        m = re.match(r'^\s{0,4}#{2,4}\s*(.+?)\s*$', ln)
        if m:
            cur = {'k': m.group(1).strip(), 'lines': []}
            sections.append(cur)
        elif cur is not None:
            cur['lines'].append(ln)
    out = {}
    for sec in sections:
        key = sec['k']
        txt = '\n'.join(sec['lines'])
        out[key] = txt
    return out

def parse_list(txt):
    """parse numbered / bulleted list, join wrapped lines"""
    items = []
    cur = None
    for ln in txt.split('\n'):
        s = ln.strip()
        if not s:
            continue
        m = re.match(r'^(?:\d+[\.\)、]|[-*·])\s*(.+)$', s)
        if m:
            if cur is not None:
                items.append(cur)
            cur = m.group(1).strip()
        else:
            if cur is not None:
                # continuation line
                cur = cur + ' ' + s
            else:
                cur = s
    if cur is not None:
        items.append(cur)
    res = []
    for it in items:
        plain, links = split_links(it)
        plain = re.sub(r'\s{2,}', ' ', plain).strip()
        if plain or links:
            res.append({'text': plain, 'links': links})
    return res

def parse_plain(txt):
    """plain paragraph(s) -> list of strings"""
    txt = re.sub(r'\n{2,}', '\n', txt)
    parts = [p.strip() for p in txt.split('\n') if p.strip()]
    # merge lines that are not list items
    merged = []
    for p in parts:
        if merged and not re.match(r'^(?:\d+[\.\)、]|[-*·])\s', p) and not merged[-1].endswith(('。','；','.','！','?','？')):
            merged[-1] += p
        else:
            merged.append(p)
    out = []
    for p in merged:
        plain, _ = split_links(p)
        plain = re.sub(r'^(?:\d+[\.\)、]|[-*·])\s*', '', plain).strip()
        plain = re.sub(r'\s{2,}', ' ', plain)
        if plain:
            out.append(plain)
    return out

# split entries
pat = re.compile(r'^\s{0,3}##\s*(FAQ-\d+)\s*(.*)$', re.M)
matches = list(pat.finditer(raw))
items = []
for i, m in enumerate(matches):
    fid = m.group(1)
    title = unescape(m.group(2)).strip()
    start = m.end()
    end = matches[i+1].start() if i+1 < len(matches) else len(raw)
    body = raw[start:end]
    secs = parse_block(body)

    def get(*names):
        for n in names:
            for k, v in secs.items():
                if k.replace(' ', '') == n:
                    return v
        return ''

    q_txt = get('问题')
    question = ' '.join(parse_plain(q_txt)) if q_txt else ''
    phras = parse_plain(get('用户可能这样问'))
    kw_txt = get('关键词')
    keywords = [k.strip() for k in re.split(r'[、,，]', unescape(kw_txt).replace('\n', ' ')) if k.strip()]
    answer = parse_list(get('标准答案'))
    steps = parse_list(get('操作步骤'))
    special = parse_list(get('特殊情况'))
    related_raw = get('关联FAQ')
    related = re.findall(r'FAQ-\d+', unescape(related_raw))
    links = []
    for it in parse_list(get('相关链接')):
        if it.get('links'):
            links.extend(it['links'])
        elif it['text']:
            links.append({'t': it['text'], 'u': ''})
    items.append({
        'id': fid, 'title': title, 'question': question,
        'phrasings': phras, 'keywords': keywords,
        'answer': answer, 'steps': steps, 'special': special,
        'related': sorted(set(related)), 'links': links,
        'rawLen': len(body)
    })

data = {'source': {'file': 'MD指挥中心业务复习手册V6 .md', 'code': 'NYUSH-SAFETY-201', 'count': len(items)}, 'items': items}
json.dump(data, open('parsed.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

# QC
print('entries:', len(items))
for it in items:
    flags = []
    if not it['question']: flags.append('无问题')
    if not it['answer']: flags.append('无答案')
    if not it['steps']: flags.append('无步骤')
    if not it['phrasings']: flags.append('无问法')
    if not it['keywords']: flags.append('无关键词')
    if flags: print(it['id'], it['title'], flags)
print('total answer bullets:', sum(len(i['answer']) for i in items))
print('total steps:', sum(len(i['steps']) for i in items))
print('avg answer len:', round(sum(len(a['text']) for i in items for a in i['answer'])/sum(len(i['answer']) for i in items),1))
print('sample:', json.dumps(items[0], ensure_ascii=False)[:600])
