# WorkBuddy 发布提示词 · v2.9.6 活动人数预测

请在原 E118 知识库应用验收并发布 v2.9.6。仓库为 `issac-js/CC-knowledge-base`，目标分支为 `fix/qa-attendance-forecast`。发布基线为线上 v2.9.5，源码 `fe851ed13eba9d76cca0bea37c08b0589bd97f07`，构建号 `f5d00757df531bcf`。先核对目标提交，再读取该提交中的本文件。

1. 核对线上基线并备份原 `index.html` 与 `version.json`、源码、正式题库和学习记录。安全合入目标提交。使用同一份 166 条正式题库和已审核侧车，沿用上一版实际输入组合。正式数据、旧备份和验收题集留在授权环境。

   ```bash
   python build.py --require-full --expected-count 166 --quick-bank build/quick.generated.json --rewrite-bank build/quick.rewrite.json --require-quick-coverage --require-practical-coverage --require-arena-ready --compress
   ```

2. 在 8 条样例的隔离目录运行 `python tools/check.py` 与七套浏览器回归。用同一正式题库，将线上 v2.9.5 HTML 和候选交给 `tools/eval_retrieval.cjs` 对照原有题集与新增问题。前三命中和必要段落齐全数均不得下降，三个误判指标均不得增加。

3. 在正式题库隔离副本中，开启一条模拟已授权的模型通道，分别记录改写和生成请求次数。按以下用例验收。缺对应预测时，要显示资料不足，无业务结论，两个请求计数均为零。

   - 「明年校庆会邀请多少校友」。
   - 「明年毕业典礼会邀请多少位来宾？」。
   - 「下周有多少名新生会到校？」及至少一个同类新口语问法。
   - 回归「下个月访客会有多少人」和同时问限量及实际人数的混合问法。
   - 回归「下个月访客预约每天最多多少单」的规则命中、单位与原文引用定位。用合成资料复核同时段、同单位的明确预测可以作答，容量或其他时段的数字不足以作答。
   - 若开启模拟模型后出现改写或生成请求，即使界面最终显示「没有明确答案」，该预测专项也算失败。授权真实模型可用时单列结果。

4. 核对 166 条、1610 段、5437 道来源绑定题。确认两份产物来自同次构建，构建号、实际字节数和 SHA-256 一致。必需项全部通过后将 `index.html` 和 `version.json` 配套发布到原应用 `wbapp_c671AdRa9izmrmbo7R72eu`。任一必需项失败就停在待发布。发布后核对线上版本、摘要与专项结果。发现核心回归则恢复 v2.9.5 配套文件。汇报 Git 提交、测试范围、模型请求计数和回滚位置。
