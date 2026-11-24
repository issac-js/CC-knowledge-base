"""Copy the approved local alias tables from the verified v2.9.22 rollback HTML."""
import argparse
import ast
import hashlib
import json
from pathlib import Path
import re
import os


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("html", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    content = args.html.read_bytes()
    expected = "74bd4b7c78215246197dcd41d32b5cf4e1101618e3862439693cac9e2bf9aa62"
    if hashlib.sha256(content).hexdigest() != expected:
        parser.error("需要已核对摘要的线上 v2.9.22 回滚 HTML")
    script = content.decode("utf-8").rsplit("<script>", 1)[-1].split("</script>", 1)[0]
    aliases = {}
    for name in ("QA_NAME_ALIAS_EXTRA", "QA_PERSON_EXTRA"):
        rows = re.findall(rf"^const {name} = (\{{[\s\S]*?^\}});", script, re.M)
        if len(rows) != 1:
            parser.error(f"未找到唯一人员别名声明 {name}")
        aliases[name] = ast.literal_eval(rows[0])
    with open(args.output, "x", encoding="utf-8", opener=lambda p, flags: os.open(p, flags, 0o600)) as target:
        json.dump(aliases, target, ensure_ascii=False)
    print("已在本地保存人员别名。")


if __name__ == "__main__":
    main()
