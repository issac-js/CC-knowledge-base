# AGENTS.md

给 AI 编码代理（Codex / Claude Code 等）的项目说明。人类请看 `README.md`。

## 这是什么

单页、零框架、可离线运行的业务知识库应用：刷题、题库浏览、正向/反向检索、多格式导入导出、云同步。
产物是**一个 HTML 文件**（样式、脚本、题库、云 SDK 全部内联），构建脚本用 Python 拼接。

## 构建与验证

```bash
python build.py            # → E118指挥中心业务知识库.html（并同步 dist/index.html）
python build.py --no-dist  # 只出根目录文件
```

- 无第三方 Python 依赖，Python 3.9+。
- 仓库内只有 `build/data.sample.json`（8 条样例）。有 `build/data.json` 时优先用它（本地完整题库，**不入库**）。
- SDK和FSRS固定在src/lib，构建校验摘要，不再从CDN下载浮动版本。
- 验证方式：直接用浏览器打开产物（`file://` 可用），控制台应无报错；至少走一遍「开始练习 → 提交/看答案 → 改判 → 下一题」。

## 代码结构

| 文件 | 职责 |
|---|---|
| `src/template.html` | 页面骨架，含 `/*__CSS__*/`、`/*__SDK__*/`、`__BANK_JSON__`、`/*__APP__*/` 四个占位符 |
| `src/style.css` | 全部样式，CSS 变量双主题（`html[data-theme]`） |
| `src/app.core.js` | 工具、状态、进度读写、高亮、判分引擎、存储键 |
| `src/app.views.js` | 概览页、刷题页（会话、判定、解题思路） |
| `src/app.views2.js` | 题库、检索、数据页、详情抽屉 |
| `src/app.export.js` | MD / DOCX(手写 OOXML) / PDF(打印) / PNG(Canvas) |
| `src/app.import.js` | MD/DOCX/PDF/JSON 导入 + 题库与进度校验 |
| `src/app.cloud.js` | 云同步：登录、合并、上传 |
| `src/app.boot.js` | 路由（hash）、事件委托、快捷键、启动 |

拼接顺序见 `build.py` 的 `js_parts`，文件之间**共享顶层作用域**（同处一个 `<script>`），因此：
- 不要重复声明同名 `const/let/function`；
- 后面的文件可以直接调用前面文件的函数，反之依赖「函数声明提升」。

## 编码约定

- 无框架、无打包器、无 CDN 运行时依赖。新增依赖必须内联或说明理由。
- DOM 事件统一走 `app.boot.js` 的委托（`[data-act]`、`[data-open]`、`[data-grade]` 等），不要在视图函数里绑全局监听。
- 视图函数返回 HTML 字符串；渲染 = 重新生成整段 HTML。保持无状态。
- 样式只用 CSS 变量（`--brand`、`--surface`、`--line`…），不要写死颜色，否则深色模式会坏。
- 中文文案保持口语化、短句；数字与专有名词用 `<b class="hl-num">` 一类高亮由 `rich()` 自动处理，勿手写高亮。

## 数据与隐私红线

- **绝不提交** `build/data.json`、`build/parsed.json`、`dist/`、根目录产物 HTML、`.workbuddy/`、`.wbapp_*.genie`。
  完整题库含校内处置流程、岗位电话、人员分工，只存在于本机。
- 样例数据只允许保留脱敏的 8 条；新增样例不要带入真实手机号/个人姓名。
- 云配置里的 `publishableKey` 是**可公开**的前端标识（服务端按 Origin 校验），但不要打印到日志或提交新密钥。

## 判分与检索的既有口径（改动需谨慎）

- 判分：要点「字符二元组覆盖率 / 0.55」归一到 100；关键数字全错时该要点封顶 0.15；≥75 掌握、≥45 模糊。
- 人工改判：分数直接映射 100/60/20，原引擎分保留在 `enginePct`，要点命中标记清空（`per = null`）。
- 检索：字段加权 + 中文双字 IDF；纯数字/英文走精确子串；反向检索提高答案/步骤权重。
- 任何改动都要跑一遍「写答案判分 + 改判 + 回忆自评」三条路径，确认 `PH.cards[id].c ≤ a` 且首页正确率不跳变。

## 常见任务

| 任务 | 改哪里 |
|---|---|
| 加/改题目 | `build/data.json`（本地）→ `python build.py`；仓库内改 `data.sample.json` 需同步 schema |
| 调整主题分类 | `build/enrich.py` 的 `TOPICS` / `TMAP`，或 `data.json` 的 `topic` 字段 |
| 改界面样式 | `src/style.css`（先改变量，再改组件） |
| 改导出格式 | `src/app.export.js`（DOCX 是手写 OOXML + store ZIP，注意 CRC 与 XML 转义） |
| 改导入解析 | `src/app.import.js`（`validateBank`/`sanitizeProgress` 是安全边界，不要绕过） |
| 改云同步 | `src/app.cloud.js`（表 `e118_progress`，RLS 限本人；写入走 RPC `e118_save_progress`） |

## 已知边界

- PDF 导入靠文本层重建，字体缺 ToUnicode 时会漏条目，不要为此引入 OCR 依赖。
- PNG 导入只做图片归档，不解析为题目。
- 产物必须保持单文件可 `file://` 打开；任何改动后都要验证这一点。

## v2 开发与交付

- `src/app.learning.js` 管理首次原话、订正、复测、官方FSRS与虚构条件变式；排程评级独立于文字覆盖分。新日志默认不上传，云同步须明确开启。
- `src/lib/` 是带许可与摘要的固定第三方源文件。构建不访问CDN，不使用vendor缓存；不要绕过摘要校验。
- 运行 `python tools/check.py`，浏览器回归 `node tests/browser.cjs`，隔离SQL契约 `node tests/sync-sql.cjs`（依赖位置可通过环境变量指定）。测试不得访问生产库。
- `python tools/package_release.py` 在隔离目录只用8条样例打包；dist与根产物继续不入库。不要把基准Git SHA冒充未提交修改的提交号；交付清单包含实际源码摘要。
- 新云写入必须用 `release/sync-v2.sql` 的CAS RPC；不能回退盲写旧RPC。数据库SQL、WorkBuddy草稿导入与发布均为不同动作；仅凭本地测试不声称完成线上验证。
- 旧判分阈值保留为覆盖参考；检测疑似反义/数字问题时记为待复核，不能自动增加独立掌握。旧版逐字段取最大值合并已停用。

## v2.1 白话与快速刷题

- `src/app.teaching.js` 是原文辅助阅读，数字、否定、授权与例外条件必须保留。使用rich渲染重要片段，插入DOM前转义；不要在转义后的实体中再次匹配。
- `src/app.quick-data.js` 内置18道虚构基础判断题，不冒充133条业务题库的完整题集或正式SOP。`src/app.quick.js` 负责原生dialog与独立sessionStorage暂存，不写PH/FSRS/云数据。
- 每题必须有明确答案、白话解释、逐项理由、可核对判断步骤、变化条件与记忆提醒。多选采用集合全对；提交后不修改首次选择，错题另开新轮。
- 本地生产库可选plainGuide/quickQuiz字段，必须绑定itemSourceText的完整原文快照。原文变化时拒绝沿用旧解析；详见docs/QUICK_PRACTICE.md。严禁把本地完整库提交进仓库。
- 新快练验收 `node tests/quick-browser.cjs`；`python tools/check.py` 运行43项核心回归、6项构建保护及7项出题器测试。
- 生产更新必须使用 `python build.py --require-full --expected-count 133`（条数改变须先核对）。GitHub交付ZIP仍只含样例，不能直接覆盖线上完整题库。保留原应用、域名、账号及已安装的v2同步函数；v2.1不新增数据库迁移。

## v2.2 来源题与轮换

- `tools/quick_bank.py`只在本地编译来源绑定的原文记忆题，不能冒充模型语义理解/岗位能力评估。`build/quick.*`可能含内部原文，禁止上传或日志输出。输入完整题库不得改写。
- `src/app.quick-progress.js`独立localStorage轮换元数据不写PH/FSRS/云。清本轮不清轮换；新内容失效只影响对应题。
- 覆盖按answer/steps/special段落与有效pointIds算，不按题数或基础18题凑比例。映射100%不等于段内全部语义点已审核，生产133条还需岗位内容复核。
- 每条上限512题，严格生产构建用 `--require-full --expected-count 133 --quick-bank build/quick.generated.json --require-quick-coverage`，不绕过门禁；线上发布追加 `--compress`（题库 gzip+base64，体积约 -80%，需 DecompressionStream，缺失时页面给出明确提示）。
- 检查运行 `python tools/check.py`（43项核心、6项构建、7项编译器）及三套浏览器测试；新 `tests/generated-browser.cjs`只用107条合成数据，不访问生产记录。
- GitHub ZIP是8条样例的扩展示例；WorkBuddy提示词与交接说明在release目录，必须在平台本地用真实完整库构建并停在待发布，不自动发布、不改原域名/账号/SQL。

## v2.3 白话快练（当前生产要求，优先于上述旧命令）

- 默认白话快练仅含18道虚构基础题，以及`mode=practical`、`reviewed=true`且通过语言检查的来源绑定业务题。机械`source_memory`只进可选原文核对，不冒充已审业务题；旧authored题先审阅再迁入。
- 一题一个重点；短句直接问业务对象/动作/条件，独立focus、可选context，不依赖原文编号。不仅题干，选项和所有解析也要改写；见docs/QUESTION_STYLE.md。
- `tools/quick_rewrite.py`只生成私有编辑工作簿，不调用模型、不自动批准；重跑保留已有编辑，来源变化/同ID冲突拒绝覆盖。原始题库不改，build/quick.*不上传。不得批量给旧机械题盖reviewed=true。
- 严格生产命令：`python build.py --require-full --expected-count 133 --quick-bank build/quick.generated.json --rewrite-bank build/quick.rewrite.json --require-quick-coverage --require-practical-coverage --compress`。旧的require-full/require-quick-coverage不代表白话题覆盖；新门禁也不替代业务语义审题。
- 不用18道基础题或原文核对题凑133条白话覆盖。每段内的不同条件、数字、权限和例外还须逐题人工/授权本地审阅，不能只看段落映射比例。
- 当前离线检查46核心、8构建、7原文出题器、9白话编辑；4套浏览器测试含新增tests/plain-browser.cjs（3条合成业务数据，非生产规则）。保留压缩、iOS适配、主成绩与云同步；不改SQL或判分阈值。
- 分支feat/plain-quick-practice基于67a0ce7。交付样例包仅用于演示；WorkBuddy完整库逐题改写和严格验收通过后停在待发布，不自动部署。

## v2.4 业务练习场（当前要求，优先于上述旧版流程）

- `src/app.arena.js`负责新练习场、周测、回忆自评、报告与本机存储。导航保持5项，旧#/practice可继续访问。新记录不写PH/FSRS/云，已有情境/订正入口仍沿用原明确评级。
- 周测仅用有学习记录且最近已记录作答满24小时的业务条目，每条最多1题，最多10题，跨主题、久未练优先；不拿18道基础题或未学内容凑数。全部首次答案提交后才展示参考，完成核对且成功保存才更新站内周测提醒。
- 选择题与回忆自评分开；不按耗时/字面分自动认定独立掌握。查资料的整轮标辅助，待核对不能判成错误。首次回答与订正分开保留。
- 新LS.arena包含本机当前轮、索引和最近12份报告。完整备份、恢复、事务快照、清空与回滚都包含；旧备份不清空它。容量或损坏/并发错误不能静默覆盖，来源变化不能继续旧轮。
- 当前生产完整命令：`python build.py --require-full --expected-count 133 --quick-bank build/quick.generated.json --rewrite-bank build/quick.rewrite.json --require-quick-coverage --require-practical-coverage --require-arena-ready --compress`。可选原文题过大时可省略quick-bank，不能省略其他保护。每条至少有一道不依赖选项、已审核的非判断题；格式门禁不能代替语义复核。
- 检查46核心、25练习场、10构建、7出题器、9白话编辑；浏览器5套含新增tests/arena-browser.cjs。合成测试/模拟尺寸不得称为真实133条审核、真机或线上验收。
- 目标分支feat/practice-arena，版本2.4.0-rc.1。此次Codex交付止于GitHub，不访问生产库、不发布；release/WORKBUDDY_PROMPT.md是供用户发送给WorkBuddy的发布授权文本，平台须通过必需检查才发布到原应用，失败停在待发布。本机完整题库和生成物仍禁止上传GitHub。

## v2.5 内容扩充（2026-11，当前生产 133 条）

- 生产库由 107 条扩到 **133 条**，段落 1222，业务白话题 1255（另有 18 道虚构基础题，白话池 1273）。
- 来源批次：2026 年指挥中心业务更新日志（21 条）、组织分工、法律知识储备、司法科普 12 份材料（伤情鉴定、惊恐发作、呼吸性碱中毒、盗窃/诈骗量刑、寻衅滋事、FERPA、好意同乘、自甘风险、充电枪处置、实验室危废）。
- 新增条目一律走完整流程：原文段落 → 白话题逐段映射 → `tools/quick_bank.py` 生成原文记忆题 → 严格构建门禁。
- 口径纪律：涉及具体物质性质（灭火介质、吸附材料适用性）与专业判定（伤情等级、光污染是否超标）时，只写"由专业人员依据 SDS/鉴定/执法认定"，不预设结论。
- 删除段落会连带 `pointIds` 索引错位，必须逐题重映射并单条跑 `apply_overlay` 验证。

## v2.6 载荷压缩与版本检测（当前生产要求）

- `build.py --compress`：题库 JSON 用 gzip(9)+base64 内嵌，整页约 4.0 MB → 1.2 MB；运行时用 `DecompressionStream` 解压，缺该 API 时显示「题库加载失败，请升级浏览器」，不白屏。默认不加该参数时走原同步解析路径，测试契约不变。
- v2.6.1历史实现按Content-Length判断更新；v2.6.2已替换为版本文件构建号核对。当前托管带原访问参数的version.json可读取，不能再假定所有路径都回落HTML。
- 生产构建命令（当前）：
  `python build.py --require-full --expected-count 133 --quick-bank build/quick.generated.json --rewrite-bank build/quick.rewrite.json --require-quick-coverage --require-practical-coverage --require-arena-ready --compress`
- 严禁为通过门禁而修改 `--expected-count` 或关闭 `--require-*`；条数变化必须先核对内容清单再更新参数。


## v2.6.2 更新可靠性（当前要求）

- 分支fix/safe-app-update基于73d2fad，候选版本2.6.2。本次只改程序；完整库仍用本机既有133条和已审侧车，不重写知识、不改SQL/成绩/FSRS，不自动合并main或发布。
- app.update.js用同源version.json比较buildId，保留访问参数，不用长度回退；非法/HTML回落/离线/超时不得强制刷新。5分钟节流，原30分钟/前台触发保留。
- buildId覆盖完整HTML占位状态（包括CSS/模板/SDK/题库/脚本），最终SHA和bytes写入version.json。必须配套发布同一次构建的HTML与版本文件，示例包也包含版本文件。
- 更新先再确认版本，然后同步捕获并检查主刷题/订正、快练、情境、练习场草稿的保存；任一失败不得重载。不要仅依赖pagehide，也不要在保存成功与导航之间await。
- sessionStorage的e118.update-drafts.v1只存本标签页更新前草稿副本，可从失败提示或数据页导出。题目变化不强行迁移旧答案；副本不得上传GitHub/云端，清空进度要一并清除。
- 检查命令包括tests/update.cjs和tests/update-browser.cjs；同大小更新、CSS/模板变更构建号、各存储失败、版本请求期间新输入、旧题副本导出必须回归。使用合成数据，不制造个人生产记录故障。
- 交付流程见release/WORKBUDDY_PROMPT.md和docs/SAFE_UPDATE.md。Codex只交付代码/样例包；平台在用户发送发布授权后通过必需检查才发布。旧版首次升级请先完成作答或复制未提交文字、导出完整备份，再重开链接。

## v2.7 AI 问答（候选，未开放）

- `src/app.qa.js` 提供检索页「AI 问答」标签：本地证据检索 + 三态判定 + 引用校验 + 段落定位，原「按问题找 / 按答案找」保留。
- 证据只取 `answer`/`steps`/`special` 正式正文；排除 `note`、`quickQuiz`、学习记录、练习场记录与草稿。
- 模型走 `cloudClient.llm.chat.completions`（流式）。当前应用 `403 capability_disabled`，自动降级为「本地检索参考」，不得伪装成模型回答。
- 线上默认关闭；`?qa=preview` 仅作本地预览。名单校验依赖服务端函数，当前平台未提供，属未解决阻断。
- 段落定位依赖 `revealHTML` 输出的 `data-pt="answer:0"` 等属性，改动该渲染逻辑时不要移除。
- 验收 `node tests/qa-browser.cjs`（11 项，合成数据）。详见 [docs/KNOWLEDGE_QA.md](docs/KNOWLEDGE_QA.md)。

## v2.9.1 检索交接

- 当前生产基线为 v2.9.0 的 166 条、1610 段，其真实数据及批准资料仍在本机。以 `release/WORKBUDDY_PROMPT.md` 的严格构建和配套发布步骤为准。
- `tools/eval_retrieval.cjs` 只比较本地 HTML，拦截模型和外部请求。业务题集另存于授权工作区，仓库测试使用样例与合成用例。
- 新引用使用 `条目ID/段落ID`；定位仍沿用 `data-pt`。人工核对数字、条件及例外，格式校验不能替代业务语义审阅。

## v2.9.4 问答与备份

- 当前正式库为线上 v2.9.3 的 166 条、1610 段、5437 道来源绑定题，构建和发布步骤见 `release/WORKBUDDY_PROMPT.md`。
- 问答的首条强匹配仍须成立，用户明确询问的条件须有同条目段落支持。资料不足时显示本地提示。切换账号或退出会作废之前正在等待的名单查询及问答。
- 完整 JSON 备份包含快练轮换，旧备份缺少该字段时保留本机轮换。备份入口接收至 16 MiB，同一内置题库恢复时沿用 HTML 内嵌数据。换库回滚须验证能恢复使用内置库的状态。

## v2.9.11 新条目检索与样例验收

- 正式库基线是线上 v2.9.10 的 168 条、1634 段、5526 道来源绑定题。生产构建使用已审侧车，见 `release/WORKBUDDY_PROMPT.md`。
- `python tools/check.py` 只使用 8 条样例。验收 HTML 输出到忽略目录 `build/.browser-fixture/`，生产 `dist/` 和根目录 HTML 的生成由 `build.py` 的生产命令负责。
- 明确问访客监护或监控报修联系时，普通检索和问答优先找对应正文。监控调阅、普通预约和活动申报按各自既有规则处理。

## v2.9.14 全面复核与发布

- 当前正式基线为 v2.9.13，168 条、1635 段、5531 道来源绑定题。构建命令和停发条件以 `release/WORKBUDDY_PROMPT.md` 为准。
- 已知问题回归与未参与修改的题集分开汇报。检索命中、证据完整性和真实模型回答质量分别验证。
- 账号切换的同步操作使用隔离测试账号。正式库、已审侧车、评测题集和正式产物保留在授权环境。
