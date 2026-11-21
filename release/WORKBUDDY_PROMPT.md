# WorkBuddy 发布提示词 · v2.9.11 新条目检索与构建隔离

请在原 E118 知识库应用验收并发布 v2.9.11。仓库为 `issac-js/CC-knowledge-base`，目标分支为 `fix/targeted-search-and-build-checks`。线上基线 v2.9.10，源码 `3bf6033024e8da8cfd43233754268c90da65a24f`，构建号 `a12b69c87ed58b47`。先核对目标提交，再读取该提交中的本文件。

1. 备份线上 `index.html`、`version.json`、源码、正式题库和已审侧车。使用同一份已有 168 条库和现行侧车组合构建。保留 FAQ-136、OPS-32、关联、题目及已确认的业务原文。私有题库、联系人、生产 HTML、侧车和学习备份留在授权环境。

   ```bash
   python build.py --require-full --expected-count 168 --quick-bank build/quick.generated.json --rewrite-bank build/quick.rewrite.json --require-quick-coverage --require-practical-coverage --require-arena-ready --compress
   ```

2. 记录当前生产候选 `dist/index.html`、`dist/version.json` 和根目录单文件的摘要。运行 `python tools/check.py` 和七套浏览器回归。检查三个生产文件摘要完全一致，浏览器样例来自 `build/.browser-fixture/index.html`，样例包含 8 条。保留现行 SQL 合约和移动端验证。

3. 用同一份 168 条题库比较线上 v2.9.10 与候选。核对两类专项在普通检索和本地问答的首条依据，点击定位实际段落。
   - 「未满18岁访客需要监护人吗」「未满18周岁的小孩来校参观，要大人陪同吗」应命中 FAQ-136 的监护条款。
   - 「监控坏了找谁」「摄像头黑屏了，要联系哪个部门报修」应优先命中 OPS-32 中对应设备的报修联系段落。
   - 回归普通访客预约限额、监控录像调阅、活动申报。缺准确依据的模拟题库中，不给监护或报修结论，不启动模型改写或生成。
   - 用既有独立题集核对前三命中、必要段落和误判。前三、必要段落齐全数不得下降，三个误判指标不得增加。已授权模型可用时单独记录真实结果。

4. 检查正式产物为 168 条、1634 段、5526 道来源绑定题。FAQ-136 的 42 道、OPS-32 的 47 道题能在相应模式进入。核对 `index.html` 和 `version.json` 的版本、构建号、字节数和 SHA-256。从同一次构建配套发布到现有应用 `wbapp_c671AdRa9izmrmbo7R72eu`，所有必需项通过才发布。任一必需项失败就停在待发布。发布后用原访问链接核对版本、摘要和两个专题。核心回归时恢复 v2.9.10 配套文件。汇报提交、实测范围、产物和回滚位置。
