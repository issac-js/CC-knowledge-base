# E118 指挥中心业务知识库

当前候选为 **v2.9.25**，基线为可核验的线上 v2.9.24。补卡问答支持 6 条英文制卡时效问法，并为柜台领取期限引用独立出处。索引复核涵盖准确标题、旧问法、口语变体及业务证据，并核对停车场范围、补卡制卡时效和公共电脑照片条件。实时班车余座与缺少明确依据的资格条件先提示补充；链接可在回答与详情定位；完整内线号码按同一号码检索。正式库为 168 条、1635 段、5531 道来源绑定题。见 [检索验收](docs/RETRIEVAL_ACCEPTANCE.md) 和 [WorkBuddy 发布提示词](release/WORKBUDDY_PROMPT.md)。

更新检测读取同源版本文件并比较构建号。点击更新时先保存练习状态，并在标签页内保留可导出的练习、普通检索及 AI 问答草稿副本。保存失败会留在当前页面。

构建号覆盖程序、样式、模板和题库。生产发布使用本机正式库与已审侧车，配套部署同一次构建的 `index.html` 与 `version.json`。样例 ZIP 用于隔离验收。

- [更新机制与边界](docs/SAFE_UPDATE.md)
- [WorkBuddy发布提示词](release/WORKBUDDY_PROMPT.md) · [交接说明](release/WORKBUDDY_HANDOFF.md)
- [验收记录](docs/ACCEPTANCE_v2.6.2.md)

```bash
python tools/check.py
node tests/browser.cjs
node tests/quick-browser.cjs
node tests/generated-browser.cjs # 107条合成规模，非生产条数
node tests/plain-browser.cjs
node tests/arena-browser.cjs
node tests/qa-browser.cjs
node tests/update-browser.cjs
python tools/package_release.py # 仅8条样例，不能直接发布
```

`tools/check.py` 将 8 条样例构建到 `build/.browser-fixture/index.html`，浏览器测试读取该样例或各自的隔离目录。正式发布文件由生产命令生成。

完整生产命令须使用本地已审侧车，并保留`--require-full --expected-count 168 --require-quick-coverage --require-practical-coverage --require-arena-ready --compress`，详见交接。首次从旧版升级前先保存/复制当前未提交文字并导出完整备份，旧标签加载新版后才具备新保护。

面向 NYU Shanghai 公共安全部 E118 指挥中心的业务复习与自测应用。单页、零框架、可离线运行，线上以 WorkBuddy 云应用形式发布，支持登录后跨设备核对并同步学习进度。

- 题库：当前生产基线168条；完整内容仅在授权本机维护，仓库提供8条样例。
- 形态：单个 HTML 文件（样式、脚本、题库、云 SDK 全部内联），`file://` 双击即用
- 线上：`https://wbapp-c671adra9izmrmbo7R72eu.app.workbuddy.host/`

> ⚠️ 内容含校内安全处置流程、岗位联系方式与内部口径，仓库必须保持 **Private**。
> 完整题库（`build/data.json`，当前168条）不随仓库分发，仓库内只有 8 条样例题库用于开发调试。

## 技术栈

| 层 | 说明 |
|---|---|
| 前端 | 原生 ES2020 + 模板字符串，无构建工具、无框架、无 CDN 依赖 |
| 样式 | 单一 `src/style.css`，CSS 变量双主题（浅色 / 深色 / 跟随系统） |
| 存储 | `localStorage` 存题库与进度；`IndexedDB` 存导入的图片资料 |
| 云 | WorkBuddy 云服务（Auth + Postgres/RLS），SDK 以 IIFE 内联，见 `src/app.cloud.js` |
| 构建 | `python build.py`：拼接 `src/*` ＋ `build/data.json` ＋ `src/lib/*.js` → 单文件 |

## 目录结构

```
.
├── build.py                 # 打包：src + data.json + vendor → 单文件 HTML（并同步 dist/）
├── src/
│   ├── template.html        # 页面骨架（含 __BANK_JSON__ / __SDK__ / __APP__ 占位）
│   ├── style.css            # 全部样式（含深色主题、打印样式、响应式）
│   ├── app.core.js          # 工具函数、状态、高亮、判分引擎、进度写入
│   ├── app.views.js         # 概览 + 刷题（会话、判定、解题思路）
│   ├── app.views2.js        # 题库、检索（正向/反向）、数据页、详情抽屉
│   ├── app.export.js        # 导出 MD / DOCX(OOXML) / PDF(打印) / PNG(Canvas)
│   ├── app.import.js        # 导入 MD / DOCX / PDF / JSON，题库与进度校验
│   ├── app.cloud.js         # 云同步：登录、合并、上传
│   └── app.boot.js          # 路由、事件委托、键盘快捷键、启动
├── build/
│   ├── parse.py             # 《复习手册 V6》MD → parsed.json
│   ├── enrich.py            # parsed.json → data.json（主题、标签、关键数字、高亮词）
│   ├── mm_enrich.py         # 《E118日常业务》.mm（幕布）→ 追加 OPS-xx 条目
│   ├── parsed.json          # 手册解析中间产物（可复现 enrich，本地）
│   ├── data.json            # 正式题库（授权本机维护）
│   └── data.sample.json     # 仓库内样例题库 8 条，供开发调试
└── src/lib/                 # 固定版本SDK/FSRS、摘要与许可（入库）
```

`dist/index.html` 与根目录的 `E118指挥中心业务知识库.html` 都是**构建产物**，已在 `.gitignore` 中忽略，不要手改。

## 构建

```bash
python build.py            # 生成 E118指挥中心业务知识库.html 并同步 dist/index.html
python build.py --no-dist  # 只出根目录文件
```

- 无第三方 Python 依赖，Python 3.9+ 即可。
- 题库优先读 `build/data.json`；仓库里只有 `data.sample.json`（8 条样例），此时产物标注「样例题库」。
- SDK与FSRS固定版本内置于 `src/lib/`，构建校验摘要，无网络下载；缺失或不匹配则构建失败。许可见 THIRD_PARTY_NOTICES.md。

## 数据模型

### 题库 `build/data.json`

```jsonc
{
  "source": { "file": "...", "code": "NYUSH-SAFETY-201", "count": 133, "supplement": "E118日常业务（幕布导图）" },
  "topics": [{ "id": "visitor", "name": "访客与入校", "desc": "..." }],
  "items": [{
    "id": "FAQ-001",          // FAQ-xxx / OPS-xx
    "no": 1,                   // 排序号
    "title": "访客预约",
    "topic": "visitor",
    "question": "题干",
    "phrasings": ["用户可能这样问"],
    "keywords": ["用于检索与高亮"],
    "answer":  [{ "text": "...", "label": "预约发起权限", "body": "...", "links": [] }],
    "steps":   [{ "text": "..." }],
    "special": [{ "text": "..." }],
    "related": ["FAQ-002"],
    "links":   [{ "t": "标题", "u": "https://..." }],
    "anchors": [{ "v": "50单", "ctx": "上下文" }],
    "labels":  ["预约发起权限"]
  }]
}
```

### 进度（localStorage）

| Key | 内容 |
|---|---|
| `e118.bank.v1` | 导入的自定义题库（缺省用内联题库） |
| `e118.progress.v1` | `{ v, cards, days, total }`；`cards[id] = { a, c, g, t, f, best, title }` |
| `e118.session.v1` | 当前练习断点：题目序列、位置、作答结果、草稿 |
| `e118.settings.v1` | 外观、作答模式、范围、题量、顺序 |

### 云端（Postgres）

```sql
CREATE TABLE e118_progress (
  owner_id   TEXT PRIMARY KEY DEFAULT auth.uid(),
  data       JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- RLS 开启，四条策略均限定 authenticated 且 owner_id = auth.uid()
-- 写入走 RPC：e118_save_progress(p_data jsonb)，INSERT ... ON CONFLICT DO UPDATE
```

v2同步：按已确认内容基准检测分支冲突，写入使用 e118_save_progress_v2 的精确时间戳比较。冲突不自动合并，先备份再选择。新RPC必须先在WorkBuddy项目内安装，详见交接说明。

## 关键实现约定

- **判分**：文字覆盖参考，非 AI，不理解语义；否定/权限/数字冲突保守提示复核。要点按「字符二元组覆盖率」计分（`覆盖/0.55` 归一到 100），关键数字全错则该要点封顶 0.15；≥75 掌握、≥45 模糊，可人工改判（改判后分数按 100/60/20 重算，并保留 `enginePct`）。
- **检索**：字段加权 + 中文双字 IDF；纯数字/纯英文走精确子串；反向检索提高答案/步骤权重。
- **导入**：`validateBank()` 对题库做全量校验后才落盘，失败不改变现有题库。
- **导出**：DOCX 为手写 OOXML（store 方式 ZIP）；PDF 走 `iframe.srcdoc + print()`；PNG 用 Canvas 逐字排版。
- **单文件约束**：所有运行时依赖必须内联，禁止引入 CDN 或打包器。

## 部署

线上发布走 WorkBuddy「发布为应用」（非 GitHub Actions）：构建产物 `dist/index.html` 上传至应用 `wbapp_c671AdRa9izmrmbo7R72eu`，域名与云服务 Origin 绑定，换域会导致登录失败。

## 已知边界

- PDF 导入为文本层重建，个别字体缺少 ToUnicode 映射时该条目会缺失，建议以 MD/DOCX 为准。
- PNG 仅作图片资料归档，不做 OCR。
- 云同步需登录；未登录一切功能可用，数据留本机。
