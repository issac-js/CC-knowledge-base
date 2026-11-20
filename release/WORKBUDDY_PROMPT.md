# WorkBuddy 发布提示词 · v2.9.3 问答补充依据

请在原 E118 知识库应用完成 v2.9.3 的验收与发布。仓库为 `issac-js/CC-knowledge-base`，目标分支为 `fix/qa-qualified-evidence`。发布基线为线上 v2.9.2，源码 `0c4e952ba52c4551cb6b0aa1db30d712a29c4d0f`，构建号 `6e06627e2ffe3135`。先确认目标提交并读取该提交中的本文件。

1. 核对线上版本及本机工作区，备份当前代码、私有题库和侧车、学习备份及线上配套的 `index.html` 与 `version.json`。安全合入目标分支并保留本地改动。若实际生产基线已有更新，先确认差异与兼容性，保留更新的内容。
2. 使用本机现有 166 条完整业务库。沿用上一版真实生产构建的侧车组合和知识口径。保持现有模型通道和访问权限。避免把私有题库、侧车、测试问句、构建后的生产 HTML 或学习备份推到 GitHub。

```bash
python build.py --require-full --expected-count 166 --quick-bank build/quick.generated.json --rewrite-bank build/quick.rewrite.json --require-quick-coverage --require-practical-coverage --require-arena-ready --compress
```

如果上一版直接使用含全部已审题的完整题库，按实际构建方式提供侧车文件，保留所有 `--require-*` 和压缩参数。生产条数应以实际内容清单和上一版产物为准。仓库的 8 条样例包仅用于测试。

3. 在仅包含 8 条样例的隔离目录跑 `python tools/check.py` 及七套浏览器回归（基础、快练、生成题、白话、练习场、问答、更新）。生产构建另在授权工作区执行。用同一题库对比已验证的线上 v2.9.2 HTML 与候选。复用现有独立题集，再补新问法，逐题人工核对需要哪些段落。

```bash
node tools/eval_retrieval.cjs 本地验收题集.json 上版备份.html dist/index.html
```

题集为 JSON 数组。每个对象含 `question` 和 `expectedItems`。资料无答案时填 `expectedItems: []`。可填 `expectedState` 指定 `grounded`、`need` 或 `none`。使用 `requiredRefs` 指定必须找到的段落，格式如 `SYN-001/answer:0`。分别记录首条与前三命中、必要段落齐全（`allRequiredRefsFound`）、库外误判（`falseGrounded`）、首条依据偏离（`wrongTopGrounded`）及证据缺段仍判有依据（`groundedMissingRequiredRefs`）。发布要求为前三命中和必要段落齐全数不降，三个误判指标不增，且以下专项全部通过。单独复核有争议的标签、漏段以及真实模型答案。

4. 在正式题库的隔离副本上验收多段依据。点击出处，核对条目和高亮段落。以下条目和段落编号以已确认的生产库为准。

   - 「举办大型活动如何申请，有未成年人参与需要额外材料吗？」同时找到申请和补充材料段落（`FAQ-023/answer:0` 与 `FAQ-023/special:1`）。
   - 「宿舍未带校园卡次数多了怎么收费？丢了已经挂失也算吗？」命中宿舍未带卡，找齐收费与挂失例外（`FAQ-008/answer:1` 与 `FAQ-008/special:0`）。
   - 「办上海居住证最少要先登记多久？证过期还能续吗？」找齐前置登记、续证与过期处理（`FAQ-019/answer:0`、`FAQ-019/answer:2`、`FAQ-019/special:1`）。
   - 回归 v2.9.2 活动专项。模糊问法继续本地追问，模型改写和生成请求为零。明确的主办方申报和来宾预约继续各自定位。检查弱匹配加了补充段落后仍不能升级为有依据。

   模拟模型验收要核实补充段落进入上下文、完整引用能定位、无效引用退回本地参考。复测同条数换库和手机窄屏、横屏。已获准的模型通道可用时，额外核对模型是否实际说出改变结论的限制和例外，并正确引用。分别记录本地检索、模拟模型和真实模型结果。
5. 核对 166 条、1610 段、5437 道来源绑定题或实际已核实的更新基线。检查原始题库摘要及业务内容保持，确认生成的 `index.html` 与 `version.json` 来自同一构建，两者构建号一致，版本文件的字节数和 SHA-256 与实际 HTML 相符。核心验收通过后，将两个文件配套发布到现有应用 `wbapp_c671AdRa9izmrmbo7R72eu`。模型权限、数据库和账号沿用现行配置。
6. 线上用原访问链接和带原访问参数的 `version.json` 核对版本、构建号、摘要和题库数量。抽查多段依据、出处定位和本地追问。必需检查失败时停在待发布，发布后如发现核心回归则恢复 v2.9.2 配套文件。汇报 Git 提交、构建号、题库条数、专项及整体评测、模型实测范围、配套产物摘要和回滚位置。
