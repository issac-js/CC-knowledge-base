"""Build and verify v2.9.56 locally. Never publishes or writes to the live dist."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

from qa_upgrade import ROOT, load_pair, read, require

TARGET = ('2.9.56', 'ea41d8d927e3b546', 1866800,
          'df260de34430aa2dcdd98d0974b1055c3f45801e583648ceaabd166fc8e1ccba')
HISTORY = 'c169c8011745ec3a274616657102707128c1db13381d48f2e9ae4821aa656fce'


def run(*cmd, cwd=ROOT):
    env = dict(os.environ, PYTHONUTF8='1')
    subprocess.run(list(map(str, cmd)), cwd=cwd, env=env, check=True)


def check_pair(folder):
    meta = read(folder / 'version.json')
    html = (folder / 'index.html').read_bytes()
    require(tuple(meta.get(k) for k in ('version', 'buildId', 'bytes', 'sha256')) == TARGET
            and (len(html), hashlib.sha256(html).hexdigest()) == TARGET[2:], '候选版本或摘要不符')


def check_gates(stage, base, candidate):
    # Keep the 207 retrieval fixtures byte-independent from later UI changes.
    cases = []
    for gate in sorted((ROOT / 'release').glob('retrieval-gate-v*.json')):
        cases.extend(read(gate))
    canon = json.dumps(cases, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    require(len(cases) == 207 and hashlib.sha256(canon.encode()).hexdigest() == HISTORY,
            '原始题集摘要有变化，请使用干净检出目录')
    history = stage / 'history.json'
    history.write_text(canon, encoding='utf-8')
    run('node', 'tools/eval_retrieval.cjs', '--no-regression', history, base, candidate)
    # Published UI changes for v2.9.35 and v2.9.37. No edits to the historical gates.
    for name, changes in read(ROOT / 'release/qa-ui-contract.json').items():
        ui = read(ROOT / 'release' / name)
        for index, overrides in changes.items():
            ui[int(index)].update(overrides)
        gate = stage / name
        gate.write_text(json.dumps(ui, ensure_ascii=False), encoding='utf-8')
        run('node', 'tools/check_qa_release_ui.cjs', gate, candidate)
    run('node', 'tools/audit_citation_text.cjs', candidate)
    run('node', 'tools/audit_procedure_coverage.cjs', '--strict', '--summary', candidate)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--baseline', type=Path, required=True, help='v2.9.53 或 v2.9.55 原始配套目录')
    parser.add_argument('--output', type=Path, required=True, help='新的本地隔离目录')
    parser.add_argument('--offline', action='store_true', help='同时验收 file://，正式发布前必选')
    opts = parser.parse_args()
    base, output = opts.baseline.resolve(), opts.output.resolve()
    require(not output.exists() and output.name.lower() != 'dist', '请使用全新的非 dist 候选目录')
    load_pair(base)
    with TemporaryDirectory() as tmp:
        stage = Path(tmp)
        shutil.copyfile(ROOT / 'build.py', stage / 'build.py')
        for directory in ('src', 'tools', 'release'):
            shutil.copytree(ROOT / directory, stage / directory,
                            ignore=shutil.ignore_patterns('__pycache__', '*.pyc'))
        (stage / 'build').mkdir()
        dist = stage / 'dist'
        for _ in range(2):
            run(sys.executable, 'build.py', '--from-release', base, cwd=stage)
            check_pair(dist)
        candidate = dist / 'index.html'
        check_gates(stage, base / 'index.html', candidate)
        run('node', 'tools/check_qa_topics.cjs', candidate)
        run('node', 'tools/check_qa_coverage.cjs', candidate, *(['--offline'] if opts.offline else []))
        check_pair(dist)
        output.mkdir(parents=True)
        for name in ('index.html', 'version.json'):
            shutil.copyfile(dist / name, output / name)
        check_pair(output)
    print('PASS v2.9.56', '含离线验收' if opts.offline else '未执行 file:// 验收', output)


if __name__ == '__main__':
    main()
