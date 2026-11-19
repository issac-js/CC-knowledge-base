# v2.6.2 · 更新检测与草稿保护交接

分支`fix/safe-app-update`，基于已核对与线上程序一致的v2.6.1源码73d2fad。当前为代码候选，Codex未合并main或发布应用。用户可复制 [WORKBUDDY_PROMPT.md](WORKBUDDY_PROMPT.md) 给WorkBuddy，授权其在全部必需检查通过后发布到原应用；失败停在待发布。

## 本次修复

- 改为同源GET版本文件、比较构建号，保留原访问参数。同大小新版本也可发现；不依赖Content-Length。
- 构建号覆盖题库、JS、CSS、模板和固定SDK。版本文件给出实际HTML摘要和字节数，随HTML一起部署。
- 点击更新后先确认版本，再同步捕获并检查所有活动草稿的写入；主刷题、未提交订正、快练、情境、练习场任一保存失败，停止重载并保留输入。
- 更新前保存当前标签页草稿副本。题目变化使旧轮失效时，可在数据页导出旧题目与首次选择；副本不自动套入新题，不上传云端，也不是完整备份。

实现与边界见 [SAFE_UPDATE.md](../docs/SAFE_UPDATE.md)。测试结果见 [ACCEPTANCE_v2.6.2.md](../docs/ACCEPTANCE_v2.6.2.md)。

## 生产构建

只使用WorkBuddy本机既有133条完整库及已审侧车；不重新编写或批量批准题目，不更改v2.6.1已修订的实验室内容。本次不改判分/排程/SQL、域名或账号。

```bash
python tools/check.py
python build.py --require-full --expected-count 133 --quick-bank build/quick.generated.json --rewrite-bank build/quick.rewrite.json --require-quick-coverage --require-practical-coverage --require-arena-ready --compress
```

若此前生产不加载可选原文生成包，可仅省略quick-bank参数，其他保护不变。完整库不随仓库分发。GitHub ZIP只含8条样例，不可覆盖生产。

## 发布契约

必须同时发布同一构建的`dist/index.html`与`dist/version.json`。验证manifest.buildId等于HTML的BUILD_ID，sha256和bytes匹配实际HTML；上线后带原访问参数检查真实版本文件，不能只看本地生成成功。

先保存实际在线HTML、版本文件、完整学习JSON与私有库/侧车。旧客户端仍运行旧刷新逻辑，首次升级前先完成当前作答或复制未提交文字，导出完整备份后重开链接。新保护在新页面加载后生效。

副本仅在当前标签页sessionStorage中暂存，关闭标签页会消失。完整备份仍用原数据页功能，副本和含内部题文的产物不得推GitHub。清空学习进度同时清除副本，普通清理副本不影响主成绩。

当前内容基线由平台核对为133条、8主题；若本机版本/条数已变化，先保留并核对，不得为了构建通过改数字或覆盖新版。真实账号同步、真机iOS、完整库发布后的行为仍由平台验证。本次Codex测试使用样例与合成数据，不将其称为线上或真机验收。
