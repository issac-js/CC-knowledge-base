# v2.3.0-rc.1 白话快练 · 待发布交接

代码候选基于已上线压缩/iOS分支67a0ce7，目标分支`feat/plain-quick-practice`。默认入口改为白话快练，原文核对单独选择。18道虚构基础题已改成直接问法；新增来源绑定的白话题编辑工作簿与严格生产门禁。没有访问或改写实际107条内部题库，没有发布应用。

完整可复制指令见 [WORKBUDDY_PROMPT.md](WORKBUDDY_PROMPT.md)，审题标准与格式见 [QUESTION_STYLE.md](../docs/QUESTION_STYLE.md)。**代码准备完成不等于生产全库改写完成**；必须在有完整库的WorkBuddy工作区完成逐题编写与复核，才可准备发布产物。

## 生产流程

备份实际在线HTML、完整库、已有编辑文件和学习JSON，保留本地改动，安全拉取分支。不能用交付ZIP中的8条样例HTML替换线上107条库。

```bash
python tools/check.py
python tools/quick_rewrite.py --input build/data.json --output build/quick.rewrite.json --report build/quick.rewrite-report.json --expected-count 107
# 在本地编辑工作簿，逐题核定答案/条件/选项/解析后标reviewed:true
python tools/quick_bank.py --input build/data.json --output build/quick.generated.json --report build/quick.coverage.json --expected-count 107
python build.py --require-full --expected-count 107 --quick-bank build/quick.generated.json --rewrite-bank build/quick.rewrite.json --require-quick-coverage --require-practical-coverage --compress
```

工作簿中的`rewriteTasks`是待办，不是可用题；旧题不会自动被批准。再次生成保留已编辑题和批注，来源变化/同题号冲突时拒绝覆盖。不要绕过错误或删除工作簿丢失已完成编辑。

旧覆盖参数只验证所有来源题映射，不能替代新`--require-practical-coverage`。新门禁要求每条有经确认的白话题且每段有映射，检查已知机械题干/解析/无意义选项/明显答案泄露；仍不判断业务语义是否正确，必须人工或在授权本地逐题审阅。18道基础题与原文核对题均不能充白话覆盖。

`build/quick.*`均为私有文件，不上传GitHub。原始库不变，编辑包仅在构建内存合并。原应用、域名、账号、学习记录、RLS/v2 RPC、判分阈值保持；本次不改SQL。保留iOS安全区/分享/PDF和gzip压缩。压缩新增原始JSON 8MB上限、确定性gzip与转义错误提示保护。

## 验收与交付边界

本地检查用8条仓库样例和独立合成数据，结果见 [ACCEPTANCE.md](../docs/ACCEPTANCE.md)。3条虚构白话题库覆盖4段，验证了单选/多选/判断、白话与原文模式隔离、严格构建、390/320深浅色和错误提示。它不证明真实107条已改写，也不证明真实iPhone或账号同步通过。

已导入旧库只在原文一致时继承新版题；原文不同不覆盖用户库。新题文字/元数据会改变快练版本指纹，对应题重新计为未练，旧临时快练会话可能重置；主学习记录和FSRS不变。轮换只存本机，不上传云端。

最终由WorkBuddy留存实际完整库候选、摘要、回滚文件、审题缺口和验收记录，停在待发布，不自动发布。
