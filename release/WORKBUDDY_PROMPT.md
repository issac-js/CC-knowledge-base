请在原 WorkBuddy 应用的草稿中完成 v2.3.0-rc.1 白话快练改造及全库审题，最终停在待发布，不要点击发布。

仓库：issac-js/CC-knowledge-base
分支：feat/plain-quick-practice（基于已上线压缩/iOS版本67a0ce7）
应用：wbapp_c671AdRa9izmrmbo7R72eu
保留原应用、原域名、账号、107条完整知识库、学习记录、RLS和现有v2同步函数。本次无需SQL迁移，不改判分阈值。

1. 保存实际在线HTML作为回滚，备份本地完整题库、已有quick编辑文件及学习JSON。检查未提交改动后安全拉取分支，不用reset/clean丢失私有数据。仓库ZIP/index.html只有8条样例，严禁直接覆盖生产库。

2. 阅读 docs/QUESTION_STYLE.md 和 release/WORKBUDDY_HANDOFF.md，运行 python tools/check.py；有浏览器工具时跑 tests/browser.cjs、tests/quick-browser.cjs、tests/generated-browser.cjs、tests/plain-browser.cjs。测试用隔离数据，不用个人真实记录制造冲突。

3. 核对本机 build/data.json 为107条。仅在当前授权WorkBuddy工作区审阅内部内容，不将完整库、生成题、工作簿或逐条私有报告推到GitHub，也不要另外上传到第三方服务。生成可编辑工作簿（输入不变，已有工作簿会安全合并保留；来源变化/编辑冲突则停止覆盖）：

   python tools/quick_rewrite.py --input build/data.json --output build/quick.rewrite.json --report build/quick.rewrite-report.json --expected-count 107

4. 逐条审阅全部107条的答案、步骤、限制/例外，在工作簿 items[条目ID].questions 内编写白话题。rewriteTasks列出了每个原文段落；建议题干只是草稿，没有自动批准的题。保留原始原文、来源快照sourceText和业务口径，不能为了过门禁删段、改规则或随意扩大授权。

   每题：mode="practical"，短题干question，一个不泄露答案的focus，必要时加简短context；options含逐项reason；正确答案correct；真实绑定pointIds；plain说清结论与依据；steps给2–3步可核对的判断方法；change说明条件变化时如何重判；memory一句记忆提醒。新人工题用H-题号，不用G-保留前缀。结构参考 tests/fixtures/plain-questions.json（虚构示例，不是业务答案）。

   审题重点：
   - 一题只问一件事，用“谁负责/先做什么/需确认哪些条件/多少或多久/何时例外”直接提问，不依赖第几条原文。
   - 不再写“空缺处原文”“哪些内容在这一部分列出”“是否逐字一致”；不能仅换题干，仍保留机械填空选项和逐字核对解析。
   - 停车证题问具体办理动作；无人机题问开展活动前的实际条件；岗位职责按岗位/职责/值守时长拆题。答案必须从本地原文核定，不能凭通用经验补造SOP。
   - 干扰项有业务含义且在题目条件下确实不适用；有其他合理做法时补足条件或重写，不简单判错。数字、时间、权限、步骤和例外保留。
   - 一段含多个知识点时拆题，避免同义重复凑总量。复核已有人工题再迁入新模式；不得批量把旧机械题标reviewed:true。
   - 解释用短句说明理由，不用术语堆砌。重点/情境不提前给答案。只有逐题核对原文、选项和解析后才标reviewed:true。

   逐条完成所有源段落的配题，并另做段内语义复核。无法确定口径的题留待审并列出阻碍，不声称已完成，也不绕过门禁。

5. 生成可选的原文核对题，再用新门禁构建完整库候选：

   python tools/quick_bank.py --input build/data.json --output build/quick.generated.json --report build/quick.coverage.json --expected-count 107
   python build.py --require-full --expected-count 107 --quick-bank build/quick.generated.json --rewrite-bank build/quick.rewrite.json --require-quick-coverage --require-practical-coverage --compress

   必须使用上述完整命令。单独--require-full或旧的--require-quick-coverage不能保证白话题覆盖。白话题门禁失败就继续审题，不能删除参数或让18道基础题充数。保留gzip压缩、iOS适配和原来的业务判分逻辑。

6. 预览验收（不发布）：
   - 版本2.3.0-rc.1，知识库仍107条，主题/原文与原始库一致。默认白话快练没有机械原文题，原文核对仅在单独选择后出现。
   - 白话题107/107条有题，每个源段落都有白话题映射。额外记录段内语义复核结果，不能把映射100%称为专家审核100%。分别汇总白话题、原文核对题、待审题数量和三种题型数量。
   - 逐主题抽查新手能否直接理解问法；重点突出，情境/题干/选项清晰分开；所有业务答案与解析逐题核对原文。
   - 单选/多选/判断提交前不显示答案，提交后锁定首次选择；解析完整，参考原文可打开。未练优先/跨天轮换、错题新轮正常。
   - 390/320宽、横屏、深浅色无溢出；iPhone输入不放大，键盘/刘海/Home条不挡内容，MD系统分享与PDF打印按既有方式验证。真机不能验证就注明未验证，不冒充真机通过。
   - 不改主成绩/FSRS/云同步；已导入旧库的来源一致条目能继承新题，来源改变时停用并提示缺口。旧快练暂存可能因题目改写而重置，这不代表主学习记录丢失。
   - 压缩候选可解码，错误载荷有安全提示；无DecompressionStream时明确提示升级，不白屏。验证HTTP预览和file://，不能验证的项目如实记录。

7. 停在待发布：留下完整库重建的dist/index.html、实际SHA-256、原始库摘要、Git提交、回滚位置与本地验收报告。只汇总数量、缺口、审题结果及通过/失败/未验证项，不在公开回复中输出内部题目、人员或电话。不推送生产生成文件，不点击发布；等待用户最终发布指示。
