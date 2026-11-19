请在原WorkBuddy应用完成v2.6.2更新机制修复的构建、验收和发布。我授权你在全部必需检查通过后发布；失败停在待发布，不绕过保护。

仓库：issac-js/CC-knowledge-base
目标分支：fix/safe-app-update
基线：chore/sync-source-v2.6.1，73d2fad3e81c12f938c7ca0875dd6fcc5bcec0b6
目标版本：2.6.2
原应用：wbapp_c671AdRa9izmrmbo7R72eu

本次只改更新检测和草稿保护。保留原应用、原域名、账号、133条完整知识库、全部本地私有编辑成果和学习记录。不改题目口径、判分算法、FSRS或SQL，不新建应用，不合并main。

1. 保存当前实际在线HTML及版本文件作为回滚，记录SHA-256；导出完整学习JSON，备份build/data.json和现有build/quick.*。先检查本地改动，再安全拉取/合并目标分支，禁止reset/clean丢失本地内容。以当前真实工作区为准；若版本或条目数已超出2.6.1/133，先保留并核对差异，不能降级覆盖。

2. 阅读docs/SAFE_UPDATE.md和release/WORKBUDDY_HANDOFF.md。完整题库、生成题、学习备份和生产HTML不得推送GitHub。本次不重新编写或批量批准题目，使用本机既有已核定的133条内容和侧车。

3. 在隔离样例/合成数据中运行检查：
   python tools/check.py
   node tests/browser.cjs
   node tests/quick-browser.cjs
   node tests/generated-browser.cjs
   node tests/plain-browser.cjs
   node tests/arena-browser.cjs
   node tests/update-browser.cjs
   浏览器工具可用PLAYWRIGHT_MODULE/CHROMIUM_PATH指定。不用个人生产记录制造测试数据，也不调用生产云表做故障测试。

4. 使用本地完整库和现有有效侧车构建候选：
   python build.py --require-full --expected-count 133 --quick-bank build/quick.generated.json --rewrite-bank build/quick.rewrite.json --require-quick-coverage --require-practical-coverage --require-arena-ready --compress
   不更改原始内容、不去掉任何require门禁。之前生产若未加载可选原文生成包，可仅省略--quick-bank及其路径，其他参数保留。缺库、缺侧车或验证失败就停止并说明，不能拿样例包覆盖线上。

5. 核对同一次构建的dist/index.html及dist/version.json：
   - APP_VERSION=2.6.2，真实题库仍133条/8主题，原始题库SHA未改变，白话及原文题量沿用现有真实内容，实际统计后报告。
   - 版本文件version=2.6.2；buildId与HTML的BUILD_ID一致；sha256、bytes分别与实际HTML摘要和字节数一致。
   - 同大小新构建可提示更新；同一构建不提示。版本请求保留原访问参数，不依赖Content-Length，也不使用旧HEAD回退。
   - HTML回落页、403/错误JSON、离线或版本文件不可读时，当前页不被强制刷新。
   - 仅在隔离浏览器/测试资料中模拟主刷题、快练、情境、练习场存储失败：点击更新停止导航，当前输入保留且可导出。不要破坏个人生产记录或真实存储来制造故障。
   - 正常存储时，未到500ms的主刷题输入能保存；等待版本确认期间继续输入，最后文字也能恢复。未提交订正、情境重答、快练选择与练习场草稿都得到保护；不自动提交或改成绩。
   - 若题目变化导致旧轮失效，数据页仍能导出更新前的旧题和选择；不把旧答案套给新题。副本仅当前标签页暂存，不能代替完整备份。
   - 390/320宽、横屏、深浅色无溢出，更新条不压住底部导航，输入仍16px；原iOS分享/PDF/安全区路径保持。真机项目不能代测时如实标未验证。

6. 保存候选HTML摘要、Git提交、实际产物/版本信息和回滚路径。用户初次从旧版升级时，先完成当前作答或复制未提交文字并导出完整备份，再用保留sharecode、带新v构建号参数的原链接重开并核对版本，不清空网站数据；旧标签不会在加载新版前自动获得新的保护。

7. 全部必需检查通过后，将同一构建的index.html和version.json一起发布到原应用。不能只发布HTML或发布来自不同构建的版本文件。GitHub交付ZIP只有8条样例，不直接发布其index.html。

8. 发布后用原真实链接及带原访问参数的/version.json复核版本和构建号/摘要。确认正常加载、133条、核心入口及更新检测；不登录个人账号做故障注入。版本文件与HTML不一致或核心回归时立即恢复上次配套HTML/版本文件，并保留新版备份；本次没有SQL可回滚。

最终回复：发布链接、版本、Git SHA、实际HTML SHA-256、manifest buildId、真实条目/题量、通过/失败/未验证项和回滚位置。不要公开内部题文、联系方式、草稿或学习记录。
