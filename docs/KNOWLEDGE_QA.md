# AI 问答（候选实现）

状态：**候选，未开放线上入口**
分支：`feat/knowledge-qa`
基线：`fix/safe-app-update` @ `c3e00ea`（线上 v2.6.2，133 条）

## 1. 能力核查结论（2026-11-20）

| 能力 | 结果 | 证据 |
|---|---|---|
| 模型目录（管理侧） | 可用 | 返回 30+ 模型，含 `hy4flash-free`、`glm-5.3`、`deepseek-v4.1-flash` 等 enabled 项 |
| 运行时模型调用 | **不可用** | `GET /.cloud/llm/models`、`POST /.cloud/llm/chat/completions` 均 `403 {"message":"该应用未开通 AI 能力，请先在设置里开启。"}` |
| 自定义服务端函数 | **不提供** | 云 SDK 仅暴露 `auth` / `database` / `storage` / `llm`，无 `functions` |
| 云数据库 | 可用 | 仅 `e118_progress` 表（RLS 开） |
| 登录态 | 可用 | `auth` 支持 workbuddy / wechat OAuth |

**阻断点**：

1. 应用未开通 AI 能力 → 模型调用一律 403。
2. 平台无自定义服务端函数 → 无法在服务端做完「名单校验 + 转发模型」，未授权用户仍可绕过前端直连 `/llm`（只校验登录态）。
3. 即使新建名单表并开启 RLS，也只能限制「谁能读到自己的授权行」，**限制不了模型调用本身**。

按发布提示词要求：以上任一未通过，均不开放线上 AI 问答。

## 2. 已实现（候选）

| 能力 | 位置 | 说明 |
|---|---|---|
| 检索页「AI 问答」标签 | `src/app.views2.js` | 与「按问题找 / 按答案找」并列，原检索路径完全保留 |
| 本地证据检索 | `src/app.qa.js` `qaEvidence()` | 条目 ID 精确、中文短语、业务同义词扩展（22 组）、关键数字加权；同条目最多 2 段，总数 ≤ 3 |
| 三态结果 | `qaDecide()` | 有依据 / 需要补充条件 / 知识库没有明确答案 |
| 引用校验 | `qaValidCitations()` | 只保留本次证据集内的 `pointId`，模型编造的引用被丢弃 |
| 引用定位 | `qaOpenRef()` + `data-pt` | 打开条目详情并把对应段落滚到视口中央、高亮 2.4s |
| 降级 | `qaAsk()` | 模型不可用/超时/失败 → 改为「本地检索参考」，**不伪装成模型回答** |
| 取消 / 超时 / 限流 | `qaCancel()`、`timeoutMs=20s`、`rateLimitMs=4s` | 取消后迟到的响应按 `seq` 丢弃 |
| 失败可继续 | `data-act="qaToSearch"` | 用同一问题转入普通检索并直接出结果 |
| 开关 | `qaEnabled()` | 线上默认关闭；`?qa=preview` 或 `localStorage['e118.qa.preview']=1` 打开（仍受模型与名单限制） |

**未实现（依赖上面两个能力）**：模型生成回答、服务端名单校验、问答用量统计上报。

## 3. 证据来源与排除项

只取 `answer` / `steps` / `special` 三段正式正文，逐段记录 `itemId` + `pointId`。

排除：`note`（资料附注）、`quickQuiz`（练习题）、`PH` 学习记录、`LS.arena` 练习场记录、草稿、`build/quick.*` 生成题。

段落定位依赖 `src/app.views.js` 渲染时输出的 `data-pt="answer:0"` 等属性，与复习页共用同一套 DOM。

## 4. 开通清单（需要平台/管理员操作）

| # | 事项 | 负责 | 完成后验证 |
|---|---|---|---|
| 1 | 在 WorkBuddy 应用设置中开启 AI 能力 | 应用所有者 | `GET /.cloud/llm/models` 返回 200 |
| 2 | 确认可提交给模型的资料范围（校区内部知识是否允许出境/出域） | 校方/合规 | 书面确认 |
| 3 | 提供可校验名单的服务端入口（云函数或网关前置校验） | 平台 | 未授权 token 调用返回 403 |
| 4 | 建立名单表 `e118_qa_allowlist(user_id, enabled, note)` 并开通最小 RLS | 平台/DBA | 未入名单用户读不到自己的行 |
| 5 | 指定内部测试账号 | 用户 | 能登录并看到 AI 问答入口 |

改造点：`QA_CFG.allowlistRequired`、`qaModelReady()`、`qaAskModel()` 三处，其余 UI 与状态机可直接复用。

## 5. 合成数据验收

```bash
node tests/qa-browser.cjs   # 11 项
```

覆盖：标签存在、面板渲染、模型关闭时给本地证据、引用可定位、同问题转普通检索、无关问题报「没有明确答案」、关闭态不冒充模型、限流、数字类问题命中数字段、390/320 无溢出、无未捕获异常。

回归：`tools/check.py`、`tests/browser.cjs`(18)、`quick-browser`、`plain-browser`(12)、`arena-browser`(20)、`update-browser`(14) 全部通过。

## 6. 未验证

- 真实模型回答质量（403 未开通）。
- 名单校验（无服务端函数）。
- 真实账号的授权/未授权会话差异。
- 真机 iOS 键盘与分享面板。

## 7. 名单校验（A 方案，已接线待启用）

已实现：

- `qaCheckAllowlist()` 调用 `cloudClient.database.from('e118_qa_allowlist').select('enabled').eq('user_id', <当前用户>).maybeSingle()`，靠 RLS 保证只能读到自己那行。
- `qaAsk()` 在发请求前先校验：未登录或未入名单直接拒绝，**不产生任何模型调用**，界面提示「AI 问答仅向授权账号开放」。
- 面板显示授权状态（未登录 / 尚未校验 / 已授权 / 未授权原因）。
- 退出登录后 `qaSyncAuth()` 自动重置，避免残留授权态。
- 名单表缺失或查询失败时按「未授权」处理，不静默放行。

建表脚本：`release/qa-allowlist.sql`（建表 + 开 RLS + 只读自己的策略；不含个人信息字段）。

**仍需平台配合**：

1. 云服务控制台当前「权限」页只读（「新增、编辑与删除能力暂未开放」），SQL 需要由平台或有权限的一方执行。
2. 应用级 AI 能力开关在「设置 → 数据管理 → 应用」列表里未出现，需要平台开通。
3. 若要满足「服务端独立拒绝未授权请求」，还需要云函数：控制台有「函数」页签，但 SDK 无 `functions` 模块，当前无法从应用内调用。

## 8. 候选产物状态（未发布）

| 项 | 值 |
|---|---|
| 构建 | `python build.py --require-full --expected-count 133 … --compress` |
| 结果 | 133 条 / 1222 段 / 4287 题，无门禁失败 |
| SHA-256 | `26984444461c88636a9c781d729464616242d36b0670803af528380a954da8b0` |
| buildId | `3338ca21e25c18f8` |
| bytes | 1,271,148 |
| 线上 | **未发布**，仍为 2.6.2（`5f9ecce9…`） |

候选内 AI 入口默认关闭（`qaEnabled()` 返回 false），误发布也不会对外提供问答。
