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
import json
import os
import shutil
import sys
import hashlib

BASE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(BASE, 'src')
BUILD = os.path.join(BASE, 'build')
OUT = os.path.join(BASE, 'E118指挥中心业务知识库.html')

js_parts = [
    'lib/ts-fsrs.js', 'app.core.js', 'app.learning.js', 'app.views.js', 'app.views2.js', 'app.export.js',
    'app.import.js', 'app.cloud.js', 'app.boot.js',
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


def main():
    tpl = open(os.path.join(SRC, 'template.html'), encoding='utf-8').read()
    css = open(os.path.join(SRC, 'style.css'), encoding='utf-8').read()
    js = '\n\n'.join(open(os.path.join(SRC, f), encoding='utf-8').read() for f in js_parts)

    data_path, is_sample = pick_data()
    data = json.load(open(data_path, encoding='utf-8'))
    payload = json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')

    sdk = ensure_sdk().replace('</script', '<\\/script')

    for marker in ['/*__CSS__*/', '/*__SDK__*/', '__BANK_JSON__', '/*__APP__*/']:
        if tpl.count(marker) != 1:
            raise SystemExit('构建占位符数量错误：' + marker)

    html = (tpl.replace('/*__CSS__*/', css)
               .replace('/*__SDK__*/', sdk)
               .replace('__BANK_JSON__', payload)
               .replace('/*__APP__*/', js))

    open(OUT, 'w', encoding='utf-8', newline='\n').write(html)
    print('built %s  %.1f KB  (%d 条 / %s)' % (
        os.path.basename(OUT), len(html.encode('utf-8')) / 1024,
        len(data.get('items', [])), '样例题库' if is_sample else '完整题库'))

    if '--no-dist' in sys.argv:
        return

    dist = os.path.join(BASE, 'dist')
    os.makedirs(dist, exist_ok=True)
    shutil.copyfile(OUT, os.path.join(dist, 'index.html'))
    print('synced dist/index.html')


if __name__ == '__main__':
    main()
