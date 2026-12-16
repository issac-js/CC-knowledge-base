# -*- coding: utf-8 -*-
"""打包 E118 业务知识库：src/* + build/data*.json + pinned SDK → 单文件 HTML

用法：
    python build.py            # 生成 E118指挥中心业务知识库.html 并同步 dist/index.html
    python build.py --no-dist  # 只生成根目录文件，不写 dist/

说明：
- 题库优先取 build/data.json；仓库内只有 build/data.sample.json（样例），
  完整题库含内部业务内容，未纳入版本库。
- 云 SDK 与 FSRS 固定版本存于 src/lib；构建验证 SHA-256，缺失或不匹配即失败。
"""
import base64
import gzip
import datetime
import hashlib
import json
import os
import re
import shutil
import sys
import argparse
import unicodedata
from pathlib import Path

BASE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(BASE, 'src')
BUILD = os.path.join(BASE, 'build')
OUT = os.path.join(BASE, 'E118指挥中心业务知识库.html')

js_parts = [
    'lib/ts-fsrs.js', 'app.core.js', 'app.learning.js', 'app.teaching.js', 'app.quick-data.js', 'app.quick-progress.js', 'app.quick.js', 'app.arena.js', 'app.views.js', 'app.views2.js', 'app.export.js',
    'app.import.js', 'app.cloud.js', 'app.handbook.js', 'app.qa.js', 'app.boot.js', 'app.update.js',
]


def pick_data():
    full = os.path.join(BUILD, 'data.json')
    sample = os.path.join(BUILD, 'data.sample.json')
    if os.path.exists(full):
        return full, False
    if os.path.exists(sample):
        return sample, True
    raise SystemExit('缺少题库：build/data.json 或 build/data.sample.json')


def ensure_sdk():
    manifest = json.load(open(os.path.join(SRC, 'lib', 'manifest.json'), encoding='utf-8'))
    for name, spec in manifest.items():
        raw = open(os.path.join(SRC, 'lib', name), 'rb').read()
        if hashlib.sha256(raw).hexdigest() != spec['sha256']:
            raise SystemExit('第三方文件摘要不匹配：' + name)
    return open(os.path.join(SRC, 'lib', 'workbuddy-cloud-sdk.js'), encoding='utf-8').read()

def search_phrase_key(phrase):
    text = unicodedata.normalize('NFKC', phrase).lower()
    text = re.sub(r'^(?:你好[，, ]*|请问[，, ]*)+', '', text)
    text = re.sub(r'[。？！?!\s]*谢谢[。？！?!\s]*$', '', text)
    return re.sub(r'''[\s，。；：、！？,.;:!?（）()「」“”"'\-—…·/\\\[\]{}<>《》|]''', '', text)


def apply_reviewed_phrase_owners(data):
    items = {item.get('id'): item for item in data.get('items', [])}
    corrections = json.loads((Path(SRC) / 'reviewed-phrase-owners.json').read_text(encoding='utf-8'))
    for correction in corrections:
        prior, owner = items.get(correction['from']), items.get(correction['to'])
        if prior is None or owner is None:
            continue
        key = search_phrase_key(correction['phrase'])
        prior_phrases = prior.get('phrasings') or []
        moved = [p for p in prior_phrases if isinstance(p, str) and search_phrase_key(p) == key]
        if not moved:
            continue
        prior['phrasings'] = [p for p in prior_phrases if p not in moved]
        existing = owner.get('phrasings') or []
        if not any(isinstance(p, str) and search_phrase_key(p) == key for p in existing):
            owner['phrasings'] = [*existing, moved[0]]


def audit_search_index(data):
    items = data.get('items', [])
    ids = {item.get('id') for item in items}
    phrase_owners = {}
    removed = 0
    for item in items:
        if isinstance(item.get('related'), list):
            kept = [target for target in item['related'] if isinstance(target, str) and target in ids]
            removed += len(item['related']) - len(kept)
            item['related'] = kept
        for phrase in item.get('phrasings') or []:
            if not isinstance(phrase, str):
                continue
            key = search_phrase_key(phrase)
            if key:
                phrase_owners.setdefault(key, set()).add(item.get('id'))
    shared = sum(len(owners) > 1 for owners in phrase_owners.values())
    print(f'search index: {shared} shared phrasing groups, {removed} invalid related links removed from build')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--no-dist', action='store_true')
    parser.add_argument('--require-full', action='store_true', help='生产构建必须存在本地完整题库')
    parser.add_argument('--expected-count', type=int, help='核对预计题库条数，防止发布时误换库')
    parser.add_argument('--quick-bank', help='本地来源绑定快练覆盖文件')
    parser.add_argument('--rewrite-bank', help='本地已审白话题覆盖文件')
    parser.add_argument('--require-practical-coverage', action='store_true', help='白话业务题未审核或漏要点时停止生产构建')
    parser.add_argument('--require-arena-ready', action='store_true', help='每条缺少可独立回忆的白话题时停止练习场生产构建')
    parser.add_argument('--compress', action='store_true', help='题库 gzip+base64 内嵌（体积约 -80%%，需 DecompressionStream）')
    parser.add_argument('--person-aliases', type=Path, help='授权环境的人员别名 JSON')
    parser.add_argument('--qa-intents', type=Path, help='授权环境的问答结构化审核表')
    parser.add_argument('--qa-handbook', type=Path, help='独立的学生行为准则来源与问答规则')
    parser.add_argument('--require-quick-coverage', action='store_true', help='缺条目或缺原文段落映射则停止构建')
    parser.add_argument('--from-v2953', '--from-release', type=Path, help='从已核准 v2.9.53 或 v2.9.55 的配套目录重建完整版本')
    args = parser.parse_args()
    if args.from_v2953:
        if any((args.qa_intents, args.qa_handbook, args.person_aliases, args.quick_bank, args.rewrite_bank)):
            parser.error('不能混用已核准版本和外部输入')
        args.compress = args.require_full = args.require_arena_ready = True
        args.require_practical_coverage = args.require_quick_coverage = True
        args.expected_count = 168
    tpl = open(os.path.join(SRC, 'template.html'), encoding='utf-8').read()
    css = open(os.path.join(SRC, 'style.css'), encoding='utf-8').read()
    js = '\n\n'.join(open(os.path.join(SRC, f), encoding='utf-8').read() for f in js_parts)
    if args.person_aliases:
        aliases = json.loads(args.person_aliases.read_text(encoding='utf-8'))
        name_aliases = aliases.get('QA_NAME_ALIAS_EXTRA') if isinstance(aliases, dict) else None
        person_aliases = aliases.get('QA_PERSON_EXTRA') if isinstance(aliases, dict) else None
        def alias_text(value):
            return isinstance(value, str) and 0 < len(value.strip()) <= 64
        if (not isinstance(name_aliases, dict) or not all(alias_text(k) and alias_text(v) for k, v in name_aliases.items())
                or not isinstance(person_aliases, dict) or not all(alias_text(k) and isinstance(v, list)
                and all(alias_text(alias) for alias in v) for k, v in person_aliases.items())):
            raise SystemExit('人员别名文件格式无效')
        for name, mapping in [('QA_NAME_ALIAS_EXTRA', name_aliases), ('QA_PERSON_EXTRA', person_aliases)]:
            marker = f'/*PRIVATE_{name}*/{{}}'
            if js.count(marker) != 1:
                raise SystemExit('人员别名构建占位符数量错误')
            inline = json.dumps(mapping, ensure_ascii=True).replace('<', '\\u003c')
            js = js.replace(marker, inline)

    if args.from_v2953:
        from tools.qa_upgrade import load_pair, compile_upgrade
        data, original_payload, values = load_pair(args.from_v2953)
        is_sample = False
    else:
        data_path, is_sample = pick_data()
        data = json.load(open(data_path, encoding='utf-8'))
    if args.require_full and is_sample:
        raise SystemExit('拒绝生产构建：缺少本地 build/data.json；样例包不能覆盖线上完整题库')
    if args.expected_count is not None and len(data.get('items', [])) != args.expected_count:
        raise SystemExit('题库条数与预期不符，已停止构建')
    from tools.quick_bank import apply_overlay
    overlay = json.load(open(args.quick_bank, encoding='utf-8')) if args.quick_bank else None
    try:
        data, quick_report = apply_overlay(data, overlay, args.require_quick_coverage)
        rewrite = json.load(open(args.rewrite_bank,encoding='utf-8')) if args.rewrite_bank else None
        if rewrite is not None or args.require_practical_coverage:
            data, quick_report = apply_overlay(data,rewrite,args.require_quick_coverage,args.require_practical_coverage,editorial=bool(args.rewrite_bank))
    except ValueError as e:
        raise SystemExit(str(e))
    if args.require_arena_ready:
        missing=[r['id'] for r in quick_report['rows'] if not r['recallQuestions']]
        if missing:
            raise SystemExit('练习场缺少可独立回忆的已审核题：'+', '.join(missing))
    apply_reviewed_phrase_owners(data)
    audit_search_index(data)
    if args.from_v2953:
        js = compile_upgrade(js, data, values)
    if args.qa_intents:
        from tools.qa_intents import compile_intents
        try:
            sheet = json.loads(args.qa_intents.read_text(encoding='utf-8-sig'))
            intents, phrase_count = compile_intents(sheet, data, search_phrase_key)
        except (OSError, ValueError) as e:
            raise SystemExit('问答审核表校验失败：' + str(e))
        marker = '/*PRIVATE_QA_INTENTS*/{}'
        if js.count(marker) != 1:
            raise SystemExit('问答审核表构建占位符数量错误')
        js = js.replace(marker, json.dumps(intents, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c'))
        print(f"reviewed QA intents: {len(intents['rules'])} rules, {phrase_count} normalized queries")
    if args.qa_handbook:
        from tools.qa_handbook import compile_handbook
        try:
            handbook = compile_handbook(json.loads(args.qa_handbook.read_text(encoding='utf-8-sig')), data, search_phrase_key)
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as e:
            raise SystemExit('学生行为准则校验失败：' + str(e))
        marker = '/*PRIVATE_QA_HANDBOOK*/{}'
        if js.count(marker) != 1:
            raise SystemExit('学生行为准则构建占位符数量错误')
        js = js.replace(marker, json.dumps(handbook, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c'))
        print(f"handbook: {len(handbook['entries'])} entries, {len(handbook['passages'])} passages, {len(handbook['rules'])} intents")
    ver_m = re.search(r"APP_VERSION\s*=\s*'([^']+)'", js)
    app_version = ver_m.group(1) if ver_m else '0.0.0'
    raw = json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    if len(raw)>8*1024*1024:
        raise SystemExit('题库还原后的JSON超过8MB，请先精简重复题，不能只检查压缩体积')
    if args.from_v2953:
        if gzip.decompress(base64.b64decode(original_payload)) != raw:
            raise SystemExit('题库与授权基线不同')
        payload = original_payload
        bank_enc = 'gzip-base64'
    elif args.compress:
        compressed = bytearray(gzip.compress(raw, 9, mtime=0))
        # Some Python/zlib versions use a platform-specific gzip OS byte.
        compressed[9] = 255
        payload = base64.b64encode(compressed).decode('ascii')
        bank_enc = 'gzip-base64'
    else:
        payload = raw.decode('utf-8').replace('</', '<\\/')
        bank_enc = 'json'

    if len(payload.encode('utf-8')) > 8*1024*1024:
        raise SystemExit('题库与快练超过8MB，请先精简或拆分，避免浏览器备份无法恢复')
    sdk = ensure_sdk().replace('</script', '<\\/script')

    for marker in ['/*__CSS__*/', '/*__SDK__*/', '__BANK_JSON__', '/*__APP__*/']:
        if tpl.count(marker) != 1:
            raise SystemExit('构建占位符数量错误：' + marker)

    html = (tpl.replace('/*__CSS__*/', css)
               .replace('/*__SDK__*/', sdk)
               .replace('__BANK_ENC__', bank_enc)
               .replace('__BANK_JSON__', payload)
               .replace('/*__APP__*/', js))

    if html.count('__BUILD_ID__')!=1 or html.count('@@SZ0000000000@@')!=1:
        raise SystemExit('更新构建占位符数量错误')
    build_id=hashlib.sha256(html.encode('utf-8')).hexdigest()[:16]
    html=html.replace('__BUILD_ID__',build_id)
    html = html.replace('@@SZ0000000000@@', '@@SZ%010d@@' % len(html.encode('utf-8')))
    open(OUT, 'w', encoding='utf-8', newline='\n').write(html)
    print('built %s  %.1f KB  (%d 条 / %s)' % (
        os.path.basename(OUT), len(html.encode('utf-8')) / 1024,
        len(data.get('items', [])), '样例题库' if is_sample else '完整题库'))

    print('quick bank: %d questions, %d/%d source paragraphs mapped' % (quick_report['questions'], quick_report['mappedPoints'], quick_report['sourcePoints']))
    if args.no_dist:
        return

    dist = os.path.join(BASE, 'dist')
    os.makedirs(dist, exist_ok=True)
    shutil.copyfile(OUT, os.path.join(dist, 'index.html'))
    with open(os.path.join(dist, 'version.json'), 'w', encoding='utf-8') as f:
        json.dump({'version': app_version, 'buildId': build_id, 'sha256': hashlib.sha256(html.encode('utf-8')).hexdigest(), 'bytes':len(html.encode('utf-8')), 'builtAt': datetime.datetime.now().astimezone().isoformat(timespec='seconds')}, f, ensure_ascii=False)
    print('synced dist/index.html + version.json (%s / %s)' % (app_version, build_id))


if __name__ == '__main__':
    main()
