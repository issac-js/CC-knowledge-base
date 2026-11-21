"""Offline checks; never logs in, changes a cloud table, or calls a model."""
import ast
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
BROWSER_FIXTURE = 'build/.browser-fixture/index.html'

def run(*args):
    subprocess.run(args, cwd=ROOT, check=True)

def build_sample_fixture(root=ROOT):
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp)
        shutil.copytree(root / 'src', stage / 'src')
        (stage / 'tools').mkdir()
        for script in (root / 'tools').glob('*.py'):
            shutil.copyfile(script, stage / 'tools' / script.name)
        shutil.copyfile(root / 'build.py', stage / 'build.py')
        (stage / 'build').mkdir()
        shutil.copyfile(root / 'build/data.sample.json', stage / 'build/data.sample.json')
        subprocess.run(['python', 'build.py'], cwd=stage, check=True)
        html = (stage / 'dist/index.html').read_bytes()
        assert html == (stage / 'E118指挥中心业务知识库.html').read_bytes()
        app = html.decode('utf-8').rsplit('<script>', 1)[1].split('</script>', 1)[0]
        js = stage / 'app.js'
        js.write_text(app, encoding='utf-8')
        subprocess.run(['node', '--check', str(js)], check=True)
        fixture = root / BROWSER_FIXTURE
        fixture.parent.mkdir(parents=True, exist_ok=True)
        fixture.write_bytes(html)

def main():
    for p in [ROOT / 'build.py', *ROOT.glob('tools/*.py'), *ROOT.glob('tests/*.py')]:
        ast.parse(p.read_text(encoding='utf-8'), filename=str(p))
    for p in [*ROOT.glob('src/*.js'), *ROOT.glob('tests/*.cjs')]:
        run('node', '--check', str(p))
    build_sample_fixture()
    run('node', '--test', 'tests/core.cjs','tests/arena.cjs','tests/update.cjs','tests/retrieval.cjs')
    run('python', 'tests/build_guards.py')
    run('python', 'tests/quick_bank_test.py')
    run('python','tests/plain_questions_test.py')
    print('PASS: syntax, pinned library integrity, single-file build, core regression checks')

if __name__ == '__main__':
    main()
