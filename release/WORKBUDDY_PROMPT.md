# WorkBuddy 发布提示词 · v2.9.1 检索改进

请在原 E118 知识库应用完成 v2.9.1 的验收与发布。仓库为 `issac-js/CC-knowledge-base`，目标分支为 `fix/knowledge-retrieval`，源码基线为线上 v2.9.0 对应的 `feat/knowledge-qa@2a8ae36`。

1. 核对线上版本及本机工作区，备份当前代码、私有题库和侧车、学习备份及线上配套的 `index.html` 与 `version.json`。安全合入目标分支并保留本地改动。若实际生产基线已有更新，先确认差异与兼容性，保留更新的内容。
2. 使用本机现有 166 条完整业务库。沿用上一版真实生产构建的侧车组合和知识口径。保持现有模型通道和访问权限。避免把私有题库、侧车、测试问句、构建后的生产 HTML 或学习备份推到 GitHub。

```bash
python tools/check.py
python build.py --require-full --expected-count 166 --quick-bank build/quick.generated.json --rewrite-bank build/quick.rewrite.json --require-quick-coverage --require-practical-coverage --require-arena-ready --compress
```

如果上一版直接使用含全部已审题的完整题库，按实际构建方式提供侧车文件，保留所有 `--require-*` 和压缩参数。生产条数应以实际内容清单和上一版产物为准。仓库的 8 条样例包仅用于测试。

3. 用合成数据跑 `node tests/qa-browser.cjs` 及原学习、快练、白话题、生成题、练习场和更新浏览器回归。评测工具可跑两份本地 HTML，外部请求会被拦截。题集留在本机，使用未参与调参的问题，覆盖常用口语问法、易混条目、条件/权限/例外、资料不足和跨条目引用。

```bash
node tools/eval_retrieval.cjs 本地验收题集.json 上版备份.html dist/index.html
```

题集每行对象含 `question` 和 `expectedItems`。库内无答案时 `expectedItems` 为 `[]`。需要逐段核对的题可设 `requiredRefs`，格式如 `SYN-001/answer:0`。记录正反向首条和前三命中、问答证据命中、必要段落齐全率及无答案误判。对比同一份题库，前三召回应持平或提升，无答案误判应持平或减少。数字、权限和例外的失败逐条复核后再发布。

4. 在隔离浏览器验收同条数换库后检索新资料、跨条目 `answer:0` 只标亮对应条目、证据不足时不生成业务结论、模型回复缺少有效引用时退回本地参考。使用已获准的模型通道与合成问句，复核模型遵循 `条目ID/段落ID` 引用格式。真实业务模型验收只用获准资料，分别记录模型实测与模拟结果。模型通道不可用时，验证本地参考路径并据实记录，保留当前开放范围。手机回归检查窄屏与横屏下的检索、打开出处和返回。
5. 核对 166 条、1610 段、5437 道来源绑定题或实际已核实的更新基线。检查原始题库摘要及业务内容保持，确认生成的 `index.html` 与 `version.json` 来自同一构建，两者构建号一致，版本文件的字节数和 SHA-256 与实际 HTML 相符。核心验收通过后，将两个文件配套发布到现有应用 `wbapp_c671AdRa9izmrmbo7R72eu`。模型权限、数据库和账号沿用现行配置。
6. 线上用原访问链接和带原访问参数的 `version.json` 复核版本、构建号、题库数量。用获准账号抽查检索、出处定位和模型回答或本地参考。核心回归时停在候选，已发布则用上版配套文件回滚。最终汇报 Git 提交、版本、实际题库数量、改动前后评测、模型实测范围、配套产物摘要及回滚位置。
