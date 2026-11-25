# WorkBuddy 发布提示词 · v2.9.28

请拉取 `issac-js/CC-knowledge-base` 的 `fix/qa-person-unsupported-fields`，核对用户交付的完整提交 SHA，并读取该提交中的本文件。目标为原应用 `wbapp_c671AdRa9izmrmbo7R72eu`。基线为线上 v2.9.27，构建号 `b0af7ff19b94de77`，HTML 字节数 `1623227`，SHA-256 为 `59201deb844925af37412dc7bee78636dfeeef3e3eba8d9dd9ab00fed34a6433`。如线上已经更新，先核对差异与回滚基线。

正式构建预期为 v2.9.28，构建号 `becbbe1ba6e03279`，HTML 字节数 `1623390`，SHA-256 为 `a0daa267a01dda988d1940abac66e630f6ac8a0f843a299b04a8f3bded7135f1`。使用指定提交构建。若当前正式题库已内嵌完整已审题，可省略两个侧车参数。通过题库逐字节对照和预期 HTML 摘要确认结果。

## 备份和构建

1. 原样保存基线的 `index.html`、`version.json` 到 `rollback/live-v2927/`。备份授权环境的正式库和已审侧车，复用已核对的本地人员别名。
2. 若尚未有同一版本已核对的本地人员别名文件，直接从已验证的 v2.9.22 备份提取。工具会核对备份摘要，并拒绝覆盖已有文件。人员别名文件仅留在授权环境。

   ```bash
   if [ ! -f build/person-aliases.json ]; then
     python tools/read_v2922_person_aliases.py rollback/live-v2922/index.html build/person-aliases.json
   fi
   python build.py --require-full --expected-count 168 --quick-bank build/quick.generated.json --rewrite-bank build/quick.rewrite.json --require-quick-coverage --require-practical-coverage --require-arena-ready --compress --person-aliases build/person-aliases.json
   ```

3. 确认 **168 条、1635 段、5531 道来源绑定题**，解压内嵌题库逐字节等于 v2.9.27。运行 `python tools/check.py`、七套浏览器和隔离 `node tests/sync-sql.cjs`。确认样例 8 条独立生成，正式 HTML、版本文件和根目录产物检查前后摘要一致。运行两次严格构建，核对 HTML 的 SHA、构建号和字节数稳定。

## 验收与发布

1. 执行八份版本门禁、真实界面门禁和全库对照。第三个文件为保存的旧问法快照，用 v2.9.18 的原样 HTML 或当前授权环境的固定旧题集。保留现有 111/20/160/807 专项的原始题集与计分口径。

   ```bash
   for gate in release/retrieval-gate-v2.9.{17,18,19,23,24,25,26,27}.json; do
     node tools/eval_retrieval.cjs --strict --no-regression "$gate" rollback/live-v2927/index.html dist/index.html || exit 1
   done
   node tools/audit_retrieval.cjs rollback/live-v2927/index.html dist/index.html rollback/live-v2918/index.html
   node tools/check_qa_release_ui.cjs release/retrieval-gate-v2.9.27.json dist/index.html
   ```

2. 验证完整标题在两个普通方向和 AI 问答命中本条。保留「非工作时间怎么开门」的澄清行为。对同一个完整号码的裸号、`021-`、`+86 21`、括号、分组空格和全角写法，对照结果与出处。测试不完整号码和无关数字。用已批准的名单查询保留 v2.9.22 已有中文姓名、倒序英文名、负责人职责查找，并核对各自的出处。
3. 从授权界面验证班车实时余座、校外停车限高、非学校邮箱登录和公共电脑保存照片缺依据时显示提示，且业务模型请求为零。校内车库尺寸题引用真实限高段，车辆准入需另查。覆盖中英文 AED 点位、车高、补卡、东门和自行车位置。校友预约、访客系统、制卡照片、Lenel、记名卡入口逐条核对链接及出处高亮，确认链接可点击且绑定正确业务。冷启动验收用原始问题、独立改写，以及更换对象、时态或办理条件的反例。
4. 停发问题专项必须用授权界面冷启动复测。
   - 「校外停车场限高多少」「校外停车场有无限高」「商场停车场限高多少」及「不在校园里」、酒店、写字楼、公共停车场等变体均提示资料不足。确认无校内车库引用、无模型业务请求。校内校区题仍引用校内限高段。
   - 「补卡要多久」「补办校园卡要几天」及以下 6 条英文变体，自 v2.9.25 起均为发布必需项。必须本地直出「提交申请后 2 个工作日完成制卡」，点击出处高亮 `FAQ-007/answer:1`，并记录零次模型业务请求。若首证落到 `FAQ-108`，该项失败。
     - `How long does it take to replace a campus card?`
     - `How long does card replacement take?`
     - `card replacement time`
     - `how many days for card replacement`
     - `how long to get a new campus card`
     - `how many working days to replace a campus card`
   - 「补卡完成后几天内要领取」须引用 `FAQ-007/steps:3`，回答 2 天内到 S103 柜台领取，超期到 S103 门口自助服务机取卡。周末、加急等缺依据条件须明确提示。
   - 「能用公共电脑保存的照片上传吗」及公用计算机、共享电脑变体均提示当前资料不足，无模型业务请求。普通上传链接仍可点击。

5. 截图专项从授权问答界面冷启动验收。
   - 用 `FAQ-039/answer:3` 对应人员的中文全名、英语正序与倒序姓名、已审核称呼查询职责。答复和依据预览只展示该人员职责；核对 `FAQ-039/steps:4` 只摘该人员对应的分句。单问手机、座机、邮箱或办公室时核对本人对应字段及 `FAQ-121` 来源。多人称呼或未记录的字段须澄清。测试日志只记录通过数、字段名和出处 ID。
   - 「前滩校区无人机可以飞吗」须本地给出「未经审批，不能直接飞」，引 `FAQ-032/answer:0`，说明管制空域、UOM 审批、起飞与降落报备。答复及依据预览中应只有许可相关内容。查附近公园、其他校区或当天实际飞行条件时核对资料不足提示。明确询问未实名登记罚则时核对 `FAQ-032/answer:4`，模拟错误金额仍应被拒绝。
   - 上述职责、联系方式、飞行许可及地点缺依据路径记录零次模型业务请求，点击依据定位实际来源段落。
   - 本版专项用同一人员测试「微信号」「WhatsApp」「生日」「私人住址」「微信号和邮箱」「微信号，顺便问校友预约入校网址」。六题均须提示资料不足或请拆分提问，且答案区、预览卡片、引用和模型请求均为零。接着单问该人员的职责和工作邮箱，答文需保留本人相应字段与原文出处。在授权界面完成验收，记录通过数与引用 ID。

6. 复验 v2.9.27 的答文与依据预览。用授权环境内 `FAQ-121` 的一个唯一号码测试裸号、国内区号、带国家码及分组写法，再核对本人手机的反查。答文和依据预览只展示匹配人员以及所查号码。普通检索预览只展示匹配号码。点击出处定位原段。用本轮 14 题门禁复核 AED 上报、监控报修、未成年访客监护、犬伤门诊、飞行审批、班车时刻和校园卡代办。两条班车时刻及临时停运问法均提示查最新时刻表和公告，核对三条问法全过。补卡代办与授权领卡分开判定。模拟无效引用和模型不可用，页面保留待核对段落，确认没有误标为已引用答案。复验先从冷启动开始，所有本地直出和无依据例均应记录零业务请求。
7. 复验完整题库 `file://`、窄屏横屏和深浅色、授权 HTTPS 模型、备份及隔离账号同步。核对模型回复声称的收费金额和条件，即使用户未直接问钱，也不能因为引用编号正确就放行。分别记录模拟与真实验证。
8. 所有必需项通过后，把同次构建的 `index.html` 和 `version.json` 配套发布到原应用。沿用现有域名、账号、名单、SQL。发布后核对线上两文件摘要和构建号，再从授权界面抽查。任一门禁失败则停在待发布，先修订源码并提交再重跑。线上核心回归用 `rollback/live-v2927/` 两份配套文件回滚。私有题库、侧车、人员别名、学习数据和生产产物留在授权环境。
