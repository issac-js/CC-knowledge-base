# E118 v2.9.55 发布指令

只更新原应用 `wbapp_c671AdRa9izmrmbo7R72eu`。本次仅升级本地问答、原文摘录和相应复验。授权在下列检查通过后发布，无需另找内网附件，无需先发布 v2.9.54。保持现有登录、分享、模型配置和数据库不变。请勿将内部文件、分享参数、密钥或人员资料上传 GitHub 或交给外部服务。

1. 在原应用绑定工作区记录实际绑定的 dist 路径和应用 ID。读取线上 index.html 与 version.json，原样备份到新建的 rollback 目录，核对回读一致。基线应为 2.9.53，构建号 `aed2406542fec952`，1,787,405 字节，HTML SHA-256 为 `e93a0cec59285d10d8822105d733e25651a8c9b3cb11ca86b7662b68b73196ab`。若已是下述目标构建则只复核，不重复发布。若出现其他版本或摘要不符，保留现状并报告，不能覆盖。
2. 通过当前已授权的 Git 身份，在独立目录检出 `issac-js/CC-knowledge-base` 的 `feat/qa-reviewed-coverage-v2955`，核对用户提供的完整提交号。不要在原工作区切分支、覆盖当地修改或复用混合版本的脚本。使用 Python 3.11 或更新版本，启用 UTF-8，Node.js 20 或更新版本，Playwright Chromium 及 PGlite。按本机安装位置指定 PLAYWRIGHT_MODULE、CHROMIUM_PATH、PGLITE_MODULE。如需配置依赖，请在隔离目录安装。GitHub Actions 及默认构建的 8 条样例不用于正式发布。
3. 在检出目录运行以下命令。PowerShell 中将 $base 和 $out 设为上一步核对过的备份目录与全新的隔离输出目录的绝对路径。每步检查退出码，失败时先解决环境问题，不改业务断言。

```powershell
$env:PYTHONUTF8 = "1"
python tools/check.py
if ($LASTEXITCODE -ne 0) { throw "软件复验失败" }
foreach ($test in (Get-ChildItem tests -Filter '*browser.cjs')) {
  node $test.FullName
  if ($LASTEXITCODE -ne 0) { throw $test.Name }
}
node tests/sync-sql.cjs
if ($LASTEXITCODE -ne 0) { throw "SQL 契约失败" }
python tools/release_2955.py --baseline "$base" --output "$out" --offline
if ($LASTEXITCODE -ne 0) { throw "正式候选未通过复验" }
```

4. 版本脚本隔离重建两次，检查历史 207 题、四套界面、1,635 段原文、134 个完整流程、168 个标题、802 条固定问法和离线打开。应有 708 条本地答文、94 条澄清或转介、1,813 处引用。新增 717 条内含 626 个答文、91 个提示。全部礼貌变体及附加条件检查通过。分节查询 554 处可摘录，26 处提示核实。确认结尾为 PASS v2.9.55 含离线验收。目标为 2.9.55 / `a36b92531ac8f8a6` / 1,848,979 字节 / HTML SHA-256 `ece69ef4ea8b5fbc2c7954d9394d79b6305215e4eb0acad66143adfbf594d159`。
5. 用授权界面抽查“访客限额”同时引用 FAQ-001 的 answer:1 和 answer:2，明确学生或教职工时只引用对应段落。实时余量不报固定数，宿舍限额追问条件。核对“补卡费用”“班车乘车要求”“停车证有效期”、原文点击高亮、收费加粗上色、AED 8 引用、OA 4 步、手册中文答文与英文出处、内露台不出现外露台推荐、继续查只填不发送。在 iPhone WebKit 上复验窄屏、横竖屏、深浅色、点击与无溢出。现有授权内若可用真实模型可单独抽测，无密钥记未测，不索取密钥，不把模型结果计入本地测试。
6. 通过以上检查后，重新确认原应用仍是已备份基线。只把 $out 里配套的 index.html 和 version.json 同步到原来绑定的 dist，使用已有应用更新操作。禁止从克隆目录、临时目录或候选目录新建应用。若无法确认更新目标，停止发布。返回的应用 ID 必须与原应用一致。
7. 发布后独立读取线上两份文件，核对版本、构建号、字节和 SHA，复跑访客泛问和身份分支、余量反例、出处定位、追问、iOS。若原应用更新后核对或关键功能失败，使用本轮原样备份恢复同一应用并复核。汇报提交、版本、测试统计、未测项、实际发布状态与回滚目录，不输出分享码或正式数据。
