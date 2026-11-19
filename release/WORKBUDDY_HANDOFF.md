# WorkBuddy 交接（当前生产 v2.6.1）

## 当前状态 · 2026-11-19

| 项 | 值 |
|---|---|
| 应用版本 | **2.6.1** |
| 生产条目 / 段落 | **133 / 1222** |
| 业务白话题 | **1255**（另 18 道虚构基础题，白话池 1273） |
| 来源绑定原文题 | 4287（全池 4305） |
| 源码同步分支 | `chore/sync-source-v2.6.1` |
| 功能基线分支 | `feat/practice-arena` |

本版相对 v2.4.0-rc.1 的变化：

- 生产库 107 → 133 条，新增 2026 年业务日志、组织分工、法律知识与司法科普 12 份材料的条目化。
- `build.py --compress`：题库 gzip+base64 内嵌，整页约 1.2 MB；缺 `DecompressionStream` 时给出明确提示，不白屏。
- `src/app.update.js`：部署后按 `Content-Length` 比对提示「有新版本」，支持一键重载。
- 生产命令的条数参数改为 `--expected-count 133`，其余门禁与保护不变。

以下为 v2.4.0-rc.1 的原始交接内容，保留备查。

---

# v2.4.0-rc.1 · 白话练习场与每周抽测交接

目标仓库`issac-js/CC-knowledge-base`，分支`feat/practice-arena`。本版包含v2.3白话题优化，基于已上线压缩/iOS代码67a0ce7；本次在Codex完成代码和样例交付，未访问生产库、未发布应用。

完整平台指令见 [WORKBUDDY_PROMPT.md](WORKBUDDY_PROMPT.md)。该提示词供用户发给WorkBuddy时授权“全部必需检查通过后发布到原应用”；如果只导入草稿，不执行发布段落。本次Codex不代替用户在平台发送或点击发布。

## 已交付

- 五导航中的业务练习场、六种模式入口，复用既有白话快练/专项、情境/订正路径；新增独立回忆和隔天错题复测。
- 每周抽测：最多10个学过且最近有记录作答已满一天的业务条目，跨主题、久未练优先、不重复条目；支持客观/混合/回忆，题量不足如实缩短。
- 全轮首次答案提交后才展示周测参考。防连续误提交、暂停刷新恢复、原话与订正并存、回忆自评与选择题分别统计、辅助作答另记。
- 新本机练习场记录、最近12份报告、每7天站内提醒、隔天复测。成功保存完整报告才记周测完成；新记录不写主成绩/FSRS或云端。
- 完整JSON备份、单独练习场备份、恢复、清空、事务回滚；损坏/容量/并发/来源变化保护。保存失败时保留输入并可导出；已归档旧报告可清理而不丢周测时间。
- 新生产参数`--require-arena-ready`，防止所有题只有判断或依赖选项，导致独立回忆模式为空。检查不代替业务语义审阅。

## 实际完整库流程

先备份实际在线HTML、完整题库/学习JSON和本地编辑成果，再安全拉取分支。不用reset/clean丢失私有文件。**ZIP的index.html只有8条样例，不能覆盖生产库。**

```bash
python tools/check.py
python tools/quick_rewrite.py --input build/data.json --output build/quick.rewrite.json --report build/quick.rewrite-report.json --expected-count 133
# 在本地完成全部段落白话题与每条独立回忆题的编写和逐题审核
python tools/quick_bank.py --input build/data.json --output build/quick.generated.json --report build/quick.coverage.json --expected-count 133
python build.py --require-full --expected-count 133 --quick-bank build/quick.generated.json --rewrite-bank build/quick.rewrite.json --require-quick-coverage --require-practical-coverage --require-arena-ready --compress
```

完整命令保留新旧覆盖、回忆题和完整库保护。工作簿重跑保留既有编辑，来源/同ID冲突时停止覆盖；不能批量给模板题勾reviewed。若可选原文题重复造成8MB还原上限，可省略`--quick-bank`，但所有其他保护必须保留且白话题覆盖全段。不能截断真实原文或删掉重要题目凑体积。

出题格式见 [QUESTION_STYLE.md](../docs/QUESTION_STYLE.md)，模式/抽样/记录边界见 [PRACTICE_ARENA.md](../docs/PRACTICE_ARENA.md)。新手题应独立可懂，一题一个重点；原文、业务授权、数字、步骤和例外不能改写成新规则。

## 验收与发布

本机结果见 [ACCEPTANCE.md](../docs/ACCEPTANCE.md)。测试使用8条样例及独立合成数据，不证明实际133条已白话化，也不证明真实iPhone或真实账号同步通过。平台需用实际完整库验证内容、门禁、核心流程及预览；用隔离记录验周测，不用个人真实成绩制造数据。

保留原应用`wbapp_c671AdRa9izmrmbo7R72eu`、域名、账号、原题库和学习数据，数据库/RLS/v2 RPC、SDK和判分阈值均不改。iOS与压缩路径保留。练习场只在当前浏览器保存，不跨设备；首次原话与内部题文须随本地完整库保护。

周测暂无可抽题可能是正确结果：新设备未同步新练习场记录、没有已审核业务题，或最近作答尚未满24小时。不能导入合成学习历史给真实用户“点亮”入口。

用户将发布提示词交给WorkBuddy后，平台通过全部必需检查才可发布；失败停在待发布。发布前保存实际完整库候选SHA-256、采用Git SHA和回滚HTML；发布后核对实际版本、题库和核心入口，必要时恢复旧HTML。本次不新增SQL迁移。
