# -*- coding: utf-8 -*-
"""打包 E118 业务知识库：src/* + build/data*.json + vendor SDK → 单文件 HTML

用法：
    python build.py            # 生成 E118指挥中心业务知识库.html 并同步 dist/index.html
    python build.py --no-dist  # 只生成根目录文件，不写 dist/

说明：
- 题库优先取 build/data.json；仓库内只有 build/data.sample.json（样例），
  完整题库含内部业务内容，未纳入版本库。
- 云 SDK 若缺失，会自动从 jsdelivr 拉取一次到 vendor/；离线失败则产物不含云能力
  （应用仍可本地使用，云同步自动降级）。
"""
import json
import os
import shutil
import sys
import urllib.request

BASE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(BASE, 'src')
BUILD = os.path.join(BASE, 'build')
OUT = os.path.join(BASE, 'E118指挥中心业务知识库.html')
SDK_URL = 'https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@dev/lib/index.global.js'

js_parts = [
    'app.core.js', 'app.views.js', 'app.views2.js', 'app.export.js',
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
    path = os.path.join(BASE, 'vendor', 'workbuddy-cloud-sdk.js')
    if os.path.exists(path) and os.path.getsize(path) > 10_000:
        return open(path, encoding='utf-8').read()
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        print('vendor SDK 缺失，正在下载…')
        with urllib.request.urlopen(SDK_URL, timeout=20) as r:
            data = r.read()
        open(path, 'wb').write(data)
        return data.decode('utf-8')
    except Exception as e:  # 离线也能出包，只是没有云同步
        print('SDK 下载失败（%s），本次产物不含云能力' % e)
        return ''


def main():
    tpl = open(os.path.join(SRC, 'template.html'), encoding='utf-8').read()
    css = open(os.path.join(SRC, 'style.css'), encoding='utf-8').read()
    js = '\n\n'.join(open(os.path.join(SRC, f), encoding='utf-8').read() for f in js_parts)

    data_path, is_sample = pick_data()
    data = json.load(open(data_path, encoding='utf-8'))
    payload = json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')

    sdk = ensure_sdk().replace('</script', '<\\/script')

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
