"""Offline checks; never logs in, changes a cloud table, or calls a model."""
import ast
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]

def run(*args):
    subprocess.run(args, cwd=ROOT, check=True)

def main():
    for p in [ROOT / 'build.py', *ROOT.glob('tools/*.py'), *ROOT.glob('tests/*.py')]:
        ast.parse(p.read_text(encoding='utf-8'), filename=str(p))
    for p in [*ROOT.glob('src/*.js'), *ROOT.glob('tests/*.cjs')]:
        run('node', '--check', str(p))
    run('python', 'build.py')
    html = (ROOT / 'dist/index.html').read_text(encoding='utf-8')
    # Check the concatenated scope, not only isolated source files.
    app = html.rsplit('<script>', 1)[1].split('</script>', 1)[0]
    with tempfile.TemporaryDirectory() as tmp:
        js = Path(tmp) / 'app.js'
        js.write_text(app, encoding='utf-8')
        run('node', '--check', str(js))
    assert (ROOT / 'dist/index.html').read_bytes() == (ROOT / 'E118指挥中心业务知识库.html').read_bytes()
    run('node', '--test', 'tests/core.cjs','tests/arena.cjs','tests/update.cjs','tests/retrieval.cjs')
    run('python', 'tests/build_guards.py')
    run('python', 'tests/quick_bank_test.py')
    run('python','tests/plain_questions_test.py')
    print('PASS: syntax, pinned library integrity, single-file build, core regression checks')

if __name__ == '__main__':
    main()
