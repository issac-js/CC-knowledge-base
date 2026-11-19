"""Make a sample-only, reproducible WorkBuddy handoff. Does not publish."""
from pathlib import Path
import hashlib
import json
import re
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]

def digest(data):
    return hashlib.sha256(data).hexdigest()

def archive(path, files):
    with zipfile.ZipFile(path, 'w', compression=zipfile.ZIP_DEFLATED) as z:
        for name, data in sorted(files.items()):
            info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            z.writestr(info, data)

def main():
    version = re.search(r"const APP_VERSION = '([^']+)'", (ROOT/'src/app.learning.js').read_text()).group(1)
    sources = {}
    for folder in ['src', 'tests', 'tools', 'docs', 'release', '.github']:
        for p in sorted((ROOT/folder).rglob('*')):
            if p.is_file() and '__pycache__' not in p.parts:
                sources[p.relative_to(ROOT).as_posix()] = p.read_bytes()
    for name in ['build.py','build/data.sample.json','README.md','AGENTS.md','.gitignore','.gitattributes','THIRD_PARTY_NOTICES.md']:
        sources[name] = (ROOT/name).read_bytes()
    tree_hash = digest(b''.join(name.encode()+b'\0'+data+b'\0' for name,data in sorted(sources.items())))
    # Separate staging directory guarantees no local full bank enters the release.
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp)
        for name,data in sources.items():
            target = stage/name
            target.parent.mkdir(parents=True,exist_ok=True)
            target.write_bytes(data)
        subprocess.run(['python','tools/quick_bank.py','--input','build/data.sample.json','--output','build/quick.generated.json','--report','build/quick.coverage.json','--expected-count','8'],cwd=stage,check=True)
        subprocess.run(['python', 'build.py','--quick-bank','build/quick.generated.json','--require-quick-coverage','--expected-count','8','--compress'],cwd=stage,check=True)
        quick_report=json.loads((stage/'build/quick.coverage.json').read_text(encoding='utf-8'))
        html=(stage/'dist/index.html').read_bytes()
        version_info=json.loads((stage/'dist/version.json').read_text(encoding='utf-8'))
        version_info.pop('builtAt',None) # sample archive is reproducible
        version_file=(json.dumps(version_info,ensure_ascii=False,sort_keys=True)+'\n').encode()
    files = {'index.html':html, 'version.json':version_file, 'sync-v2.sql':sources['release/sync-v2.sql'], 'WORKBUDDY_HANDOFF.md':sources['release/WORKBUDDY_HANDOFF.md'], 'WORKBUDDY_PROMPT.md':sources['release/WORKBUDDY_PROMPT.md'], 'QUICK_COVERAGE.md':sources['docs/QUICK_COVERAGE.md'], 'QUESTION_STYLE.md':sources['docs/QUESTION_STYLE.md'],'PRACTICE_ARENA.md':sources['docs/PRACTICE_ARENA.md'],'SAFE_UPDATE.md':sources['docs/SAFE_UPDATE.md']}
    for p in (ROOT/'src/lib').glob('*.LICENSE'):
        files['licenses/'+p.name] = p.read_bytes()
    manifest = {'version':version, 'status':'WorkBuddy candidate; not imported or published by this tool', 'base_commit':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(), 'source_sha256':tree_hash,'sample_only':True,'sample_count':8,'default_mode':'reviewed practical questions only; source_memory requires optional reference mode','sample_foundation_questions':18,'production_editorial_review_complete':False,'practice_arena_storage':'local-only; included in JSON backup, not cloud payload','weekly_requires_learned_business_items':True,'deploy_together':['index.html','version.json'],'update_protection':'manifest buildId plus checked draft saves; no automatic refresh','sample_source_questions':quick_report['questions'],'sample_mapped_paragraphs':quick_report['mappedPoints'],'required_before_cloud_release':'preserve existing reviewed 133-item bank and sidecars; rebuild with --require-full --expected-count 133 --quick-bank build/quick.generated.json --rewrite-bank build/quick.rewrite.json --require-quick-coverage --require-practical-coverage --require-arena-ready --compress; WorkBuddy may publish only after the user sends the release prompt and all required checks pass; deploy matching index.html and version.json together; preserve existing domain and v2 RPC', 'requires_new_database_migration':False,'files':{name:digest(data) for name,data in files.items()}}
    files['release.json']=(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n').encode()
    out=ROOT/'dist';out.mkdir(exist_ok=True)
    archive(out/f'workbuddy-{version}.zip',files)
    archive(out/f'workbuddy-{version}-source.zip',sources)
    (out/'release.json').write_bytes(files['release.json'])
    print(f'PASS sample-only release {version}; source {tree_hash}; HTML {digest(html)}')

if __name__=='__main__':
    main()
