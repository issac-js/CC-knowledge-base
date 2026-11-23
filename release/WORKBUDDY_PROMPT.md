# WorkBuddy 发布提示词 · v2.9.18

请拉取 `issac-js/CC-knowledge-base` 的 `fix/qa-fee-clause-grounding`，核对用户指定的候选提交，使用该提交内的源码。回滚基线为原应用 `wbapp_c671AdRa9izmrmbo7R72eu` 的线上 v2.9.17，构建号 `bb21720208232894`，SHA-256 `148bf0e3b8377521db56adb6b2c0083b27f0299f67e4904a7f873a148ec84161`。仓库提交 `3555ec315ee7613a2fb802c45fa490ce60b2e584` 能逐字节重建这份线上 HTML。若线上已经有新版本，先核对差异和回滚基线。

1. 备份线上 `index.html` 与 `version.json`，以及授权环境中的完整题库和已审侧车。检查 Git 工作区，核对待发布源码无未提交改动。用现有正式库构建。

   ```bash
   python build.py --require-full --expected-count 168 --quick-bank build/quick.generated.json --rewrite-bank build/quick.rewrite.json --require-quick-coverage --require-practical-coverage --require-arena-ready --compress
   ```

   核对 **168 条、1635 段、5531 道来源绑定题**，解压内嵌题库与 v2.9.17 线上一致，`FAQ-012` 仍无失效的 `FAQ-013` 关联。私有题库、侧车、正式 HTML 和学习数据留在授权环境。

2. 运行 `python tools/check.py`、七套浏览器测试和隔离 `node tests/sync-sql.cjs`。确认 8 条样例生成于 `build/.browser-fixture/`，正式 `dist/index.html`、`dist/version.json`、根目录 HTML 的摘要在检查前后相同。用 `file://` 打开正式产物，测试写答、改判、快练、备份和出处定位。记录窄屏、横屏和深浅色测试所用的引擎与设备。

3. 用线上基线和候选跑两代门禁，以及同一组 111/20/160/807 业务题集。区分首条命中、必要段落、缺依据误判及直接引用准确性。旧候选的已知误判可保留为负面对照，strict 命令验证最后一个 HTML。

   ```bash
   node tools/eval_retrieval.cjs --strict release/retrieval-gate-v2.9.17.json dist/index.html
   node tools/eval_retrieval.cjs --strict release/retrieval-gate-v2.9.18.json rollback/live-v2917/index.html dist/index.html
   ```

   - 正常的登记和收费复合问法须直接引用 `FAQ-008/answer:0` 与 `answer:1`。查单独收费时引用 `answer:1`。逐题点击核对高亮。
   - 对报销、分期、退款、抵扣、发票、代付等无依据的后半问显示资料不足。核对单句、逗号分开的复合问法和连词变体，在授权模拟通道验证这些问题没有模型改写或生成。
   - 刷卡失败问应先查权限还是补卡时验证 `FAQ-006` 的排查与适用条件，班车失物查 `FAQ-114` 并区分线路，居住证已失效查过期条款，宿舍夜间放歌查噪音处置。复查原有监控、门诊、活动和访客题。
   - 构造正确条目引用配未被引用段落支持的显式人民币金额，确认回退到本地参考。金额及出处都正确时，应正常显示模拟模型回答。使用原批准的 HTTPS 模型通道抽查真实模型，打开出处核对金额、时限、适用身份和例外。分开记录真实模型、真实账号及物理 iPhone 的覆盖范围。

4. 在确认源码仍为指定提交且工作区源码干净后，重复构建确认 HTML 可复现。核对两份正式产物的构建号、字节数和 SHA-256。必需项通过后，将同次构建的 `index.html` 与 `version.json` 配套发布到原应用。发布后核对带 sharecode 的线上版本文件与 HTML，并在授权会话里复验。任一必需项失败则停在待发布，特别是需要临时改源码时，应先提交修订并重新验收。线上若有核心回归，恢复 v2.9.17 的两份配套文件。回报提交、版本、构建号、验证范围和回滚位置。
