"""Resolve a reviewed intent sheet against the bank without modifying the bank."""
import hashlib
import itertools
import math
import re

CATEGORIES = {'procedure', 'fee_time', 'place_access'}
ROLE_NAMES = {'condition', 'step', 'rule', 'exception'}
POINT_ID = re.compile(r'(answer|steps|special):([0-9]{1,4})')


def require(condition, message):
    if not condition:
        raise ValueError(message)


def short_text(value, limit):
    return isinstance(value, str) and bool(value.strip()) and len(value) <= limit


def compile_intents(sheet, bank, phrase_key):
    require(isinstance(sheet, dict) and sheet.get('schemaVersion') == 1,
            '问答审核表版本无效')
    rows = sheet.get('rules')
    require(isinstance(rows, list) and 0 < len(rows) <= 200, '问答审核表缺少有效规则')
    items = {item['id']: item for item in bank['items']}
    keys = {}
    batches = []
    templates = {}
    total_variants = 0
    names = set()
    rules = []

    for row in rows:
        require(isinstance(row, dict), '问答规则必须是对象')
        name = row.get('id')
        require(short_text(name, 64) and name not in names and re.fullmatch(r'[a-z0-9.-]+', name),
                '问答规则编号无效或重复')
        names.add(name)

        def check(condition, message):
            require(condition, f'{name}: {message}')

        category = row.get('category')
        check(isinstance(category, str) and category in CATEGORIES and short_text(row.get('intent'), 100),
              '缺少有效类别或意图')
        scope = row.get('scope')
        check(isinstance(scope, dict)
              and all(short_text(scope.get(field), 300) for field in ('place', 'actor', 'condition', 'excluded')),
              '缺少适用地点、对象、条件或排除项')
        item_id = row.get('itemId')
        check(isinstance(item_id, str) and item_id in items, '条目编号不存在或无效')
        item = items[item_id]
        requirements = row.get('required')
        check(isinstance(requirements, list) and 0 < len(requirements) <= 16, '缺少必需出处')
        points = set()
        verified = []
        for ref in requirements:
            check(isinstance(ref, dict), '出处必须是对象')
            point = ref.get('pointId')
            match = POINT_ID.fullmatch(point) if isinstance(point, str) else None
            role = ref.get('role')
            check(match is not None and point not in points and isinstance(role, str) and role in ROLE_NAMES,
                  '段落定位、角色无效或段落重复')
            points.add(point)
            section, index = match.group(1), int(match.group(2))
            passages = item.get(section) or []
            check(index < len(passages), f'段落 {point} 不存在')
            text = passages[index]['text'].strip()
            check(bool(text) and hashlib.sha256(text.encode('utf-8')).hexdigest() == ref.get('sourceSha256'),
                  f'段落 {point} 原文已变，需核对后更新审核表')
            quote = ref.get('quote')
            check(quote is None or (short_text(quote, 500) and quote in text), f'段落 {point} 的节选不在原文中')
            verified.append({'pointId': point, 'sourceText': text, **({'quote': quote} if quote else {})})

        steps = [ref['pointId'] for ref in requirements if ref['role'] == 'step']
        check(not steps or (all(point.startswith('steps:') for point in steps)
                            and steps == sorted(steps, key=lambda point: int(point.split(':')[1]))),
              '操作步骤须引用步骤区并保持原有顺序')
        rules.append({'itemId': item_id, 'required': verified})

        def add_forms(forms, destination):
            nonlocal total_variants
            check(isinstance(forms, list) and 0 < len(forms) <= 24, '缺少完整问句模板')
            count = 0
            for form in forms:
                check(isinstance(form, list) and 0 < len(form) <= 6
                      and all(isinstance(part, list) and 0 < len(part) <= 20
                              and all(short_text(word, 120) for word in part) for part in form), '问句模板无效')
                count += math.prod(map(len, form))
                check(count <= 500, '一组问句扩展超过 500 条')
                for variant in itertools.product(*form):
                    key = phrase_key(''.join(variant))
                    check(2 <= len(key) <= 180, '问句长度无效')
                    check(key not in keys or keys[key] == destination, f'问法撞到不同意图或排除项 ({name})')
                    keys[key] = destination
            total_variants += count
            check(total_variants <= 20000, '问答审核表展开超过 20000 条')
            batches.append({'forms': forms, 'destination': destination})

        def add_templates(forms, destination):
            check(isinstance(forms, list) and len(forms) <= 8, '组合问句模板数量无效')
            for form in forms:
                check(isinstance(form, list) and 2 <= len(form) <= 10, '组合问句需要 2 至 10 个位置')
                parts = []
                required_parts = 0
                for part in form:
                    check(isinstance(part, list) and 0 < len(part) <= 20, '组合问句位置缺少可用词语')
                    alternatives = set()
                    for word in part:
                        check(word == '' or short_text(word, 48), '组合问句词语过长或无效')
                        key = phrase_key(word)
                        check(word == '' or bool(key), '仅空字符串可表示可省略的语气词')
                        alternatives.add(key)
                    check(any(alternatives), '组合问句位置不能只含空字符串')
                    required_parts += int('' not in alternatives)
                    parts.append(tuple(sorted(alternatives)))
                check(required_parts >= 2, '组合问句至少须保留两个必填位置')
                signature = tuple(parts)
                check(signature not in templates or templates[signature] == destination, '组合问句模板归属冲突')
                templates[signature] = destination
                check(len(templates) <= 200, '组合问句模板展开超过 200 组')

        destination = len(rules) - 1
        add_forms(row.get('forms'), destination)
        add_templates(row.get('templates', []), destination)
        boundaries = row.get('unsupported', [])
        check(isinstance(boundaries, list) and len(boundaries) <= 12, '排除项无效')
        for boundary in boundaries:
            check(isinstance(boundary, dict) and short_text(boundary.get('clarify'), 250), '排除项缺说明')
            forms, patterns = boundary.get('forms', []), boundary.get('templates', [])
            check(bool(forms or patterns), '排除项缺少完整问句或组合模板')
            if forms != []:
                add_forms(forms, boundary['clarify'])
            add_templates(patterns, boundary['clarify'])

    compiled_templates = [{'parts': parts, 'destination': destination}
                          for parts, destination in templates.items()]
    return {'rules': rules, 'batches': batches, 'templates': compiled_templates}, len(keys)
