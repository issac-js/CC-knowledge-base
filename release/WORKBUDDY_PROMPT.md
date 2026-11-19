请在原 WorkBuddy 应用中完成 v2.6.1“白话快练＋业务练习场＋每周抽测”的生产构建、验收和发布。我授权你在以下检查全部通过后发布到原应用；任何必需检查失败，停在待发布并明确说明阻碍，不跳过门禁，不发布样例。

> 当前适用版本：**2.6.1**，生产 **133 条 / 1222 段 / 业务白话题 1255**。构建命令中的 `--expected-count` 为 133；其余门禁参数保持原样。


仓库：issac-js/CC-knowledge-base
分支：feat/practice-arena（包含此前feat/plain-quick-practice全部改动，基于压缩/iOS版本67a0ce7）
目标版本：2.6.1
原应用：wbapp_c671AdRa9izmrmbo7R72eu
保留原域名、账号、133条完整知识库、学习记录、RLS和已安装v2同步函数。本次无需SQL迁移，不改判分阈值或主复习算法，不创建新应用。

一、先备份并安全拉取

1. 保存当前实际在线HTML为回滚文件，记录SHA-256；导出完整学习JSON，备份本地build/data.json、已有quick.generated/rewrite文件及任何未提交内容。安全拉取目标分支，不执行reset/clean丢弃私有文件。
2. 核对本机完整库应为133条及原有主题。GitHub delivery/ZIP内index.html只有8条样例，绝不能直接覆盖生产。完整库、生成题、编辑工作簿、逐条私有报告和包含首次原话的备份均不得推送GitHub或另外上传第三方服务。
3. 阅读AGENTS.md当前v2.6说明、docs/QUESTION_STYLE.md、docs/PRACTICE_ARENA.md及release/WORKBUDDY_HANDOFF.md。

二、完成真实完整库的白话题与独立回忆题

4. 本次仓库只完成程序和合成数据验收，并未替本机133条题库完成改写。如已在本地审过一部分，保留已有成果，继续补齐，不重新覆盖。

   python tools/quick_rewrite.py --input build/data.json --output build/quick.rewrite.json --report build/quick.rewrite-report.json --expected-count 133

   工作簿会保留已编辑的题和任务批注；来源变化/同ID冲突时停止，先备份再人工核对，不能删工作簿绕过保护。

5. 在当前授权工作区逐条审阅107条的answer/steps/special，在工作簿items[条目ID].questions中编写白话题：
   - 一题一个重点，直接问“谁负责、先做什么、要确认什么、多少/多久、何时例外”。不依赖原文编号，不再问“空缺处原文是什么、是否逐字一致、哪些在这一部分列出”。
   - question短句独立可懂；focus提示考点而不泄露答案；必要条件放context。选项简短、有业务含义，在给定条件下确实可区分，不能用其他合理规则凑错误项。
   - 每题有正确答案、逐选项reason、plain解释、2–3步可核对的steps、条件变化change及一句memory；题号H-开头，mode="practical"，绑定原文sourceText和真实pointIds。
   - 每个业务条目至少一道可以去掉选项独立回答的单选/多选题，题干不依赖“以下、下列、选项”等文字。判断题不能替代这部分。格式参考tests/fixtures/plain-questions.json，示例为虚构内容，不是正式业务答案。
   - 不仅换题干，选项和解析也要说清业务原因。完整保留数字、时间、权限、前提、例外和步骤；不凭常识补造SOP，不要求照背原句。
   - 逐题核对准确后才能标reviewed:true，不得批量批准机械题。每段多个独立知识点要拆开考，不能只增加pointIds凑覆盖。已有人工题复核后迁入，原始业务原文不改。

三、自动检查与严格构建

6. 运行：

   python tools/check.py

   具备浏览器工具时，在隔离数据上依次运行：
   node tests/browser.cjs
   node tests/quick-browser.cjs
   node tests/generated-browser.cjs
   node tests/plain-browser.cjs
   node tests/arena-browser.cjs

   PLAYWRIGHT_MODULE/CHROMIUM_PATH可指定依赖位置。测试不得操作个人生产学习记录或生产云表。

7. 生成可选原文核对题，并构建实际完整库候选：

   python tools/quick_bank.py --input build/data.json --output build/quick.generated.json --report build/quick.coverage.json --expected-count 133
   python build.py --require-full --expected-count 133 --quick-bank build/quick.generated.json --rewrite-bank build/quick.rewrite.json --require-quick-coverage --require-practical-coverage --require-arena-ready --compress

   必须保留完整库条数、白话覆盖、独立回忆题和压缩参数。构建失败就解决内容缺口，不能删门禁。检查产物中的实际快练数据与报告；旧生成报告尚未合入rewrite包时，不能拿它的白话数量作为最终结果。
   如旧原文核对题重复过多导致8MB还原上限，可不加载这个可选生成包，使用以下同等保护命令（白话题仍须映射所有来源段落）：
   python build.py --require-full --expected-count 133 --rewrite-bank build/quick.rewrite.json --require-quick-coverage --require-practical-coverage --require-arena-ready --compress
   不截断原文或删白话题凑体积，记录是否保留可选原文题。

四、候选验收

8. 内容必需检查：APP_VERSION为2.6.1；知识库133条、主题与原文不变；白话配题133/133，每个源段落有白话映射，每条至少1道适合独立回忆的已审核题。另做段内语义审阅，不能把映射100%当成专家审核100%。抽查各主题题干、选项和解析，新手不需先找原文位置也能看懂。

9. 用隔离测试账号/浏览器资料验练习场，不用个人生产成绩制造数据：
   - 五个主导航中有练习场，原刷题仍可访问。白话快练、按主题专项、独立回忆、虚构情境、错题复测、订正复测均能进入。
   - 周测只用已有本机学习记录且最近有记录作答已满24小时的业务条目，兼顾主题、优先久未练、每条最多一道；不混18道基础题，不用未学内容凑10题。
   - 全客观/混合/全回忆可切换，显示实际题量和组成；默认目标6客观＋4回忆，实际不足就如实缩短。用户初次暂无可抽内容时应有解释和练习入口，不伪造历史。
   - 周测全部首次答案提交前不显示参考；提交后首次选择/原话锁定。回忆由本人按要点核对，支持漏条件、没想起、待核对，合理转述不靠字面分自动判错。查过资料的整轮另记辅助，不算独立想起。
   - 草稿、选择、暂停/刷新可恢复；未完成退出或保存失败不算周测完成。只有整轮核对并成功保存报告才更新最后周测时间，7天后显示站内提醒，不声称系统推送。
   - 报告分别列客观题表现与回忆自评，首次原话和订正并存；隔天错题复测保留回忆形式。报告只保留最近12轮，可导出并清理已归档旧报告。
   - 完整JSON备份和练习场单独导出都包含首次答案并可恢复；旧备份不清练习场。清空进度和回滚包括练习场。源文更新阻止继续旧轮并保留原答案。
   - 练习场不自动写主成绩/FSRS，也不加入云端载荷，不同设备暂不共享。原情境/订正模式仍按原有明确评级方式运行，不重复记分。

10. 兼容性必需检查：桌面及手机390/320宽、横屏、深浅色无溢出；iOS现有不透明栏、16px输入、安全区、MD分享和PDF新标签打印路径保留；gzip解压正常、错误提示可读且安全，无DecompressionStream时提示升级；无新增JS异常或资源错误。验证HTTP预览与可行的file://。真机分享/打印或真实登录无法代测时如实列为未验证，不冒充真机通过；本次不改这些底层流程、不新装SQL。

五、发布与回滚

11. 将实际完整库构建的dist/index.html用于原应用发布，不使用样例ZIP的index.html，不更换域名/账号。发布前核对本地原始库摘要未改变，保存实际候选HTML的SHA-256、采用Git SHA、回滚路径和验收记录。业务口径未核定、门禁/核心流程失败、题库数量不符或完整库缺失时停止，保留候选并说明阻碍；不能宣称已完成审题。
12. 必需检查全部通过后，我授权发布到原应用。发布后在真实链接核对版本、107条知识库、练习场/白话题和压缩加载，保留验证结果；发现核心回归立即恢复先前在线HTML，并保留新版完整JSON备份，本次SQL无需回滚。
13. 最终只汇总链接、版本、Git SHA、实际HTML摘要、107条与主题数、白话/原文/回忆题数量、覆盖与语义复核情况、通过/失败/未验证项、回滚位置。不要公开内部题文、人员、电话或首次作答内容；不得将生成生产文件推送GitHub。
