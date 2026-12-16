# WorkBuddy 交接 · v2.9.56

请按[当前交接](CURRENT_HANDOFF.md)和[发布流程](WORKBUDDY_PROMPT.md)执行。下文为历史记录，不用于当前发布。

# WorkBuddy 交接 · v2.9.34

当时的候选分支为 `fix/qa-citation-source-text`。线上及回滚基线为已修正出处正文的 v2.9.33（`016b4aba93f79820`）。候选保留范围摘录，并验证点击后看到的完整正文与来源一致。授权环境使用该线上基线对应的正确题库。[发布提示词](WORKBUDDY_PROMPT.md) · [检索验收](../docs/RETRIEVAL_ACCEPTANCE.md)

以下为历史记录。

# WorkBuddy 交接（AI 问答候选 · 2026-11-20）

## 当前状态

| 项 | 值 |
|---|---|
| 线上版本 | **2.6.2**（未变，AI 问答未开放） |
| 候选分支 | `feat/knowledge-qa`，基线 `fix/safe-app-update` @ `c3e00ea` |
| 生产条数 | 133 条 / 1222 段 |
| AI 问答 | **候选已实现，未开放** |

## 阻断（必须先解决，再谈发布）

1. **模型能力未开通**：`/.cloud/llm/models` 与 `/chat/completions` 均返回 `403 capability_disabled`（「该应用未开通 AI 能力，请先在设置里开启」）。
2. **无自定义服务端函数**：云 SDK 只有 `auth/database/storage/llm`，没有 `functions`。无法在服务端完成「名单校验 + 转发模型」；已登录但未授权者仍可绕过前端直连 `/llm`。
3. 名单表 + RLS 只能限制「读自己那一行」，限制不了模型调用本身。

处置：按提示词要求停在待发布。线上入口默认关闭，`?qa=preview` 仅供本地预览，模型不可用时只显示「本地检索参考」，不伪装成 AI 回答。

设计与开通清单见 [docs/KNOWLEDGE_QA.md](../docs/KNOWLEDGE_QA.md)。

## 候选实现范围

- 检索页新增「AI 问答」标签；「按问题找 / 按答案找」原样保留。
- 本地证据检索（条目 ID / 中文短语 / 22 组业务同义词 / 数字加权），证据取 `answer`/`steps`/`special` 正式正文，排除 note、练习题、学习记录、草稿。
- 三态：有依据 / 需要补充条件 / 知识库没有明确答案；引用校验只保留本次证据集内的段落 ID。
- 引用可点开条目并定位、高亮对应段落。
- 取消、20s 超时、4s 限流、迟到响应按序号丢弃；失败保留输入并可「用同一问题普通检索」。
- 模型通道按流式写好，403 时自动降级为本地参考。

## 验收

`node tests/qa-browser.cjs` 11 项通过；`tools/check.py`、`browser`(18)、`quick`、`plain`(12)、`arena`(20)、`update`(14) 全部通过。合成数据，不访问生产记录。

---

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
