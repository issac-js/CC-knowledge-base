/* ============================================================
   AI 问答（候选实现 · 默认关闭）
   - 检索页新增「AI 问答」标签，原「按问题找 / 按答案找」保留
   - 证据来自本机题库的正式正文段落（answer/steps/special），不含 note、练习题与学习记录
   - 模型通道：WorkBuddy Cloud llm（流式）。当前应用返回 403 未开通，自动降级为「本地检索参考」
   - 首版仅授权名单可用；名单校验依赖服务端（当前平台无自定义函数，见 docs/KNOWLEDGE_QA.md）
   ============================================================ */

const QA_CFG = {
  model: 'hy4flash-free',
  maxEvidence: 3,
  timeoutMs: 20000,
  rateLimitMs: 4000,
  allowlistTable: 'e118_qa_allowlist',
  allowlistRequired: true
};

const QA = {
  tab: 'search',
  q: '',
  draft: '',
  running: false,
  seq: 0,
  result: null,
  error: '',
  mode: '',
  modelState: 'unknown',
  lastAt: 0,
  abort: null,
  openPoint: null
};

/* ---------- 开关 ---------- */
function qaEnabled() {
  /* B 方案：名单校验在服务端（表 e118_qa_allowlist + RLS 只读自己那行）。
     未登录或不在名单时，qaCheckAllowlist() 拒绝，前端不隐藏也不放行。 */
  if (location.protocol === 'file:') return false;
  return true;
}

/* ---------- 身份与名单（A 方案：服务端校验） ---------- */
const QA_AUTH = { checked: false, userId: '', email: '', allowed: false, error: '', epoch: 0 };

async function qaRunRequest(run, parent, timeoutMs = QA_CFG.timeoutMs) {
  const cancelError = () => new DOMException('已取消', 'AbortError');
  if (parent?.aborted) throw cancelError();
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let rejectDeadline;
  const deadline = new Promise((_, reject) => { rejectDeadline = reject; });
  const stop = error => {
    rejectDeadline(error);
    controller?.abort();
  };
  const cancel = () => stop(cancelError());
  const timer = setTimeout(() => stop(new DOMException('连接超时', 'TimeoutError')), timeoutMs);
  parent?.addEventListener('abort', cancel, { once: true });
  try {
    return await Promise.race([deadline, run(controller?.signal)]);
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener('abort', cancel);
  }
}

function qaLoggedIn() {
  return typeof CLOUD !== 'undefined' && CLOUD && CLOUD.user && CLOUD.user.id;
}

async function qaCheckAllowlist(signal) {
  const userId = qaLoggedIn() || '';
  if (QA_AUTH.checked && QA_AUTH.userId === userId) return { ...QA_AUTH };
  if (!userId) return { allowed: false, error: '未登录' };
  const epoch = QA_AUTH.epoch;
  const result = { checked: true, userId, email: CLOUD.user.email || '', allowed: false, error: '' };
  if (!QA_CFG.allowlistRequired) return { ...result, allowed: true };
  try {
    if (typeof cloudClient === 'undefined' || !cloudClient || !cloudClient.database) throw new Error('云服务未初始化');
    const { data, error } = await qaRunRequest(requestSignal => {
      const query = cloudClient.database.from(QA_CFG.allowlistTable).select('enabled').eq('user_id', userId).maybeSingle();
      return requestSignal && typeof query.abortSignal === 'function' ? query.abortSignal(requestSignal) : query;
    }, signal);
    if (error) throw error;
    result.allowed = !!(data && data.enabled);
    if (!result.allowed) result.error = '账号不在授权名单';
  } catch (e) {
    result.checked = false;
    result.error = '名单校验不可用：' + String(e && e.message || e).slice(0, 60);
  }
  if (signal?.aborted) return { allowed: false, error: '已取消' };
  if (QA_AUTH.epoch !== epoch || qaLoggedIn() !== userId) return { allowed: false, error: '账号已变化，请重新提问' };
  Object.assign(QA_AUTH, result);
  return result;
}

function qaResetAuth() {
  Object.assign(QA_AUTH, { checked: false, allowed: false, error: '', userId: '', email: '', epoch: QA_AUTH.epoch + 1 });
}

function qaBlockedReason() {
  if (!qaEnabled()) return 'AI 问答需要在线上环境使用（本地文件打开时不启用）。';
  if (qaHasCustomKey() && !qaApiEndpoint(qaApiConfig().base)) return '自定义模型需要有效的 HTTPS 接口地址。当前使用本地检索。';
  if (qaCustomReady()) return '';
  if (QA.modelState === 'disabled') return '平台模型通道未开通（403），也未配置自定义接口；当前显示本地检索参考。可在下方「接口设置」填入自己的 API Key。';
  if (!qaModelReady()) return '尚未配置模型来源。可在下方「接口设置」填入 OpenAI 兼容接口与 API Key。';
  return '';
}

/* ---------- 本地证据检索 ---------- */
const QA_RELATED_TERMS = [
  ['访客', '来访', '客人', '名单', '预约', '登记', '入校'],
  ['门禁', '刷卡', '权限', '开不了门', '闸机', '刷不开'],
  ['监控', '调阅', '录像', '回放', '摄像头', '查监控'],
  ['校园卡', '补卡', '换卡', '卡丢了', '取件码', '挂失'],
  ['钥匙', '开锁', '借钥匙', '钥匙间', '密码锁'],
  ['AED', '除颤', '急救', '心搏', '晕倒', '心肺复苏'],
  ['消防', '动火', '灭火', '烟感', '疏散', '火警', '起火'],
  ['噪音', '吵闹', '扰民', '安静时段', '广场舞', '装修'],
  ['停车', '车库', '车位', '违停', '班车', '充电桩', '充电枪'],
  ['户口', '户籍', '居住证', '迁移证', '实有人口'],
  ['失物', '丢了', '捡到', '拾获', '遗失', '招领'],
  ['宠物', '流浪猫', '抓猫', '小动物', '抓鸟'],
  ['电梯', '无障碍', '轮椅', '残卫'],
  ['快递', '外卖', '包裹', '收发室'],
  ['报修', '维修', '工单', '宿舍报修'],
  ['报警', '110', '119', '派出所', '交警'],
  ['纠纷', '打架', '冲突', '伤情', '轻微伤', '轻伤'],
  ['诈骗', '被骗', '转账', '安全账户', '刷单'],
  ['盗窃', '被偷', '偷东西', '职务侵占'],
  ['骚扰', '性骚扰', '隐私', '信息泄露'],
  ['证件', '无犯罪记录', '护照', '签证'],
  ['请假', '休学', '实习', '宿舍入住', '退宿'],
  ['无人机', '无人驾驶', '飞行', '空域', '管制空域', 'UOM', '起飞', '降落', '航拍'],
  ['狂犬疫苗', '狂犬病疫苗', '疫苗接种', '浦南医院', '动物致伤'],
  ['司法援助', '代理服务', '法务合规', '学生案件', '代理学生', '个人司法'],
  ['IT紧急', 'IT Emergency', '仅DPS内部', '不对外', '紧急电话', 'tell outside'],
  ['健康中心', '校医院', '医疗中心', 'Student Health Center', 'Health Wellness Office', '医疗健康'],
  ['心理咨询', '心理支持', '心理咨询电话', '心理热线', 'EAP', 'Lyra', 'MSH EAP'],
  ['保险', 'Insurance', 'GeoBlue', 'Aetna', 'MSH', '就医', '医院', '门诊', '急诊'],
  ['光污染', '光害', '广告屏', '广告牌', '灯箱', '媒体立面墙', '玻璃幕墙', '反光', '刺眼', '强光', '眩光', '夜间照明'],
  ['机场热线', '机场服务', '浦东机场', '虹桥机场', '96990'],
  ['市民投诉', '投诉热线', '12345', '随申码投诉'],
  ['VPN', 'vpn.nyu.edu', 'vpn.shanghai', 'vpn.shnyu', '虚拟专用网'],
  ['曜影', 'SinoUnited', '前滩门诊部', '东育路255号'],
  ['宠物', '养宠', '猫', '狗', '动物入园'],
  ['报告', '会议', '值班', '交接班', '带班']
];

let qaIndex = null;

function qaParagraphs() {
  if (qaIndex?.bank === BANK) return qaIndex.paragraphs;
  const paragraphs = [];
  const sections = new Map();
  for (const item of BANK.items) {
    const terms = new Set([...(item.keywords || []), ...(item.phrasings || [])].map(x => String(x).toLowerCase()));
    for (const sec of ['answer', 'steps', 'special']) {
      (item[sec] || []).forEach((b, i) => {
        const text = String(b && (b.text || b.body) || '').trim();
        if (!text) return;
        paragraphs.push({ itemId: item.id, title: item.title, pointId: `${sec}:${i}`, sec, text,
          matchText: norm(text), matchTitle: norm(item.title), body: String(b.body || text).toLowerCase(), terms });
        if (sec === 'answer' && b.label && b.body) {
          const key = searchPhraseKey(item.title + '的' + b.label);
          if (!sections.has(key)) sections.set(key, []);
          sections.get(key).push(paragraphs.at(-1));
        }
      });
    }
  }
  qaIndex = { bank: BANK, paragraphs, sections };
  return paragraphs;
}

// A fully qualified heading requests the original section, including every
// paragraph under the same heading. Never infer permission from a partial match.
function qaSectionSources(question) {
  if (!question.includes('的')) return null;
  qaParagraphs();
  const matches = qaIndex.sections.get(searchPhraseKey(question));
  if (!matches || matches.some(p => p.itemId !== matches[0].itemId)) return null;
  return matches.map(p => ({ ...p, score: 100, strong: true }));
}

function qaEvidenceKey(e) { return `${e.itemId}/${e.pointId}`; }

const QA_QUERY_FILLER = /的话|这个|那个|这种|请问|一下|一下子|应该|什么|怎么|怎样|如何|哪里|在哪|去哪|哪儿|可以吗|有没有|能不能|怎么办|给谁|找谁|学校的|需要/g;
const QA_ACTION = /找谁|给谁|联系|反映|投诉|怎么办|怎么处理|如何处理|上报|举报/;
const QA_CONDITION = /算不算|是否|能不能|可不可以|需不需要|要不要|什么情况|哪些情况|如果|假如|例外|权限|仅限/;
const QA_LIMIT = /不得|禁止|例外|仅限|不对外|须经|授权|除外/;
const QA_EVENT_FILING = /活动.{0,10}(?:申报|报备|审批|申请)|(?:申报|报备|审批|申请).{0,10}活动/;
const QA_VISITOR_ENTRY = /访客预约|入校预约|预约入校|(?:访客|来宾|校外人员).{0,10}(?:进校|入校).{0,10}(?:预约|登记)|(?:预约|登记).{0,10}(?:访客|来宾).{0,10}(?:进校|入校)/;
const QA_EVENT_CLARIFY = '你是想报名参加活动、确认到校当天怎么进校，还是作为主办方申报活动？如果是报名，请告诉我活动名称。';
const QA_QUALIFIERS = [
  { ask: /例外|特殊|除外|如果|假如|已经|没带|挂失|事后|过期|延毕|失败|不对|不算|不符合|没单|未成年/,
    support: /例外|除外|豁免|不予|不计|不适用|无需|仍可|另行|失效|未.*(?:不得|须|需|不予|无法)|失败|过期|事后|特殊|延毕/ },
  { ask: /谁.{0,6}(?:能|可|批|办|签|管|确认)|哪[些种类]人|权限|授权|代领|审核|审批|签字|范围|凭证|材料|证明/,
    support: /权限|授权|有权|审批|审核|签字|核验|仅限|适用人群|不得|主管|证明|材料|凭证|文件|确认书|登记表|名单/ },
  { ask: /多久|多长|多早|何时|几点|什么时候|有效期|时段|时限|截止|续期|续证|续吗|续办|续签|提前|来得及/,
    support: /时效|有效期|时限|截止|到期|续期|时段|\d\s*(?:个?工作日|小?时|分钟|天|个月|年)|\d{1,2}:\d{2}/ },
  { ask: /多少钱|怎么收费|收费|费用|罚款|多少[张项人次]|最多|最少|第几次|倍率|几倍/,
    support: /收费|报销|费用|免费|罚款|上限|\d\s*(?:元|人|次|张|行|倍)/ }
];

function qaEventPurpose(question) {
  if (!/活动|参会/.test(question) || !/申报|报备|审批|申请|手续|报名|预约|登记|进校|入校|进校园/.test(question)) return '';
  const filing = /主办方|承办方|(?:举办|组织|办一场).{0,10}活动/.test(question);
  const participant = /(?:来校|到校|来学校|来参加|来宾|访客|参加|参会|报名)/.test(question);
  const entry = /(?:预约|登记|怎么|如何|怎样)(?:进校|入校|进校园)|(?:进校|入校)(?:.{0,6}(?:预约|登记))|访客预约/.test(question);
  if (entry) return 'entry';
  if (filing) return 'filing';
  if (participant && /申请|手续|报名/.test(question)) return 'clarify';
  if (QA_EVENT_FILING.test(question)) return 'filing';
  return '';
}

// 双字片段 Jaccard：衡量两句口语问法的用词重合度
function bigramJaccard(a, b) {
  const grams = s => { const out = new Set(); for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2)); return out; };
  const A = grams(a), B = grams(b);
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const g of A) if (B.has(g)) shared++;
  return shared / (A.size + B.size - shared);
}

function qaQueryTerms(question) {
  const parts = String(question).normalize('NFKC').toLowerCase().replace(QA_QUERY_FILLER, ' ')
    .match(/[a-z][a-z0-9.-]{1,}|\d+(?:[:.]\d+)*(?:分钟|小时|天|元|人|名|点)?|[\p{Script=Han}]{2,}/gu) || [];
  const terms = new Set();
  for (const part of parts) {
    if (!/^[\p{Script=Han}]+$/u.test(part)) { terms.add(part); continue; }
    for (let length = 2; length <= 4; length++) {
      for (let i = 0; i + length <= part.length; i++) terms.add(part.slice(i, i + length));
    }
  }
  return [...terms];
}

function qaRelatedTerms(question) {
  const text = question.toLowerCase();
  const terms = new Map();
  const add = (term, boost) => {
    if (!terms.has(term) || terms.get(term) < boost) terms.set(term, boost);
  };
  for (const part of text.match(/[a-z0-9]{2,}|[\p{Script=Han}]{2,}/gu) || []) {
    add(part, 0);
    if (!/^[\p{Script=Han}]+$/u.test(part)) continue;
    for (let length = 2; length <= 3; length++) {
      for (let i = 0; i + length <= part.length; i++) add(part.slice(i, i + length), 0);
    }
  }
  for (const group of QA_RELATED_TERMS) {
    if (group.some(term => text.includes(term.toLowerCase()))) {
      group.forEach(term => add(term.toLowerCase(), 0.7));
    }
  }
  return terms;
}

function qaRelatedScore(paragraph, terms) {
  if (!terms) return 0;
  let score = 0;
  const title = paragraph.title.toLowerCase();
  for (const [term, boost] of terms) {
    const length = term.length;
    if (paragraph.body.includes(term)) score += (length >= 4 ? 1.6 : length === 3 ? 1 : 0.3) + boost;
    if (title.includes(term)) score += length >= 3 ? 0.8 : 0.2;
    if (length >= 3 && paragraph.terms.has(term)) score += 1;
  }
  return score;
}

const QA_FORECAST_PERIOD = /下(?:周[一二三四五六日天末]?|星期[一二三四五六日天]?|月|季度|个?学期|学年)|明(?:年|天|晚)|后天|本周末|本(?:学期|学年)|这(?:个)?学期|半(?:个)?学期|未来(?:[\d零一二三四五六七八九十两]+(?:周|星期|月|天|季度|年|学期))?/u;
const QA_COUNT_QUESTION = /多少\s*(?:[个名位]?\s*(?:人|访客|乘客)|人次|单|趟)|几\s*(?:个人|人次|[人位名单趟]|个(?:访客|乘客))|(?:人数|人次|客流|乘客量|来访量|到访量|访客量|预约量|单量).{0,12}(?:多少|几)|(?:多少|几).{0,8}(?:访客|乘客)|(?:来访|来校|来参观|访客|乘客|到访).{0,10}多少/u;
const QA_ATTENDANCE_QUESTION = /(?:多少|几)\s*(?:名(?!额|单|称|册)|位(?!于|置)|个?\s*(?:校友|来宾|嘉宾|外宾|学生|新生|同学|家长|观众|教职工|员工|报名者|与会者|参与者))/u;
const QA_CAPACITY_TERMS = /最多|至多|上限|限量|限额|限流|配额|名额|容量|可接待|能接待|可容纳|能容纳|可预约|能预约|限\s*(?:多少|几|\d)/u;
const QA_FORECAST_MARKER = /预计|预测|预估|估计/u;
const QA_FORECAST_METRICS = {
  people: /\d[\d.]*\s*[万千百]?\s*(?:人次|人|名|位)|(?:人数|人次|客流量)\s*[:：为]?\s*\d/u,
  orders: /\d[\d.]*\s*[万千百]?\s*单|(?:预约量|单量)\s*[:：为]?\s*\d/u,
  trips: /\d[\d.]*\s*[万千百]?\s*趟/u
};
const QA_AUDIENCE_TERMS = new Map([
  ['校友', '校友'], ['访客', '来宾'], ['来宾', '来宾'], ['嘉宾', '来宾'], ['宾客', '来宾'], ['外宾', '外宾'],
  ['本科新生', '本科新生'], ['研究生新生', '研究生新生'], ['外籍新生', '外籍新生'],
  ['外籍学生', '外籍学生'], ['国际学生', '国际学生'], ['交换生', '交换生'], ['本科生', '本科生'], ['研究生', '研究生'],
  ['新生', '新生'], ['学生', '学生'], ['同学', '学生'], ['家长', '家长'], ['观众', '观众'],
  ['教职员工', '教职工'], ['教职工', '教职工'], ['教师', '教师'], ['员工', '员工'],
  ['报名者', '报名者'], ['与会者', '与会者'], ['参与者', '参与者'], ['乘客', '乘客']
]);
const QA_AUDIENCE_WORD = `(?:${[...QA_AUDIENCE_TERMS.keys()].join('|')})`;
const QA_AUDIENCE_LIST = `${QA_AUDIENCE_WORD}(?:\\s*(?:和|与|及|、)\\s*${QA_AUDIENCE_WORD})*`;
const QA_ASKED_AUDIENCE = new RegExp(`(?:多少|几)\\s*[名位个]?\\s*${QA_AUDIENCE_LIST}`, 'u');
const QA_COUNTED_AUDIENCE = new RegExp(`\\d[\\d.]*\\s*[万千百]?\\s*[名位个]?\\s*${QA_AUDIENCE_LIST}`, 'gu');

function qaForecastAudiences(text) {
  const words = text.match(new RegExp(QA_AUDIENCE_WORD, 'gu')) || [];
  return [...new Set(words.map(word => QA_AUDIENCE_TERMS.get(word)))];
}

function qaAudienceCoversForecast(clause, estimate, audience) {
  if (!audience.length) return true;
  const sameGroups = groups => groups.length === audience.length && audience.every(group => groups.includes(group));
  const counts = estimate.match(QA_COUNTED_AUDIENCE);
  if (counts) return counts.some(count => sameGroups(qaForecastAudiences(count)));
  const stated = qaForecastAudiences(clause);
  if (stated.length) return sameGroups(stated);
  // An unqualified count of arrivals can cover visitors, but not a named subgroup.
  return audience.length === 1 && audience[0] === '来宾' && /到访|来访|来校|入校/u.test(clause);
}

function qaNormalizeForecastTime(text) {
  return String(text).normalize('NFKC').replace(/下个/g, '下').replace(/接下来/g, '未来')
    .replace(/([\d零一二三四五六七八九十两])个(?=星期|月|季度)/gu, '$1');
}

function qaFutureCountRequests(question) {
  const text = qaNormalizeForecastTime(question);
  const period = text.match(QA_FORECAST_PERIOD)?.[0];
  if (!period) return [];
  const clauses = text.split(/[，,。？！?!；;\n]/u);
  const requests = [];
  let currentPeriod = period;
  for (const clause of clauses) {
    const localPeriod = clause.match(QA_FORECAST_PERIOD)?.[0];
    if (localPeriod) currentPeriod = localPeriod;
    const counted = clause.match(QA_ASKED_AUDIENCE)?.[0];
    const estimate = /预测|估算|算出|预计|预估/u.test(clause) && /人数|人次|客流|乘客量|来访量|到访量|访客量|预约量|单量/u.test(clause);
    const asksCount = counted || QA_COUNT_QUESTION.test(clause) || QA_ATTENDANCE_QUESTION.test(clause) || estimate;
    if (!asksCount || QA_CAPACITY_TERMS.test(clause)) continue;
    if (localPeriod || /会|预计|实际|要来|将来|届时/u.test(clause) || clauses.some(part => part.trim() === currentPeriod)) {
      const metric = /(?:多少|几)\s*单|预约量|单量/u.test(clause) ? 'orders'
        : /(?:多少|几)\s*趟/u.test(clause) ? 'trips' : 'people';
      const audience = metric === 'people' ? qaForecastAudiences(counted || clause) : [];
      requests.push({ period: currentPeriod, metric, audience });
    }
  }
  return requests;
}

function qaHasCountForecast(text, {period, metric, audience}) {
  const sentences = qaNormalizeForecastTime(text).split(/[。？！；\n]/u);
  return sentences.some(sentence => {
    let currentPeriod = '';
    return sentence.replace(/(\d),(?=\d)/gu, '$1').split(',').some(clause => {
      currentPeriod = clause.match(QA_FORECAST_PERIOD)?.[0] || currentPeriod;
      const marker = clause.match(QA_FORECAST_MARKER);
      if (!marker || (period !== '未来' && currentPeriod !== period) || QA_CAPACITY_TERMS.test(clause)) return false;
      const estimate = clause.slice(marker.index + marker[0].length);
      return QA_FORECAST_METRICS[metric].test(estimate) && qaAudienceCoversForecast(clause, estimate, audience);
    });
  });
}

const QA_WALLET_RECHARGE = /(?:电子|储值|虚拟)钱包[^。？！；\n]{0,18}(?:充值|充钱)|(?:充值|充钱)[^。？！；\n]{0,18}(?:电子|储值|虚拟)钱包/u;

const QA_FACT_CHECKS = [
  { asks: QA_WALLET_RECHARGE,
    supports: QA_WALLET_RECHARGE },
  { asks: /(?:预测|估算|算出).{0,16}(?:未来|明年|下周|下个月)|(?:未来|明年|下周|下个月).{0,16}(?:预测|估算)/,
    supports: /(?:预测|预计|预估).{0,24}\d|\d.{0,24}(?:预测|预计|预估)/ },
  { asks: /谁(?:还)?需要|哪些人(?:要|需要|必须|不用|可以|不能)|谁要办理/,
    supports: /适用人群|适用对象|办理对象|(?:仅限|只有|全体).{0,12}(?:学生|人员|职工|户籍)/ },
  { asks: /(?:用|借).{0,6}(?:家人|亲属|父母).{0,6}车.{0,12}(?:凭证|证明|材料)/,
    supports: /(?:亲属|父母|家人).{0,14}(?:核验|证明|材料|证件)/ },
  { asks: /(?:给|找|发|提供).{0,5}(?:网址|链接)|(?:网址|链接).{0,6}(?:在哪|是什么|多少)/,
    supports: /https?:\/\//i },
  { asks: /赔偿.{0,6}(?:减多少|减少多少|减几成)/,
    supports: /法院裁量|酌情|幅度.{0,10}(?:确定|认定)|\d\s*(?:%|％|成|倍)/ },
  { asks: /(?:怎么|如何|怎样).{0,6}(?:填|写).{0,4}(?:事由|理由|原因)/,
    supports: /事由|理由|原因|\bmemo\b/i },
  { asks: /(?:住宿|宿舍|寝室).*(?:报销|退款|开(?:电子)?发票|分期(?:付|交)|延期缴费)/u,
    supports: /(?:未带|没带|忘带).{0,30}(?:报销|退款|开(?:电子)?发票|分期付款|延期缴费)/u },
  { asks: /停车场.*电子发票/u,
    supports: /(?:申请|开具|领取|下载).{0,12}电子发票|电子发票.{0,12}(?:申请|开具|下载)/u },
  { asks: /教学楼.*(?:没带|未带|忘带).*(?:登记|缴费|收费)|(?:没带|未带|忘带).*教学楼.*(?:缴费|收费)/u,
    supports: /教学楼.{0,28}(?:未带|没带|忘带).{0,24}(?:缴费|收费)|(?:未带|没带|忘带).{0,24}教学楼.{0,24}(?:缴费|收费)/u },
  { asks: /(?:补办|补卡).*(?:公交卡|交通卡).*(?:抵扣|抵掉|抵消|抵费)|(?:公交卡|交通卡).*(?:抵扣|抵掉|抵消|抵费).*(?:补办|补卡)/u,
    supports: /(?:公交卡|交通卡).{0,24}(?:抵扣|抵用|抵费)|(?:抵扣|抵用|抵费).{0,24}(?:公交卡|交通卡)/u },
  { asks: /(?=.*(?:校园卡|补卡))(?=.*(?:周[六日末]|星期[六日天]|礼拜[六日天]|节假日))(?=.*(?:制好|做好|拿到|拿卡|领卡|领取|出卡|当天|当日))/u,
    supports: /(?:周[六日末]|星期[六日天]|礼拜[六日天]|节假日).{0,24}(?:制卡|领(?:取|卡)|取卡)|(?:制卡|领(?:取|卡)|取卡).{0,24}(?:周[六日末]|星期[六日天]|礼拜[六日天]|节假日)/u },
  { asks: /(?=.*(?:校园卡|补卡))(?=.*(?:室友|他人|别人|同学)的.{0,12}(?:账号|账户))(?=.*(?:申请|补办|补卡))/u,
    supports: /(?:他人|非本人|他本人|本人).{0,15}(?:账号|账户).{0,24}(?:申请|补办|补卡)/u },
  { asks: /(?=.*外露台)(?=.*(?:访客|来客))(?=.*(?:长期|常驻|日常))(?=.*(?:通行|权限|门禁))/u,
    supports: /(?=.*(?:访客|来客))(?=.*(?:长期|常驻|日常))(?=.*(?:通行|权限|门禁))/u },
  { asks: /(?=.*停车证)(?=.*(?:邮寄|快递|寄到|寄给))/u,
    supports: /(?:邮寄|快递|寄到|寄给)/u },
  { asks: /(?=.*(?:宿舍|寝室))(?=.*(?:访客|来客))(?=.*(?:电子签章|电子盖章|电子印章))/u,
    supports: /电子签章|电子盖章|电子印章/u },
  { asks: /校友(?=.*(?:家属|亲友))(?=.*(?:多少|几个|几位|几名|最多))/u,
    supports: /校友.{0,28}(?:限|可带|最多|不超过).{0,16}(?:家属|亲友)/u }
];

function qaRequestedFacts(question) {
  const checks = QA_FACT_CHECKS.filter(rule => rule.asks.test(question)).map(rule => text => rule.supports.test(text));
  checks.unshift(...qaFutureCountRequests(question).map(forecast => text => qaHasCountForecast(text, forecast)));
  return checks;
}

function qaMissingFact(question, evidence) {
  const texts = evidence.filter(e => e.itemId === evidence[0]?.itemId).map(e => e.text);
  if (/班车|接驳车|校车/u.test(question) && /(?:实时|现在|目前|今天|还有).{0,12}(?:空座|余位|剩余座位)|(?:空座|余位|剩余座位).{0,12}(?:实时|多少|还有)/u.test(question)) {
    return '知识库只有已收录的班车资料，无法核对实时剩余座位。请以当前班车服务信息为准。';
  }
  if (qaFutureCountRequests(question).some(forecast => !texts.some(text => qaHasCountForecast(text, forecast)))) {
    return '资料里没有找到这段时间的实际人数或业务量预测。需要核对人数时，也要确认数字对应的是你问的那类人。';
  }
  const payment = question.match(/(?:用|通过|刷)\s*([^，。？！；?]{2,24}?)(?:来)?(?:付款|支付|结算)/u);
  if (payment) {
    const method = norm(payment[1].replace(/^(?:虚构的|所谓的)|(?:这种方式|这个方式)$/gu, ''));
    if (method && !texts.some(text => norm(text).includes(method))) return '资料里没有说明你问的支付方式。';
  }
  const switchTo = question.match(/(?:什么时候|何时|哪天|下周|预计).{0,12}(?:换成|改由|改成)\s*([^，。？！；?]{2,24})/u);
  if (switchTo && !texts.some(text => norm(text).includes(norm(switchTo[1])))) {
    return '资料里没有说明这次人员或规则变更。';
  }
  if (qaRequestedFacts(question).some(check => !texts.some(check))) {
    return texts.length
      ? '找到了相关资料，但段落里还缺少你问到的具体条件。可以把这个条件单独问一次，或打开原文核对。'
      : '资料里没有找到能核对这个条件的段落。可以把这个条件单独问一次。';
  }
  return '';
}

function qaMatchesRequestedFact(question, evidence) {
  const primary = evidence.filter(e => e.itemId === evidence[0]?.itemId);
  const changing = /(?:明年|明天|下周|未来|预计).{0,28}(?:会|将).{0,16}(?:涨|变|换|下雨|直播|赢|升|降)/u;
  if (changing.test(question) && !primary.some(e => /预计|计划|将于|通知/.test(e.text))) return false;
  if (/票价|多少钱|收费多少|费用多少/.test(question) && !primary.some(e => /票价|收费|费用|免费|\d+\s*元/.test(e.text))) return false;
  return true;
}

function qaMissingQueryClause(question, evidence, focused) {
  const { phraseOwners } = buildIndex();
  const parts = (focused?.parts || question.split(/[，,。；;？！?!\n]|另外|顺便问/u)).flatMap(segment => {
    const text = segment.trim();
    if (!text) return [];
    for (const marker of text.matchAll(/还(?:能|可以|要|需|想问)/gu)) {
      const prefix = text.slice(0, marker.index);
      if (phraseOwners.has(searchPhraseKey(prefix))) return [prefix, text.slice(marker.index)];
    }
    return [text];
  });
  if (parts.length < 2) return false;
  const asks = /(?:能|可|要|须|是否|怎么|如何|哪里|哪个|多少|多久|吗|么|几|流程|手续|步骤)/u;
  const additional = parts.slice(1).some(part =>
    /^(?:我|我们|这项|这次)?(?:还|也|同时)?(?:能否|能不能|是否|可不可以|可以|有无).{2,}/u.test(part));
  if (!parts.some(part => phraseOwners.has(searchPhraseKey(part))) &&
      !(focused && parts.filter(part => asks.test(part)).length >= 2) && !additional) return false;
  const primaryId = evidence[0]?.itemId;
  const primary = evidence.filter(e => e.itemId === primaryId);
  return parts.some(part => {
    if (phraseOwners.get(searchPhraseKey(part))?.has(primaryId)) return false;
    if (!asks.test(part)) return false;
    if ((focused?.recording || focused?.scopedRecording) &&
        /^(?:那)?(?:流程|手续|步骤)(?:怎么走|怎么做|是什么|有哪些)(?:吗|呢)?$/u.test(part)) return false;
    if (focused?.supportsClause?.(part, primary)) return false;
    const rule = focused && searchFocusedRule(part);
    if (rule && primary.some(e => rule.rank(e.text, e.title || ''))) return false;
    const requirement = norm(part.replace(/^(?:这项服务|这个|这种情况|那|还|也|同时|是否|能否|是否能|可以|能|要|需要)+/u, '')
      .replace(/(?:吗|么|呢|谢谢)$/u, ''));
    return requirement.length >= 2 && !primary.some(e => (e.matchText || norm(e.text)).includes(requirement));
  });
}

// 名单里同时写「中文名English Name」，口语只会用其中一种，且常把英文名倒过来说。
// 这里从题库原文自动抽取中英对照，再补几个已知别名，查询前统一换成中文名。
const QA_NAME_ALIAS_EXTRA = /*PRIVATE_QA_NAME_ALIAS_EXTRA*/{};
let qaAliasCache = null;
const QA_NAME_STOPWORD = /^(?:经理|主管|老师|专员|助理|主任|负责人|总监|队长|组长|值班|前台|保安|维护|对接人|联系人|顾问|干事|员工|人员)$/u;
function qaNameAliases() {
  if (qaAliasCache && qaAliasCache.bank === BANK) return qaAliasCache.map;
  const map = new Map(Object.entries(QA_NAME_ALIAS_EXTRA));
  const add = (key, cn) => { if (!map.has(key)) map.set(key, cn); };
  for (const item of BANK.items || []) {
    for (const sec of ['answer', 'steps', 'special']) {
      for (const p of item[sec] || []) {
        const text = String((p && p.text) || '');
        for (const m of text.matchAll(/([\u4e00-\u9fa5]{2,4})([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+){1,2})/gu)) {
          const cn = m[1], en = m[2];
          if (QA_NAME_STOPWORD.test(cn)) continue;
          add(en.toLowerCase(), cn);
          const parts = en.split(/\s+/u);
          if (parts.length === 2) add(`${parts[1]} ${parts[0]}`.toLowerCase(), cn);
        }
      }
    }
  }
  qaAliasCache = { bank: BANK, map };
  return map;
}
function qaRoleAliasQuery(text) {
  let out = String(text || '');
  if (!/负责什么|主管什么/u.test(out)) return out;
  for (const [alias, cn] of qaNameAliases()) {
    const body = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/gu, '\\s*');
    if (new RegExp(`(?<![A-Za-z])${body}(?![A-Za-z])`, 'iu').test(out)) {
      if (!out.includes(cn)) out = `${out} ${cn}`;
      break;
    }
  }
  return out;
}

// Keep one person's record and one fact type at a time. The excerpt and its
// citation share the original paragraph ID even when a paragraph is a roster.
const QA_PERSON_EXTRA = /*PRIVATE_QA_PERSON_EXTRA*/{};
const QA_PERSON_CARD = /(?<![\p{Script=Han}])([\p{Script=Han}]{2,4})[ \t]*([A-Z][A-Za-z]+(?:[ \t]+[A-Z][A-Za-z]+){0,2})\s*[（(]([^（）()]+)[）)]/gu;
const QA_PERSON_MAIL = /[\w.+%-]+@[\w.-]+\.[a-z]{2,}/giu;
const QA_PERSON_PHONE = /(?<![A-Za-z0-9])(?:\+?86[-\s]?)?(?:1[3-9]\d{9}|(?:021[-\s]?)?[2-9]\d{7})(?!\d)/gu;
const QA_PERSON_OFFICE = /(?:^|[，,])\s*([A-Z]{1,3}\d{2,4}[A-Z]?)\s*$/u;
const QA_PERSON_FIELDS = [
  ['roles', /岗位职责|工作职责|职责|负责|分管|主管|管什么|管哪些|工作内容|\b(?:responsibilities|responsible for|in charge of|does\s+do)\b/giu],
  ['title', /职位|岗位|职务|头衔|\b(?:title|position|role)\b/giu],
  ['mobile', /手机号码|手机号|手机|\bmobile(?: phone)?\b/giu],
  ['landline', /座机号码|座机|分机|\blandline\b/giu],
  ['phone', /电话号码|电话|\b(?:phone numbers?|telephone)\b/giu],
  ['email', /电子邮件|邮箱|邮件|\b(?:e-?mail)\b/giu],
  ['office', /办公室|办公地点|办公位置|\boffice\b/giu],
  ['contact', /联系方式|联系人|怎么联系|如何联系|联系|\bcontact\b/giu],
];
const QA_PERSON_FILLER = /请问|帮我|帮忙|查一下|查询|问一下|想问|我想|想查|知道|一下|工作|内容|业务|事项|分别|什么|哪些|哪[些块个类]|啥|在哪里|在哪儿|哪里|哪儿|在哪|多少|几号|这个人|他(?:的)?|她(?:的)?|以及|还有|和|与|及|是|谁|哪位|的|呢|啊|呀|吗|谢谢|\b(?:what|who|is|are|does|do|how|can|i|the|of|for|and|please|thank you|find|number|where)\b|[\s，,。.！!？?、：:；;（）()]/giu;

function qaPersonAliasPattern(alias) {
  const body = alias.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&').replace(/\s+/gu, '\\s*');
  return new RegExp(/^[A-Za-z]/u.test(alias) ? '(?<![A-Za-z])' + body + '(?![A-Za-z])' : body, 'iu');
}

let qaPersonCache = null;
function qaPersonIndex() {
  if (qaPersonCache?.bank === BANK) return qaPersonCache;
  const people = new Map();
  const index = qaParagraphs();
  for (const source of index.filter(p => p.itemId === 'FAQ-121' && p.sec === 'answer')) {
    for (const [, cn, en, detail] of source.text.matchAll(QA_PERSON_CARD)) {
      if (!people.has(cn)) people.set(cn, { canonical: cn, aliases: new Set([cn]), facts: new Map() });
      const person = people.get(cn);
      const words = en.split(/\s+/u);
      person.aliases.add(en);
      if (words.length === 2) person.aliases.add(words.slice().reverse().join(' '));
      const phones = [...detail.matchAll(QA_PERSON_PHONE)];
      const emails = [...detail.matchAll(QA_PERSON_MAIL)];
      const office = detail.match(QA_PERSON_OFFICE);
      const phone = phones.map(m => m[0]);
      const mobileNumber = /^(?:\+?86[-\s]?)?1[3-9]\d{9}$/u;
      const contactFields = new Map([
        ['phone', phone],
        ['mobile', phone.filter(value => mobileNumber.test(value))],
        ['landline', phone.filter(value => !mobileNumber.test(value))],
        ['email', emails.map(m => m[0])],
        ['office', office ? [office[1]] : []]
      ]);
      const firstContact = [phones[0], emails[0], office].filter(Boolean).map(match => match.index);
      const title = detail.slice(0, firstContact.length ? Math.min(...firstContact) : detail.length).replace(/[，,\s]+$/u, '');
      contactFields.set('title', title ? [title] : []);
      for (const [field, values] of contactFields) {
        if (!values.length || person.facts.has(field)) continue;
        person.facts.set(field, [{ source, text: values.join(' / ') }]);
      }
    }
  }
  for (const [cn, names] of Object.entries(QA_PERSON_EXTRA)) {
    const person = people.get(cn);
    if (person) for (const alias of names) person.aliases.add(alias);
  }
  const aliases = [...people.values()].flatMap(person =>
    [...person.aliases].map(alias => ({ alias, person, pattern: qaPersonAliasPattern(alias) })));
  aliases.sort((a, b) => b.alias.length - a.alias.length);
  for (const source of index.filter(p => p.itemId === 'FAQ-039')) {
    for (const part of source.text.split(/[。！？；;\r\n]+/u).map(s => s.trim()).filter(Boolean)) {
      const owners = new Set(aliases.filter(({pattern}) => pattern.test(part)).map(({person}) => person));
      if (owners.size !== 1 || part.match(QA_PERSON_MAIL) || part.match(QA_PERSON_PHONE)) continue;
      const person = [...owners][0];
      if (!person.facts.has('roles')) person.facts.set('roles', []);
      person.facts.get('roles').push({ source, text: part });
    }
  }
  qaPersonCache = { bank: BANK, aliases, people };
  return qaPersonCache;
}

function qaPersonRequest(text) {
  const raw = String(text || '').normalize('NFKC').trim();
  if (!raw) return null;
  const { aliases } = qaPersonIndex();
  const first = aliases.find(({pattern}) => pattern.test(raw));
  if (!first) return null;
  const {person} = first;
  const sameName = aliases.some(entry => entry.person !== person
    && entry.alias.toLowerCase() === first.alias.toLowerCase());
  if (sameName) return { clarify: '这个称呼对应多位人员。请给出要查询的全名。' };
  let rest = raw;
  // Remove only the identified person's names. A second person or an extra
  // qualification must not widen the record or be passed to a model.
  for (const alias of aliases.filter(e => e.person === person)) rest = rest.replace(new RegExp(alias.pattern.source, 'giu'), ' ');
  const fields = [];
  for (const [field, pattern] of QA_PERSON_FIELDS) {
    const next = rest.replace(pattern, ' ');
    if (next !== rest) fields.push(field);
    rest = next;
  }
  if (rest.replace(QA_PERSON_FILLER, '').trim()) return fields.length
    ? { person, clarify: '请单独说明要查询哪位人员，以及需要的职责或联系方式。' }
    : { clarify: '资料里没有找到所问的个人字段。可改查这位人员的职责、工作联系方式或办公室。' };
  if (!fields.length) {
    return { person, fields: ['roles','title'].filter(field => person.facts.has(field)) };
  }
  if (fields.includes('contact')) {
    const specific = fields.some(field => ['phone','mobile','landline','email','office'].includes(field));
    const available = ['phone','email'].filter(field => person.facts.has(field));
    if (!specific && !available.length) return { person, clarify: '知识库没有找到该人员的联系方式。' };
    fields.splice(fields.indexOf('contact'), 1, ...(specific ? [] : available));
  }
  return { person, fields };
}

function qaPersonMatch(text) {
  return qaPersonRequest(text)?.person || null;
}

function qaPersonAnswer(question) {
  const request = qaPersonRequest(question);
  if (!request) return null;
  const labels = { roles: '职责', title: '岗位', phone: '电话', mobile: '手机', landline: '座机', email: '邮箱', office: '办公室' };
  const { person, fields = [], clarify } = request;
  if (clarify) return { state: 'need', evidence: [], clarify };
  const missing = fields.filter(field => !person.facts.has(field));
  if (!fields.length || missing.length) {
    const name = missing.map(field => labels[field]).join('、') || '职责';
    return { state: 'need', evidence: [], clarify: '知识库没有找到该人员的' + name + '记录。' };
  }
  const sources = new Map();
  for (const field of fields) {
    for (const {source, text} of person.facts.get(field)) {
      const key = qaEvidenceKey(source);
      if (!sources.has(key)) {
        const {itemId, pointId, title} = source;
        sources.set(key, { itemId, pointId, title, text: '', score: 100, strong: true });
      }
      const entry = sources.get(key);
      const line = field === 'roles' ? text : person.canonical + ' · ' + labels[field] + '：' + text;
      entry.text = [entry.text, line].filter(Boolean).join('\n');
    }
  }
  return qaExcerpt([...sources.values()]);
}

function qaScopedLink(question) {
  if (!/网址|链接|线上入口|登录入口/u.test(question)) return null;
  if (/校友/u.test(question) && /福利|入校|预约/u.test(question)) {
    return { title: /校友.{0,8}入校/u, label: /校友福利|校友登记/u };
  }
  if (/访客/u.test(question) && /预约|系统/u.test(question) && !/校友|大型活动/u.test(question)) {
    return { title: /访客预约.{0,8}系统/u, label: /访客(?:申请|系统).{0,5}(?:网址|链接)/u };
  }
  if (/制卡/u.test(question) && /照片|card exchange/iu.test(question)) {
    return { title: /card exchange.{0,8}制卡系统/iu, label: /照片上传/u };
  }
  if (/Lenel/iu.test(question)) {
    return { title: /^Lenel.{0,10}登录/iu, label: /登录入口网址/u };
  }
  if (/记名卡/u.test(question) && /发卡/u.test(question)) {
    return { title: /校园卡.{0,18}(?:平台|系统)|一卡通/iu, label: /网址[123]|记名卡.{0,8}网址/u };
  }
  return null;
}

function qaScopedLinkSources(question) {
  const request = qaScopedLink(question);
  if (!request) return null;
  const rows = [];
  for (const item of BANK.items) {
    if (!request.title.test(item.title)) continue;
    for (const link of knowledgeLinks(item)) {
      if (!request.label.test(link.context || link.t)) continue;
      const text = `${linkLabel(link)}：${link.u}`;
      const pointId = link.pointId;
      const entry = rows.find(row => row.itemId === item.id && row.pointId === pointId);
      if (entry) { entry.text += '\n' + text; continue; }
      rows.push({ itemId: item.id, title: item.title, pointId, text, score: 100, strong: true });
    }
  }
  return rows.slice(0, QA_CFG.maxEvidence);
}

function qaExactTitleSources(owner) {
  if (!owner) return null;
  const requestedContact = /(?:电话|联系方式)$/u.test(owner.item.title);
  const sameEntry = qaParagraphs().filter(p => p.itemId === owner.item.id);
  const primary = requestedContact
    ? sameEntry.filter(p => /[^\s]+@[^\s]+|\d[\d -]{3,}\d/u.test(p.text))
    : sameEntry;
  return primary.slice(0, QA_CFG.maxEvidence).map(p => ({ ...p, score: 100, strong: true }));
}

// Safety-sensitive instructions require all reviewed sections, in source order.
const AED_REQUIRED_SECTIONS = [
  ['answer', /使用场景.{0,32}心脏骤停.{0,18}无反应.{0,12}无正常呼吸/u],
  ['steps', /环境安全.{0,38}无意识.{0,12}无正常呼吸/u],
  ['steps', /AED.{0,16}开机.{0,22}语音/iu],
  ['steps', /粘贴电极片.{0,23}(?:分析|判断)/u],
  ['steps', /提示电击.{0,28}无人接触.{0,30}心肺复苏/u],
  ['steps', /急救结束.{0,35}登记AED使用记录/iu],
  ['special', /正常呼吸.{0,28}禁止使用AED/iu],
  ['special', /潮湿.{0,45}干燥.{0,20}触电/u]
];

function qaProcedureSources(procedure) {
  const item = procedure.doc?.item;
  if (!item) return [];
  const passages = qaParagraphs().filter(p => p.itemId === item.id);
  const steps = passages.filter(p => p.sec === 'steps');
  if (!procedure.aed) return steps;
  const required = AED_REQUIRED_SECTIONS.map(([section, matches]) =>
    passages.find(p => p.sec === section && matches.test(p.text)));
  if (required.some(p => !p)) return [];
  const positions = required.filter(p => p.sec === 'steps').map(p => steps.indexOf(p));
  if (positions.some((position, index) => index > 0 && position <= positions[index - 1])) return [];
  return [required[0], ...steps, ...passages.filter(p => p.sec === 'special')];
}

function qaProcedureResult(procedure, evidence) {
  if (!evidence.length) {
    return {state: 'need', evidence, clarify: procedure.aed
      ? '知识库缺少完整的 AED 操作依据。如遇现场急症，请立即拨打 120，听从急救调度员和设备语音指引。'
      : '这个条目暂未列出可核对的操作步骤。可输入条目标题查看现有内容。'};
  }
  const steps = evidence.filter(p => p.sec === 'steps').map((p, i) => (i + 1) + '．' + p.text);
  if (!procedure.aed) return qaExcerpt(evidence, ['**知识库原文步骤**', ...steps].join('\n'));
  return qaExcerpt(evidence, [
    '如遇现场急症，立即拨打 120，听从急救调度员和设备语音指引。',
    evidence[0].text, '**操作步骤**', ...steps, '**注意事项**',
    ...evidence.filter(p => p.sec === 'special').map(p => p.text)
  ].join('\n'));
}

function qaExcerpt(evidence, answer = evidence.map(p => p.text).join('\n')) {
  return { state: 'grounded', evidence, localOnly: true, answer, citations: evidence.map(qaEvidenceKey) };
}

function qaEvidenceFragment({ itemId, pointId, title, score = 100, strong = true }, text) {
  return { itemId, pointId, title, score, strong, text };
}

function qaPhoneSources(query) {
  const phone = searchPhoneKey(query);
  if (!phone) return null;
  const people = [...qaPersonIndex().people.values()].filter(person =>
    person.facts.get('phone')?.some(({text}) => searchTextHasPhone(text, phone)));
  if (people.length) {
    const matches = new Map();
    for (const person of people) {
      for (const {source, text} of person.facts.get('phone')) {
        if (!searchTextHasPhone(text, phone)) continue;
        const key = qaEvidenceKey(source);
        const line = person.canonical + ' · 匹配号码：' + phone;
        const previous = matches.get(key);
        matches.set(key, qaEvidenceFragment(source, previous ? previous.text + '\n' + line : line));
      }
    }
    return [...matches.values()].slice(0, QA_CFG.maxEvidence);
  }
  return qaParagraphs().filter(p => searchTextHasPhone(p.text, phone)).slice(0, QA_CFG.maxEvidence)
    .map(p => qaEvidenceFragment(p, p.title + ' · 匹配号码：' + phone));
}

function qaUnverifiedQualifier(question) {
  if (/aed|除颤(?:仪|器)/iu.test(question) && /使用|怎么用|操作|电击/u.test(question)
    && (/婴儿|婴幼儿|儿童|起搏器|清醒|正常呼吸|跳过.{0,8}分析/u.test(question)
      || (/校外|外校/u.test(question) && !/报告|上报|登记|报备/u.test(question)))) {
    return '这类具体情况需要由急救调度员核对。知识库不能据此确认可以电击。如遇现场急症，请立即拨打 120，并遵从设备语音指引。';
  }
  if (searchReviewedEnglishWithExtra(question)) {
    return '资料可以核对其中一项，请把附加条件分开提问。';
  }
  if (/(?:校园卡|学生卡).{0,8}(?:补办|补卡)|补办.{0,8}(?:校园卡|学生卡)/u.test(question)
    && /(?:证件|材料).{0,5}(?:核对|核验|审核)/u.test(question)
    && /多久|几天|多长时间|几个工作日/u.test(question)) {
    return '资料中的制卡时效无法用来确认补卡材料核验要多久。';
  }
  const mailbox = /(?:非学校|非校园|校外|个人|私人|任意|外部).{0,4}(?:邮箱|邮件)|non[- ]?(?:school|university) (?:email|mail)|personal (?:email|mail)/iu;
  if (mailbox.test(question) && /登录|注册|认证|提交|上传|login|sign in/iu.test(question)) {
    return '资料里有相关业务入口，但还无法确认你问的邮箱能否用于登录或提交。';
  }
  if (/访客.{0,12}(?:预约|登记)|(?:预约|登记).{0,12}访客/u.test(question) &&
      /企业微信/u.test(question) && /登录|注册|认证/u.test(question)) {
    return '现有资料未说明访客系统是否支持用企业微信账号登录。';
  }
  if (/监控|摄像头|摄像机/u.test(question) && /实时|当前|现在|此刻|今天.{0,8}时点/u.test(question) &&
      /在线|离线|掉线|运行状态/u.test(question)) {
    return '知识库无法核对监控设备的实时状态。';
  }
  if (/校外.{0,8}小区|非校内.{0,8}小区|其他小区|外部小区/u.test(question) &&
      /访客|来客|门禁/u.test(question)) {
    return '资料里的访客与门禁规则适用于所列校园场所，无法核对该小区的安排。';
  }
  if (/宿舍|寝室|住宿楼/u.test(question) && /访客|客人|来客/u.test(question)
    && /(?:借|借用|刷).{0,8}(?:住户|别人|他人|室友)的?(?:校园卡|门禁卡|卡)/u.test(question)) {
    return '宿舍访客陪同条款无法用来确认能否借用他人的卡。';
  }
  const dormDeparture = /宿舍|寝室|住宿楼/u.test(question) && /访客|来客|朋友|做客/u.test(question) &&
    /走|结束时间|离开|离场/u.test(question);
  if (dormDeparture && /外校|非本校|(?:隔壁|别的|其他|另一所)学校/u.test(question)) {
    return '资料中的访客离场时间适用于本校宿舍。请查所问学校的宿舍访客规定。';
  }
  if (dormDeparture && /跨年夜|节假日|春节|寒暑假|假期|周末/u.test(question) && /例外|延时|延长|延期|延迟/u.test(question)) {
    return '资料列出了宿舍访客的常规离场时间，但未说明所问日期是否有延时例外。';
  }
  const photo = /照片|相片|图片|图像/u;
  const sharedComputer = /(?:公共|公用|共享|共用)(?:的)?(?:电脑|计算机)/u;
  const photoFileAction = /保存|存储|留存|下载|拷贝|复制|上传|提交/u;
  if (sharedComputer.test(question) && photo.test(question) && photoFileAction.test(question)) {
    return '资料里没有说明能否在公共电脑上保存这些照片，或使用那里已有的照片。';
  }
  if (/班车|接驳车|校车/u.test(question) && /实时.{0,12}(?:座|余位)|空座|余位|剩余座位|还(?:有|能|剩).{0,8}(?:座|坐)|满(?:员|座|了)(?:吗|么|没有|没)?$/u.test(question)) {
    return '知识库无法核对实时余座。请查当前班车服务信息。';
  }
  return '';
}


const QA_INTENTS = /*PRIVATE_QA_INTENTS*/{};

function qaReviewedTemplateMatches(key, parts) {
  // Keep each possible offset once. A template must consume the whole question.
  let offsets = new Set([0]);
  for (const alternatives of parts) {
    const next = new Set();
    for (const offset of offsets) {
      for (const text of alternatives) {
        if (key.startsWith(text, offset)) next.add(offset + text.length);
      }
    }
    if (!next.size) return false;
    offsets = next;
  }
  return offsets.has(key.length);
}

function qaReviewedDestination(question) {
  const key = searchPhraseKey(question);
  const exact = QA_INTENT_QUERIES.get(key);
  if (exact !== undefined || !QA_INTENTS.templates?.length || key.length > 180) return exact;
  // Remove courtesy words only at the edges. Keep place, timing and actor modifiers.
  const plain = key
    .replace(/^(?:(?:麻烦(?:请)?(?:帮我)?|能帮我|请帮我)(?:确认|核对|查|问)(?:一下|下)?)/u, '')
    .replace(/谢谢您$/u, '');
  if (plain !== key && QA_INTENT_QUERIES.has(plain)) return QA_INTENT_QUERIES.get(plain);
  let match;
  for (const {parts, destination} of QA_INTENTS.templates) {
    if (!qaReviewedTemplateMatches(plain, parts)) continue;
    if (match !== undefined && match !== destination) return '这句话对应多个业务场景，请补充适用对象或要查的事项。';
    match = destination;
  }
  return match;
}

function qaReviewedIntent(question) {
  if (!QA_INTENT_QUERIES.size) return null;
  const match = qaReviewedDestination(question);
  if (typeof match === 'string') return {clarify: match};
  if (match !== undefined) return {rule: QA_INTENTS.rules[match]};
  const raw = String(question);
  for (const separator of raw.matchAll(/[，,；;。？！?!\n]|另外|顺便问|同时想问|还(?=能|可|要|想)|以及/gu)) {
    const extra = raw.slice(separator.index + separator[0].length).trim();
    if (!extra) continue;
    const first = qaReviewedDestination(raw.slice(0, separator.index));
    if (typeof first === 'string') return {clarify: first};
    if (first !== undefined) return {clarify: '已有资料可以核对前一项。请把额外问到的条件单独提问。'};
  }
  // Quotas depend on who books and where. An unrecognised modifier cannot
  // be answered from the default daily limit, even if it ranks first.
  const key = searchPhraseKey(raw);
  if (/访客/u.test(key) && /限额|名额|限量|配额|额度|人数上限|人数限制|数量上限|数量限制|人数限额|预约上限|访客上限|还能约|还能预约|还剩.{0,5}单|还可预约/u.test(key)) {
    if (/还剩|剩余|还有|余量|余下|用完|剩多少|剩几|实时|还能约|还能预约|还可预约/u.test(key)) {
      return {clarify: '知识库只列出常规预约限额。剩余名额请在访客预约系统中核对。'};
    }
    if (/宿舍|寝室|璟耀/u.test(key)) {
      return {clarify: '请说明来访人是校外访客、本校其他楼住户还是同楼住户，以及是白天短访还是夜间来访。'};
    }
    if (!groupVisitSplitRule(raw)) {
      return {clarify: '现有访客限额依据无法确认所问的附加条件。请说明预约人身份、地点和具体限制。'};
    }
  }
  return null;
}

const QA_INTENT_QUERIES = new Map();
for (const {forms, destination} of QA_INTENTS.batches ?? []) {
  for (const form of forms) {
    const variants = form.reduce((prefixes, part) =>
      prefixes.flatMap(prefix => part.map(word => prefix + word)), ['']);
    for (const phrase of variants) QA_INTENT_QUERIES.set(searchPhraseKey(phrase), destination);
  }
}

function qaReviewedSources(rule) {
  const entry = qaParagraphs().filter(p => p.itemId === rule.itemId);
  const sources = rule.required.map(ref =>
    entry.find(p => p.pointId === ref.pointId && p.text === ref.sourceText));
  return sources.every(Boolean) ? sources.map(p => ({...p, score: 100, strong: true})) : [];
}

function qaReviewedAnswer(match) {
  if (match.clarify) return {state: 'need', evidence: [], clarify: match.clarify};
  const sources = qaReviewedSources(match.rule);
  if (!sources.length) {
    return {state: 'need', evidence: [], clarify: '这条规则的原文已更新或缺少必要段落，请核对原文。'};
  }
  let step = 0;
  const answer = match.rule.required.map((ref, index) => {
    const text = ref.quote ?? sources[index].text;
    if (sources[index].sec !== 'steps') return text;
    step++;
    return step + '．' + text;
  }).join('\n');
  return qaExcerpt(sources, answer);
}

// The order and text of this plan are bound to the verified embedded bank.
// An imported bank must never inherit these mappings merely by reusing IDs.
const QA_PHRASE_PLAN = /*PRIVATE_QA_PHRASE_PLAN*/{};
const QA_SCOPE_PROMPTS = {
  loss: '资料要求丢卡后立即挂失，未列出不报失的具体处罚。请尽快通过校园卡服务渠道办理挂失。',
  device: '现有条款列出录像使用要求，未说明能否移动摄像设备。请向设备管理部门核实。',
  internal: '这项内容涉及内部系统或受限信息。请通过部门授权渠道向系统负责人核实。',
  private: '该值班联系方式不对外提供。请使用对外服务渠道。',
  place: '请确认是前滩校园还是璟耀宿舍，两处登记要求不同。',
  insurance: '请说明使用哪种保险，以及是日常门诊还是紧急就医。紧急情况请立即呼叫当地急救服务。',
  emergency: '紧急情况请立即拨打 120。资料未列出完整的调度问答流程，请遵循接线员指示。',
  proof: '请说明需要的是无犯罪记录证明还是其他背景调查材料。',
  scene: '请说明发生了什么、所在地点及是否有人受伤。遇到紧急危险请先联系紧急救援。',
  detail: '资料未列出这项操作的具体步骤，请向对应业务负责人核实。',
  missing: '现有资料没有可核对的培训材料地址，请向培训负责人核实。',
  role: '请说明是本人取卡还是工作人员存卡。',
  card: '请说明是本人丢失校园卡，还是捡到了别人的卡。',
  lost: '请说明捡到的物品种类。校园卡、充电宝和一般失物的处理要求不同。',
  system: '请说明系统名称和要完成的操作，请勿提供账号密码。',
  printer: '请说明是业务报表打印不全，还是其他打印故障。',
  facility: '请说明报修事项。现有条款没有完整的工单填报步骤。',
  education: '请说明需要填写学历的业务或表单名称。',
  duty: '请说明要联系的业务，例如宿舍、活动或校园卡。',
  login: '请说明登录方式和报错内容，请勿提供个人凭据。',
  hukou: '请确认是新生户口迁入、毕业迁出，还是毕业后在沪落户。',
  id: '请说明是集体户口迁入后换证，还是其他身份证业务。',
  photo: '现有资料未明确照片尺寸、格式等细则，请以制卡上传页面要求为准。',
  report: '资料未列出完整的个案处理流程。请通过学校正式支持渠道咨询，无需在这里提供个案信息。',
  safety: '如有现实危险，请先撤离到安全地点并求助。请说明需要核对哪类应急支持。',
  front: '请说明需要联系哪一处前台或岗亭。',
  police: '请说明地点和事项，例如校区治安、宿舍治安或户籍办理。紧急情况请立即报警。',
  contact: '请通过部门授权通讯录核对具体联系人及可公开的号码。',
  definition: '资料列出了拾得后的返还义务，未给出独立的法律定义。',
  noise: '请说明噪声来源、地点和时段。资料没有给出统一分贝阈值。',
  training: '请说明是哪项业务的培训。',
  parking: '请说明停车场名称及停车时长。',
  post: '请说明要联系的校门或楼栋。',
  office: '请说明要找的办公地点或具体业务，现有条目不足以确认。',
  hotline: '请说明需要校园安全、医疗还是心理支持热线。',
  admission: '请说明是本科招生、研究生招生还是参观接待。',
  hr: '请说明人事业务类型，现有条目没有统一的对外咨询电话。',
  dept: '请先确认所属部门，并通过内部值班渠道核对通讯安排。',
  identity: '请确认邀请人的身份以及是亲友个人来访还是有组织的团体参观。'
};

function qaPhraseKey(text) {
  return String(text).normalize('NFKC').toLowerCase().trim()
    .replace(/^(?:你好[, ]*|请问[, ]*|麻烦问一下[, ]*|(?:我)?想问(?:一下|下)?[, ]*|请帮我查(?:一下|下)[, ]*)+/u, '')
    .replace(/[?。!\s]*(?:谢谢您?)?[?。!\s]*$/u, '').replace(/\s+/gu, '');
}
let qaPhraseCache;
function qaMappedPhrase(question) {
  if (!DEFAULT_BANK) return null;
  if (qaPhraseCache?.bank !== BANK) {
    const entries = new Map();
    for (const item of DEFAULT_BANK.items) {
      for (const [i, spec] of Object.entries(QA_PHRASE_PLAN[item.id] || {})) {
        const key = qaPhraseKey(item.phrasings[i]);
        if (entries.has(key)) throw new Error('审核问法归属重复');
        entries.set(key, {item, spec, i});
      }
    }
    qaPhraseCache = {bank: BANK, entries};
  }
  const key = qaPhraseKey(question);
  const alternate = value => value.replace(/寝室/gu,'宿舍');
  const lookup = value => qaPhraseCache.entries.get(value) || qaPhraseCache.entries.get(alternate(value));
  const row = lookup(key);
  if (!row) {
    // Extra qualifiers must not turn a fixed question into blanket approval.
    const part = key.split(/[,;。?!]|另外|顺便问|同时想问|以及/u, 1)[0];
    if (part !== key && lookup(part)) {
      return {state:'need', localOnly:true, evidence:[], clarify:'资料只支持核对原问题。请把附加条件单独提问。'};
    }
    return null;
  }
  const {item, spec, i} = row;
  const active = itemById(item.id);
  if (active?.title !== item.title || active.phrasings?.[i] !== item.phrasings[i]) return null;
  const need = clarify => ({state:'need', evidence:[], clarify, localOnly:true,
    referral: ['internal','private','contact'].includes(spec)});
  if (typeof spec === 'string') return need(QA_SCOPE_PROMPTS[spec] || '请补充适用条件。');
  const sources = [], lines = [];
  let step = 0;
  for (const target of spec) {
    const [pointId, start, end] = Array.isArray(target) ? target : [target];
    const [sec, idx] = pointId.split(':');
    const text = item[sec]?.[idx]?.text?.trim();
    const source = qaParagraphs().find(p => p.itemId === item.id && p.pointId === pointId);
    if (!text || active[sec]?.[idx]?.text?.trim() !== text || source?.text !== text) return need('必要出处缺失或已变更，请核对原文。');
    const quote = start === undefined ? text : Array.from(text).slice(start, end).join('');
    if (!quote) return need('原文摘录不完整，请核对出处。');
    sources.push(start === undefined ? {...source, score:100, strong:true} : qaEvidenceFragment(source, quote));
    lines.push(sec === 'steps' ? (++step) + '．' + quote : quote);
  }
  return qaExcerpt(sources, lines.join('\n'));
}

function qaRestrictedSection(sources) {
  return sources.some(p => /密码[：:]|用户名[：:]|授权码|\bPIN\s*\d|不对外|不可提供|(?:\d+\.){3}\d+|仅限DPS|工作人员[：:]/iu.test(p.text));
}

// Reuse only an unambiguous original title. Aliases are bound to an ID and
// verified against the installed title, never matched as free substrings.
const QA_TOPIC_ALIASES = new Map([
  ['校友入校','FAQ-003'],['医疗转运','FAQ-005'],['校园卡失效排查','FAQ-006'],
  ['校园班车','FAQ-012'],['物品出门单','FAQ-015'],['校园禁烟','FAQ-021'],
  ['代刷门禁卡','FAQ-031'],['吊顶漏水','FAQ-036'],['兵役登记','FAQ-037'],
  ['媒体采访预约','FAQ-043'],['大型活动专用日历','FAQ-046'],['实验室安全','FAQ-058'],
  ['失物招领','OPS-08'],['宿舍监控调阅','OPS-20'],['户政支持','OPS-31'],
  ['宿舍噪音','FAQ-079'],['校园小动物','FAQ-083'],['光污染投诉','FAQ-101'],
  ['实验室危险废物','FAQ-102']
]);
function qaTopicRequest(question) {
  if (!BANK?.items?.length) return null;
  const key = searchPhraseKey(question);
  const {titles,phraseOwners} = buildIndex();
  if (titles.has(key) || phraseOwners.has(key)) return null;
  const prefix = /^(?:麻烦介绍一下|我想了解一下|能不能讲讲|讲讲|说说|帮忙介绍一下|给我讲讲|想知道)/u;
  const suffix = /(?:是怎么规定的|有哪些规定|具体规定|怎么规定的|是什么|是啥|的规定|的相关要求|有哪些要求|有哪些注意事项|呢)$/u;
  const match = input => {
    const plain = input.replace(prefix,'');
    const stem = titles.has(plain) ? plain : plain.replace(suffix,'');
    if (stem!==input && titles.has(stem)) return titles.get(stem);
    if (phraseOwners.has(stem)) return null;
    const id = QA_TOPIC_ALIASES.get(stem);
    const found = id && itemById(id);
    if (!found || !searchPhraseKey(found.title).startsWith(stem)) return null;
    return titles.get(searchPhraseKey(found.title));
  };
  const extra = String(question).split(/另外|顺便问|同时想问|以及|能否免|可以免/u)[0];
  const separated = searchPhraseKey(extra);
  const owner = match(key);
  const need = clarify=>({state:'need',localOnly:true,evidence:[],clarify});
  if (!owner) {
    if (separated !== key && (match(separated) || titles.get(separated))) {
      return need('请把额外条件单独提问，条目概览不能确认例外情形。');
    }
    return null;
  }
  // A real title cannot re-enter this route. Retain the existing scoped
  // title logic and block broad sensitive excerpts on new aliases.
  const title = owner.item.title;
  const answer = qaDecide(title,qaEvidence(title));
  if (!answer.localOnly || !answer.answer || qaRestrictedSection(answer.evidence)
      || !answer.citations?.[0]?.startsWith(owner.item.id+'/')) {
    return need('请说明要查的具体事项。涉及内部资料时，请通过部门授权渠道核实。');
  }
  return answer;
}
function qaEvidence(question, rewrittenTerms = []) {
  const handbook = qaHandbookDecision(question);
  if (handbook) return handbook.evidence;
  const section = qaSectionSources(question);
  if (section) return qaRestrictedSection(section) ? [] : section;
  const mapped = qaMappedPhrase(question);
  if (mapped) return mapped.evidence;
  const topic = qaTopicRequest(question);
  if (topic) return topic.evidence;
  const original = searchSourceRequest(question);
  if (original) {
    const passage = original.doc && qaParagraphs().find(p => p.itemId === original.doc.item.id && p.pointId === 'answer:0');
    return passage ? [{...passage, score: 100, strong: true}] : [];
  }
  const reviewed = qaReviewedIntent(question);
  if (reviewed) return reviewed.rule ? qaReviewedSources(reviewed.rule) : [];
  const normalized = searchQueryText(question);
  const procedure = searchProcedureRequest(normalized);
  if (procedure) return qaProcedureSources(procedure);
  const owner = searchTitleOwner(normalized);
  const overview = owner && searchFocusedRule(owner.item.title);
  const direct = qaPhoneSources(normalized) ?? (overview?.overview ? null : qaExactTitleSources(owner));
  if (direct) return direct;
  const person = qaPersonAnswer(normalized);
  if (person) return person.evidence;
  const links = qaScopedLinkSources(normalized);
  if (links) return links;
  const purpose = qaEventPurpose(normalized);
  if (purpose === 'clarify') return [];
  const query = qaRoleAliasQuery(normalized);
  const requirement = purpose === 'filing' ? QA_EVENT_FILING : purpose === 'entry' ? QA_VISITOR_ENTRY : null;
  const focused = owner ? overview : searchFocusedRule(query);
  const explicitId = BANK.items.find(item => query.toLowerCase().split(/[^a-z0-9_-]+/).includes(item.id.toLowerCase()))?.id;
  const onlyId = explicitId && query.toLowerCase() === explicitId.toLowerCase();
  const terms = qaQueryTerms(explicitId ? query.toLowerCase().replace(explicitId.toLowerCase(), '') : query);
  if (!terms.length && !onlyId) return [];
  const aliases = [
    ...searchAliases(query),
    ...(purpose === 'filing' ? ['活动申报', '活动申请'] : purpose === 'entry' ? ['访客预约'] : [])
  ];
  const relatedTerms = !aliases.length && !onlyId ? qaRelatedTerms(query) : null;
  const primary = searchRun(query, 'fwd', aliases);
  const reverse = searchRun(query, 'rev', aliases);
  const candidateRanks = new Map();
  for (const rows of [primary, reverse]) {
    rows.slice(0, 10).forEach(({item}, rank) => {
      candidateRanks.set(item.id, (candidateRanks.get(item.id) || 0) + 2 / (rank + 2));
    });
  }
  const normalizedTerms = terms.map(norm).filter(Boolean);
  // 字面覆盖信号：查询里有多少字被本段命中。只有双字词的短问法（“犬伤处置门诊电话”）
  // 拿不到 ≥3 字的长词命中，旧的 strong 判据会把它们判成资料不足，这里补一条覆盖判据。
  const baseQuery = norm(String(query).normalize('NFKC').replace(QA_QUERY_FILLER, ' '));
  const termPos = new Map();
  for (const token of normalizedTerms) {
    const pos = [];
    let from = 0, at;
    while ((at = baseQuery.indexOf(token, from)) >= 0) { pos.push(at); from = at + 1; }
    if (pos.length) termPos.set(token, pos);
  }
  const HAN_CHAR = /[\p{Script=Han}]/u;
  // 人工问法命中：题库为每条写了口语问法，这就是人工确认过的“用户会这么问 → 该条”。
  // 用它作为段落级强证据的来源，避免条目已召回、却因正文用词不同被判资料不足。
  const itemById = new Map(BANK.items.map(item => [item.id, item]));
  const rawQuery = searchPhraseKey(query);
  const shared = !focused && !explicitId ? searchSharedPhrase(query) : null;
  const exactOwners = !focused && !explicitId ? buildIndex().phraseOwners.get(rawQuery) : null;
  const preferred = shared?.primary || (exactOwners?.size === 1 ? [...exactOwners][0] : null);
  const phraseCache = new Map();
  const phraseHit = itemId => {
    if (phraseCache.has(itemId)) return phraseCache.get(itemId);
    const item = itemById.get(itemId);
    let best = 0;
    for (const ph of (item && item.phrasings) || []) {
      const pn = searchPhraseKey(ph);
      if (!pn) continue;
      if (pn === rawQuery) { best = 1; break; }
      if (pn.includes(rawQuery) || rawQuery.includes(pn)) continue;
      if (pn.length >= 2 && rawQuery.length >= 2) best = Math.max(best, bigramJaccard(rawQuery, pn) * 0.95);
    }
    phraseCache.set(itemId, best);
    return best;
  };
  const canonical = aliases.map(alias => alias.split(/\s+/).map(norm));
  const rewrites = rewrittenTerms.map(norm).filter(term => term.length >= 2);
  const { df, N } = buildIndex();
  const action = QA_ACTION.test(query);
  const scored = [];
  for (const paragraph of qaParagraphs()) {
    const { itemId, matchText, matchTitle } = paragraph;
    if (owner && itemId !== owner.item.id) continue;
    if (explicitId && itemId !== explicitId) continue;
    if (preferred && itemId !== preferred) continue;
    if (requirement && !paragraph.text.split(/[。！？；\n]/).some(sentence => requirement.test(sentence))) continue;
    const focusRank = focused ? focused.rank(paragraph.text, paragraph.title) : 0;
    if (focused && !focusRank) continue;
    let direct = 0;
    let longHit = false;
    const hitChars = new Set();
    const matching = [];
    for (const token of normalizedTerms) {
      const inText = matchText.includes(token), inTitle = matchTitle.includes(token);
      if (!inText && !inTitle) continue;
      const rarity = Math.log((N + 1) / ((df.get(token.slice(0, 2)) || 1) + 1));
      const weight = token.length === 2 ? 0.18 : token.length === 3 ? 0.55 : 0.95;
      matching.push({ token, strength: weight * (1 + 0.16 * rarity) * (inText ? 1 : 0.65) });
      if (token.length >= 3) longHit = true;
      for (const at of termPos.get(token) || []) for (let k = 0; k < token.length; k++) hitChars.add(at + k);
    }
    matching.sort((a, b) => b.strength - a.strength);
    const covered = [];
    for (const { token, strength } of matching) {
      if (covered.some(t => t.includes(token))) continue;
      direct += strength;
      covered.push(token);
    }
    const aliasTitle = canonical.some(words => words.every(word => matchTitle.includes(word)));
    const aliasText = canonical.some(words => words.every(word => matchText.includes(word)));
    const rewriteHit = rewrites.some(term => matchTitle.includes(term) || matchText.includes(term));
    const relatedScore = qaRelatedScore(paragraph, relatedTerms);
    if (!direct && !aliasTitle && !aliasText && !rewriteHit && !onlyId && !relatedScore && !focusRank) continue;
    const rank = candidateRanks.get(itemId) || 0;
    let hanHit = 0;
    for (const i of hitChars) if (HAN_CHAR.test(baseQuery[i] || '')) hanHit++;
    const coverage = baseQuery.length ? hanHit / baseQuery.length : 0;
    const phrasing = phraseHit(itemId);
    const bodyMatch = normalizedTerms.some(term => matchText.includes(term));
    const lexicalStrong = Boolean(onlyId || focusRank || ((phrasing !== 1 || bodyMatch)
      && (aliasTitle || aliasText || (longHit && direct >= 1.4 && rank >= 0.7)
        || (hanHit >= 4 && coverage >= 0.75 && rank >= 0.7))));
    // Approximate phrasings help retrieve an entry. Strong evidence requires an
    // exact reviewed query and an actual match in the paragraph body.
    const phraseStrong = phrasing === 1 && rank >= 0.7 && bodyMatch;
    const strong = lexicalStrong || phraseStrong;
    const actionBonus = action && /联系|登记|转办|转交|上报|反馈|处理|办公室|邮箱/.test(paragraph.text) ? 0.55 : 0;
    // 命中人工问法即视为强证据，同时抬分：这段正文用的词可能和问法不同，字面分本身会偏低
    const lexicalScore = direct + (aliasTitle ? 3.2 : 0) + (aliasText ? 2.6 : 0) + (rewriteHit ? 1.45 : 0)
      + ((direct >= 0.45 || aliasTitle || aliasText || rewriteHit) ? rank : 0) + (onlyId ? 5 : 0) + actionBonus
      + (phraseStrong ? 2.4 : phrasing >= 0.7 ? 0.8 : 0);
    const score = Math.max(lexicalScore, relatedScore * 0.94 + lexicalScore * 0.25, focusRank ? 3.8 : 0, phraseStrong ? 3.6 : 0);
    scored.push({ ...paragraph, score, strong, focusRank, phraseOnly: phraseStrong && !lexicalStrong });
  }
  // For a reviewed single-owner alias, let a supporting passage beat a
  // title-only match from that same entry.
  scored.sort((a, b) => b.focusRank - a.focusRank
    || (preferred ? Number(b.strong) - Number(a.strong) : 0) || b.score - a.score);
  if (focused) {
    const eligible = focused.bestOnly ? scored.filter(p => p.focusRank === scored[0]?.focusRank) : scored;
    if (!focused.required) return qaPickEvidence(eligible, query);
    const sources = qaFocusedSources(focused, eligible).filter(Boolean);
    const included = new Set(sources.map(qaEvidenceKey));
    return [...sources, ...qaPickEvidence(eligible, query).filter(p => !included.has(qaEvidenceKey(p)))]
      .slice(0, Math.max(QA_CFG.maxEvidence, included.size));
  }
  if (!explicitId) qaFollowReference(scored);
  return qaSupplementEvidence(qaPickEvidence(scored, query), terms, query, purpose);
}

function qaFollowReference(scored) {
  const first = scored[0];
  if (!first?.strong) return;
  const reference = first.text.match(/^[^。！？；\n，,]{0,100}(?:流程|规则|说明|联系方式)(?:可)?(?:参见|详见|请查阅)\s*[「《]?([A-Za-z0-9_-]{1,32})[」》]?[。！？\s]*$/u)?.[1];
  if (!reference) return;
  const index = scored.findIndex(p => p.itemId.toLowerCase() === reference.toLowerCase()
    && p.itemId !== first.itemId && p.strong && p.score >= first.score * 0.65);
  if (index > 0) scored.unshift(scored.splice(index, 1)[0]);
}

function qaFocusedSources(rule, evidence) {
  return rule.required.map(check => evidence.find(p => p.itemId === evidence[0]?.itemId && check.test(p.text)));
}

function qaPickEvidence(scored, question) {
  const first = scored[0];
  if (!first) return [];
  const selected = [first];
  const max = QA_CFG.maxEvidence;
  const secondary = scored.filter(p => p.itemId === first.itemId && qaEvidenceKey(p) !== qaEvidenceKey(first));
  // Keep the main evidence and reserve space for a relevant condition from the same entry.
  if (first.strong && QA_CONDITION.test(question)) {
    const condition = secondary.find(p => p.sec === 'special' && QA_LIMIT.test(p.text) && p.score >= first.score * 0.35);
    if (condition) selected.push(condition);
  }
  const used = new Set(selected.map(qaEvidenceKey));
  for (const p of scored) {
    if (selected.length >= max) break;
    if (used.has(qaEvidenceKey(p))) continue;
    if (p.score < Math.max(1.4, first.score * 0.45)) break;
    if (selected.filter(e => e.itemId === p.itemId).length >= 2) continue;
    selected.push(p);
    used.add(qaEvidenceKey(p));
  }
  return selected;
}

function qaSupplementEvidence(evidence, terms, question, purpose) {
  const first = evidence[0];
  const requested = QA_QUALIFIERS.filter(qualifier => qualifier.ask.test(question));
  const facts = qaRequestedFacts(question);
  if (!first || first.score < 3.2 || (!requested.length && !facts.length)) return evidence;
  const anchors = [...terms];
  if (/代领|代拿/.test(question)) anchors.push('领取', '授权');
  if (/续期|续证|续吗|过期|到期/.test(question)) anchors.push('续证', '有效期', '更新');
  const selected = [...evidence];
  const used = new Set(evidence.map(qaEvidenceKey));
  const topic = evidence.filter(p => p.itemId === first.itemId);
  const supported = paragraph => requested.filter(qualifier => qualifier.support.test(paragraph.text));
  const oppositePurpose = purpose === 'filing' ? QA_VISITOR_ENTRY : purpose === 'entry' ? QA_EVENT_FILING : null;
  const samePurpose = purpose === 'filing' ? QA_EVENT_FILING : purpose === 'entry' ? QA_VISITOR_ENTRY : null;
  const candidates = qaParagraphs().filter(p => p.itemId === first.itemId && !used.has(qaEvidenceKey(p))
    && (!oppositePurpose || !oppositePurpose.test(p.text) || samePurpose.test(p.text)));
  for (let i = 0; i < 2; i++) {
    const represented = new Set(topic.flatMap(supported));
    const missingFacts = facts.filter(check => !topic.some(p => check(p.text)));
    const ranked = candidates.filter(p => !used.has(qaEvidenceKey(p))).flatMap(p => {
      const matches = supported(p);
      const fillsFact = missingFacts.some(check => check(p.text));
      if (!matches.length && !fillsFact) return [];
      const hits = [...new Set(anchors.filter(term => p.matchText.includes(term)))];
      const novel = hits.filter(term => !topic.some(e => e.matchText.includes(term)));
      const distinct = novel.filter(term => !novel.some(other => other !== term && other.includes(term)));
      const newCoverage = matches.some(qualifier => !represented.has(qualifier));
      const newSection = p.sec !== 'steps' && !topic.some(e => e.sec === p.sec);
      const overlap = hits.some(term => term.length >= 3);
      const specificHit = distinct.some(term => term.length >= 3 || matches.some(qualifier => qualifier.ask.test(term)));
      if (!specificHit && !(newCoverage && distinct.length) && !(newSection && overlap) && !fillsFact) return [];
      const lexical = distinct.reduce((score, term) => score + (term.length >= 3 ? 2 : 0.7), 0);
      return [{ paragraph: p, rank: lexical + (newCoverage ? 1.5 : 0) + (fillsFact ? 5 : 0) }];
    }).sort((a, b) => b.rank - a.rank);
    if (!ranked.length) break;
    const { paragraph } = ranked[0];
    used.add(qaEvidenceKey(paragraph));
    topic.push(paragraph);
    selected.push({ ...paragraph, supporting: true });
  }
  return selected;
}

function qaEvidenceByTerms(terms, originalQ) { return qaEvidence(originalQ, terms); }

/* 模型只收到用户问题，不收到任何内部资料 */
async function qaRewriteQuery(question, signal) {
  const sys = '你是检索词生成助手。把用户问题改写成最多3条用于中文全文检索的短词或短语，每行一条。'
    + '不要编号、不要解释、不要标点，每条不超过20字。只输出这些短词。';
  let text = '';
  if (qaCustomReady()) {
    const cfg = qaApiConfig();
    const res = await qaFetchCustom(cfg, { model: cfg.model, max_tokens: 80, stream: false, temperature: 0,
      messages: [{ role: 'system', content: sys }, { role: 'user', content: question }] }, signal);
    if (!res.ok) throw new Error('改写请求 HTTP ' + res.status);
    const j = await res.json();
    text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
  } else if (qaModelReady()) {
    const it = cloudClient.llm.chat.completions.create({ model: QA_CFG.model, stream: true, temperature: 0, signal,
      messages: [{ role: 'system', content: sys }, { role: 'user', content: question }] });
    for await (const chunk of it) {
      if (signal && signal.aborted) break;
      const d = chunk && chunk.choices && chunk.choices[0] && chunk.choices[0].delta && chunk.choices[0].delta.content;
      if (d) text += d;
      if (text.length > 200) break;
    }
  } else return [];
  return text.split('\n')
    .map(x => x.replace(/^[\s\-–*0-9.、]+/, '').trim())
    .filter(x => x.length >= 2 && x.length <= 30)
    .slice(0, 3);
}

/* ---------- 自定义模型接口（DeepSeek 等 OpenAI 兼容端点） ---------- */
const QA_API_KEY_STORE = 'e118.qa.api.v1';

function qaApiConfig() {
  let cfg = null;
  try { cfg = loadJSON(QA_API_KEY_STORE, null); } catch (e) { cfg = null; }
  return {
    mode: cfg && cfg.mode === 'platform' ? 'platform' : 'custom',
    base: typeof cfg?.base === 'string' ? cfg.base : 'https://api.deepseek.com',
    model: typeof cfg?.model === 'string' && cfg.model ? cfg.model : 'deepseek-chat',
    key: typeof cfg?.key === 'string' ? cfg.key : ''
  };
}

function qaApiEndpoint(base) {
  let url;
  try { url = new URL(base); } catch (e) { return ''; }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return '';
  url.pathname = url.pathname.replace(/\/+$/, '') + '/chat/completions';
  return url.href;
}

function qaFetchCustom(cfg, body, signal) {
  const url = qaApiEndpoint(cfg.base);
  if (!url) throw new Error('请填写有效的 HTTPS 接口地址。');
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.key },
    body: JSON.stringify(body),
    credentials: 'omit',
    redirect: 'error',
    signal
  });
}

function qaSaveApiConfig(patch) {
  const cur = qaApiConfig();
  const next = Object.assign({}, cur, patch || {});
  if (next.mode === 'custom' && next.key && !qaApiEndpoint(next.base)) {
    toast('请填写有效的 HTTPS 接口地址。');
    return false;
  }
  // Keep API settings independent of learning record recovery.
  try { localStorage.setItem(QA_API_KEY_STORE, JSON.stringify(next)); } catch (e) {
    toast('无法保存接口设置，请检查浏览器本地存储。');
    return false;
  }
  if (QA.running && ['mode', 'base', 'model', 'key'].some(field => cur[field] !== next[field])) {
    qaStopRequest();
    QA.error = '接口设置已变更，请重新提问。';
    qaRenderResult();
  }
  QA.modelState = 'unknown';
  return true;
}

function qaClearApiKey() {
  return qaSaveApiConfig({ key: '' });
}

function qaHasCustomKey() {
  const c = qaApiConfig();
  return c.mode === 'custom' && !!c.key;
}

function qaMessages(question, evidence) {
  const system = '你是业务知识库检索助手。只能依据给出的段落回答。'
    + '回答应包括简短结论以及会改变结论的条件、时限和例外。'
    + '涉及金额、免费或扣费时，逐句引用来源原文，保留同一句中的适用对象、次数和条件。'
    + '末行写「引用：」和用到的完整段落标识，例如 ITEM-001/answer:0，ITEM-002/special:1。'
    + '证据不足、冲突或缺少必要事实时，只输出「知识库没有明确答案」。';
  const context = evidence.map(e => `[${qaEvidenceKey(e)}] ${e.text}`).join('\n');
  return [{ role: 'system', content: system }, { role: 'user', content: `问题：${question}\n\n证据：\n${context}` }];
}

async function qaAskCustom(question, evidence, signal) {
  const cfg = qaApiConfig();
  if (!cfg.key) throw new Error('未配置 API Key');
  const res = await qaFetchCustom(cfg, {
    model: cfg.model, stream: true, temperature: 0.2,
    messages: qaMessages(question, evidence)
  }, signal);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const reader = res.body && res.body.getReader ? res.body.getReader() : null;
  if (!reader) throw new Error('流式读取不可用');
  const dec = new TextDecoder();
  let buf = '', out = '';
  let ended = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      ended = done;
      if (signal?.aborted) throw new Error('已取消');
      buf += done ? dec.decode() : dec.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = done ? '' : lines.pop();
      for (const line of lines) {
        if (line.length > 65536) throw new Error('模型消息过长');
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return out.trim();
        let message;
        try { message = JSON.parse(data); } catch (e) { continue; }
        const content = message?.choices?.[0]?.delta?.content;
        if (typeof content === 'string') out += content;
        if (out.length > 4000) throw new Error('模型回答过长');
      }
      if (done) return out.trim();
      if (buf.length > 65536) throw new Error('模型消息过长');
    }
  } finally {
    if (!ended) reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/* 连通性自检：用最小请求验证地址与 Key */
async function qaPingApi() {
  const cfg = qaApiConfig();
  if (!cfg.base || !cfg.key) return '请先填写接口地址与 API Key';
  if (!qaApiEndpoint(cfg.base)) return '请填写有效的 HTTPS 接口地址。';
  try {
    const res = await qaRunRequest(signal => qaFetchCustom(cfg,
      { model: cfg.model, max_tokens: 4, stream: false, messages: [{ role: 'user', content: 'ping' }] },
      signal));
    return res.ok ? '连接正常' : '连接失败（HTTP ' + res.status + '）';
  } catch (e) {
    return e.name === 'TimeoutError' ? '测试连接超时，请稍后重试。' : '连接失败，请检查网络与 HTTPS 接口地址。';
  }
}

/* ---------- 三态判定 ---------- */
// 原文有可定位的调阅步骤时直接引用。
function qaShortQueryBoost(q, evidence, focused) {
  // 只认明确说“调阅/调取”的问法：光提“看监控”“查监控”不在此列，避免把无关问题判成有依据
  const monitor = focused?.recording || (!focused && /^(?:校园|校内|学校)?(?:监控(?:录像)?(?:调阅|调取)|(?:调阅|调取)监控(?:录像)?)$/u.test(searchPhraseKey(q)));
  if (monitor) {
    const hit = evidence.find(e => e.itemId === 'FAQ-004' && /申请表|审批/u.test(e.text))
      || qaParagraphs().find(p => p.itemId === 'FAQ-004' && /申请表|审批/u.test(p.text));
    if (!hit) return null;
    const steps = qaParagraphs().filter(p => p.itemId === 'FAQ-004' && p.sec === 'steps');
    // 出处要指向真正给出步骤的段落，不能用“审批区分”顶替
    if (!steps.length) return null;
    // 只要问到「调阅/调取监控」，就直接给步骤，不依赖模型；否则模型不可用时会只剩段落
    return { evidence: steps, answer: '监控调阅流程：' + steps.map((p, i) => `${i + 1}. ${p.text}`).join('\n'), localOnly: true };
  }
  return null;
}

function qaDroneLayeredAnswer(q) {
  if (!/无人机|无人驾驶航空器|航拍/u.test(q)) return null;
  if (/罚款|处罚|罚(?:多少|钱|金)|法律责任|黑飞|未实名|(?:怎么|如何).{0,5}(?:申请|报备|登记)|流程|步骤|电话/u.test(q)) return null;
  if (!/前滩|校园|校区|学校|校内/u.test(q) || /公园|其他学校|校外/u.test(q)) return null;
  if (!/(?:能不能|可不可以|能否|可否|可以|能|可|飞吗|行不行|审批|申请|规定|规则|无人机)/u.test(q)) return null;
  const paragraphs = qaParagraphs();
  const core = paragraphs.find(p => p.itemId === 'FAQ-032' && p.pointId === 'answer:0');
  const penalty = paragraphs.find(p => p.itemId === 'FAQ-032' && p.pointId === 'answer:4');
  const registration = paragraphs.find(p => p.itemId === 'OPS-11' && p.pointId === 'answer:1');
  if (!core || !penalty || !registration) return null;
  const evidence = [core, penalty, registration];
  const coreText = core.text
    .replace('属于管制空域', '**属于管制空域**')
    .replace('必须在UOM民用无人机综合管理平台提交审批，完成起飞、降落三段报备闭环',
      '**必须在UOM民用无人机综合管理平台提交审批，完成起飞、降落三段报备闭环**');
  const registrationText = registration.text.replace(
    '必须在民用无人驾驶航空器综合管理平台及随申办无人机平台实名登记，并将二维码贴于机身',
    '**必须在民用无人驾驶航空器综合管理平台及随申办无人机平台实名登记，并将二维码贴于机身**');
  const penaltyText = penalty.text
    .replace('可处200元以下罚款', '**可处200元以下罚款**')
    .replace('2026年1月1日起施行', '**2026年1月1日起施行**');
  const answer = '结论：**未经审批，不能直接飞。**\n' + coreText
    + '\n\n相关要求（另行核对）：\n' + registrationText + '\n' + penaltyText;
  return { state: 'grounded', evidence, localOnly: true, answer, citations: evidence.map(qaEvidenceKey) };
}

function qaDecide(q, evidence) {
  const handbook = qaHandbookDecision(q);
  if (handbook) return handbook;
  const section = qaSectionSources(q);
  if (section) {
    if (qaRestrictedSection(section)) return {state:'need', evidence:[], clarify:QA_SCOPE_PROMPTS.internal};
    return qaExcerpt(section, [section[0].title + ' · 原文摘录', ...section.map(p => p.text)].join('\n'));
  }
  const mapped = qaMappedPhrase(q);
  if (mapped) return mapped;
  const topic = qaTopicRequest(q);
  if (topic) return topic;
  const original = searchSourceRequest(q);
  if (original) {
    if (original.extra) {
      return {state: 'need', evidence: [], clarify: '可先查看条目原文。请把附加问题单独提问。'};
    }
    if (!original.doc || evidence[0]?.itemId !== original.doc.item.id || evidence[0].pointId !== 'answer:0') {
      return {state: 'need', evidence: [], clarify: '请核对当前题库里的完整条目编号或标题。'};
    }
    return qaExcerpt(evidence, '以下是该条目的首段摘录。点击出处查看完整原文。\n' + evidence[0].text);
  }
  const reviewed = qaReviewedIntent(q);
  q = searchQueryText(q);
  const unsupported = qaUnverifiedQualifier(q);
  if (unsupported) return { state: 'need', evidence, clarify: unsupported };
  if (reviewed) return qaReviewedAnswer(reviewed);
  const procedure = searchProcedureRequest(q);
  if (procedure) return qaProcedureResult(procedure, qaProcedureSources(procedure));
  if (searchPhoneKey(q)) return evidence.length
    ? qaExcerpt(evidence) : { state: 'none', evidence: [] };
  const owner = searchTitleOwner(q);
  const focused = searchFocusedRule(owner?.item.title || q);
  if (owner && !focused?.overview) {
    if (!evidence.length) return { state: 'need', evidence: [], clarify: '已找到对应条目，请补充具体要查的事项。' };
    return qaExcerpt(evidence, ['以下是条目摘录。点击出处可查看完整条目。', ...evidence.map(source => source.text)].join('\n'));
  }
  const person = qaPersonAnswer(q);
  if (person) return person;
  if (qaScopedLink(q)) {
    if (!evidence.length || qaMissingQueryClause(q, evidence, { parts: q.split(/[，,；;？！?！\n]|另外|顺便/u) })) {
      return { state: 'need', evidence, clarify: '资料里没有找到可核对的链接，或缺少你问到的附加条件。' };
    }
    return qaExcerpt(evidence);
  }
  if (qaEventPurpose(q) === 'clarify') return { state: 'need', evidence: [], clarify: QA_EVENT_CLARIFY };
  if (focused && !evidence.some(e => focused.rank(e.text, e.title || ''))) {
    return { state: 'need', evidence: [], clarify: focused.missing };
  }
  if (focused?.clarify) return { state: 'need', evidence, clarify: focused.clarify };
  const required = focused?.required ? qaFocusedSources(focused, evidence) : null;
  if (required?.some(p => !p)) {
    return { state: 'need', evidence, clarify: focused.requiredMissing || '找到了相关资料，但还缺少部分依据。请把对应条件单独提问。' };
  }
  const shared = !focused && searchSharedPhrase(q);
  if (shared && !shared.primary) {
    const titles = [...shared.ids].map(id => itemById(id)?.title).filter(Boolean);
    return { state: 'need', evidence, clarify: `这句话对应多个条目（${titles.join('、')}）。请补充地点或想办理的事项。` };
  }
  if (qaMissingQueryClause(q, evidence, focused)) return { state: 'need', evidence, clarify: '找到了相关资料，但还有条件缺少对应依据。请把那个条件单独提问，或打开原文核对。' };
  const clarify = qaMissingFact(q, evidence);
  if (clarify) return { state: 'need', evidence, clarify };
  if (focused?.verifiedAnswer && required?.length) {
    const sources = [...new Set(required)];
    const answer = focused.verifiedAnswer(sources);
    return answer ? qaExcerpt(sources, answer) : { state: 'need', evidence, clarify: focused.requiredMissing || focused.missing };
  }
  // 已核对的调阅原文步骤不依赖段落覆盖率。
  const boost = qaShortQueryBoost(q, evidence, focused);
  if (boost) {
    const refs = boost.evidence.map(qaEvidenceKey);
    const boosted = [...boost.evidence, ...evidence.filter(e => !refs.includes(qaEvidenceKey(e)))];
    return { state: 'grounded', evidence: boosted, localOnly: boost.localOnly, answer: boost.answer || '', citations: boost.answer ? refs : [] };
  }
  const top = evidence[0];
  if (!top || top.score < 1.4) return { state: 'none', evidence: [] };
  if (!top.strong || top.score < 3.2 || !qaMatchesRequestedFact(q, evidence.filter(e => !e.supporting))) {
    return { state: 'need', evidence, ask: QA_CONDITION.test(q) };
  }
  const layeredDrone = qaDroneLayeredAnswer(q);
  if (layeredDrone) return layeredDrone;
  if (focused?.excerpt) {
    const sources = [...new Set(required || [top])];
    const excerpts = focused.excerptFormat ? sources.map(source => qaEvidenceFragment(source, focused.excerptFormat(source.text))) : sources;
    const answer = [focused.excerptNote, ...excerpts.map(source => source.text)].filter(Boolean).join('\n');
    const scoped = new Map(excerpts.map(source => [qaEvidenceKey(source), source]));
    return { ...qaExcerpt(excerpts, answer), evidence: evidence.map(source => scoped.get(qaEvidenceKey(source)) || source) };
  }
  // 人工问法可以引导到条目，未核对的段落仅供查阅。
  if (top.phraseOnly) return { state: 'grounded', evidence, localOnly: true };
  return { state: 'grounded', evidence };
}

const QA_DECLINE_ANSWER = /^(?:(?:现有|当前|上述|这份|所给|提供的)?(?:知识库|资料|材料)(?:里|中)?)?(?:目前|暂时|并|也)?(?:没有|暂无|未|尚未|暂未|未能|找不到)(?:找到|查到|检索到|收录|记载|提供|给出)?(?:明确|相关|相应|足够|充分|可核对)?的?(?:答案|信息|内容|依据)$/u;
function qaDeclaresNoAnswer(text) {
  const answer = String(text || '').trim().replace(/^[>*_#\s]*(?:答|回答|结论)[*_ \t]*(?:[:：]|\r?\n)\s*/u, '');
  const lead = answer.split(/[。！？.!?；;\r\n]/u, 1)[0]
    .replace(/^[\s*_>#「“`-]+|[\s*_」”`，,]+$/gu, '')
    .replace(/^抱歉[，,：:\s]*/u, '')
    .replace(/^(?:根据|依据)(?:现有|上述|提供的|所给出的|所给)?(?:知识库|资料|材料)[，,：:\s]*/u, '')
    .replace(/[，,]\s*(?:但|不过)?\s*(?:建议|请向|请联系|可向|可联系).*$/u, '')
    .replace(/^[\s*_「“`]+|[\s*_」”`]+$/gu, '');
  return QA_DECLINE_ANSWER.test(lead);
}

// 金额和适用条件一起核对。只统一数字格式、货币写法、区间符号及常见排版。
function qaMoneySentences(text) {
  const number = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
  const amount = `(${number})\\s*([千万亿元]?)`;
  const range = `${amount}(?:\\s*[-–—~至到]\\s*${amount})?`;
  const scale = { 千: 1e3, 万: 1e4, 亿: 1e8 };
  const money = new RegExp(`(?<![\\d.])((?:¥|人民币)\\s*)?${range}(元)?`, 'gu');
  const value = (digits, unit) => Number(digits.replaceAll(',', '')) * (scale[unit] || 1);
  return String(text || '').normalize('NFKC').replace(/[*_`]/gu, '')
    .replace(/(?:\r?\n)+/gu, ' ')
    .split(/[。!?;！？；]/u)
    .map(clause => clause.replace(/^\s*(?:[-•>]+|\d+[.)、])\s+/u, '')
      .replace(money, (original, prefix, start, startUnit, end, endUnit, suffix) => {
        if (!prefix && !suffix && (end ? endUnit : startUnit) !== '元') return original;
        const first = value(start, startUnit || endUnit);
        return end ? `${first}–${value(end, endUnit)}元` : `${first}元`;
      })
      .replace(/\s+/gu, '').replace(/^[「“"']|[」”"'.]+$/gu, ''))
    .filter(clause => /[\d零〇一二两三四五六七八九十百千万亿点壹贰叁肆伍陆柒捌玖拾佰]+(?:元|圆|块钱)|(?:人民币|¥)[零〇一二两三四五六七八九十百千万亿]|收费|扣费|免费|押金|减免|免缴|不(?:收|扣)(?:费|款)/u.test(clause));
}

function qaParseModelAnswer(text, evidence) {
  const trimmed = String(text || '').trim();
  if (qaDeclaresNoAnswer(trimmed)) return { state: 'none', answer: '', citations: [] };
  const lines = trimmed.split(/\r?\n/);
  const footer = lines.pop()?.match(/^\s*引用\s*[:：]\s*(.*)$/u);
  const answer = lines.join('\n').trim();
  if (!footer || !answer) return null;
  const ids = footer[1].split(/[,，、;；\s]+/u).filter(Boolean);
  const allowed = new Set(evidence.map(qaEvidenceKey));
  if (!ids.length || ids.some(id => !allowed.has(id))) return null;
  const cited = new Set(ids);
  const money = new Set(evidence.filter(p => cited.has(qaEvidenceKey(p))).flatMap(p => qaMoneySentences(p.text)));
  if (qaMoneySentences(answer).some(claim => !money.has(claim))) return null;
  return { state: 'grounded', answer, citations: [...cited] };
}

/* ---------- 模型通道（流式） ---------- */
function qaModelReady() {
  return typeof cloudClient !== 'undefined' && cloudClient && cloudClient.llm && cloudClient.llm.chat;
}

function qaCustomReady() {
  const c = qaApiConfig();
  return c.mode === 'custom' && !!c.key && !!qaApiEndpoint(c.base);
}

async function qaAskModel(question, evidence, signal) {
  if (qaCustomReady()) return qaAskCustom(question, evidence, signal);
  if (!qaModelReady()) throw new Error('模型通道未初始化');
  const messages = qaMessages(question, evidence);
  const it = cloudClient.llm.chat.completions.create({ model: QA_CFG.model, stream: true, messages, temperature: 0.2, signal });
  let buf = '';
  for await (const chunk of it) {
    if (signal && signal.aborted) throw new Error('已取消');
    const d = chunk && chunk.choices && chunk.choices[0] && chunk.choices[0].delta && chunk.choices[0].delta.content;
    if (d) buf += d;
    if (buf.length > 4000) break;
  }
  return buf.trim();
}

/* ---------- 主流程 ---------- */
function qaReset() {
  qaIndex = null;
  QA.lastAt = 0;
  QA.rewritten = false;
  qaStopRequest();
  QA.q = ''; QA.draft = ''; QA.result = null; QA.error = ''; QA.mode = ''; QA.openPoint = null;
}

function qaRenderResult() {
  if (QA.tab === 'qa' && currentView() === 'search') render();
}

function qaFillFollowup(question) {
  const input = document.getElementById('qaQ');
  if (!input || !question || QA.running) return;
  QA.draft = input.value = question;
  input.focus();
  input.setSelectionRange(question.length, question.length);
}

async function qaAsk(q) {
  const question = String(q || '').trim();
  if (!question) return;
  if (question.length > 300) {
    QA.error = '一次最多输入 300 字，请把问题分开提问。';
    render();
    return;
  }
  const now = Date.now();
  if (now - QA.lastAt < QA_CFG.rateLimitMs) {
    QA.error = '操作太快，请稍后再试。'; render(); return;
  }
  QA.lastAt = now;

  qaStopRequest();
  const seq = QA.seq;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  QA.abort = ctrl;
  QA.q = question; QA.draft = question; QA.running = true; QA.error = ''; QA.result = null; QA.mode = '';

  try {
    render();
    await qaAnswerQuestion(question, seq, ctrl?.signal);
  } catch (e) {
    if (seq === QA.seq) QA.error = '问答暂时无法完成，请重试或使用普通检索。';
  } finally {
    if (seq === QA.seq) {
      QA.abort = null;
      QA.running = false;
      qaRenderResult();
    }
  }
}

async function qaAnswerQuestion(question, seq, signal) {
  qaSyncAuth();
  if (qaEnabled() && QA_CFG.allowlistRequired) {
    const auth = await qaCheckAllowlist(signal);
    if (seq !== QA.seq) return;
    if (!auth.allowed) {
      QA.mode = 'denied';
      QA.error = 'AI 问答仅向授权账号开放：' + (auth.error || '未授权') + '。';
      return;
    }
  }

  let decided = qaDecide(question, qaEvidence(question));
  QA.rewritten = false;
  const custom = qaHasCustomKey();
  const modelReady = qaEnabled() && (custom ? qaCustomReady() : qaModelReady());

  if (decided.state !== 'grounded' && !decided.clarify && modelReady) {
    try {
      const terms = await qaRunRequest(requestSignal => qaRewriteQuery(question, requestSignal), signal, 9000);
      if (seq !== QA.seq) return;
      if (terms.length) {
        const reranked = qaDecide(question, qaEvidenceByTerms(terms, question));
        if ((reranked.evidence[0]?.score || 0) > (decided.evidence[0]?.score || 0)) {
          decided = reranked;
          QA.rewritten = true;
        }
      }
    } catch (e) {
      if (seq !== QA.seq) return;
    }
  }

  const showLocal = () => {
    QA.mode = 'local';
    QA.result = qaLocalResult(decided);
  };
  if (!modelReady || decided.state !== 'grounded' || decided.localOnly) {
    showLocal();
    return;
  }

  try {
    const raw = await qaRunRequest(requestSignal => qaAskModel(question, decided.evidence, requestSignal), signal);
    if (seq !== QA.seq) return;
    const parsed = qaParseModelAnswer(raw, decided.evidence);
    if (!parsed || parsed.state === 'none') {
      showLocal();
      QA.error = parsed ? '模型未能根据资料作答，已保留相关原文供核对。' : '本次模型答复未通过核对。请查看下方原文。';
    } else {
      const cited = new Set(parsed.citations);
      QA.result = { ...parsed, evidence: decided.evidence.filter(e => cited.has(qaEvidenceKey(e))), local: false };
      QA.mode = 'model';
    }
  } catch (e) {
    if (seq !== QA.seq) return;
    showLocal();
    if (!custom && /403|capability_disabled|未开通/.test(String(e && e.message))) {
      QA.modelState = 'disabled';
      QA.error = '模型通道未开通（403），以下为本地检索参考。';
    } else {
      QA.error = e?.name === 'TimeoutError' ? '模型回答超时，以下为本地检索参考。' : '模型调用失败，以下为本地检索参考。';
    }
  }
}

function qaLocalResult(decided) {
  const answer = decided.answer || '';
  const citations = answer ? (decided.citations || []) : [];
  const evidence = answer ? decided.evidence.filter(source => citations.includes(qaEvidenceKey(source))) : decided.evidence;
  return { ...decided, evidence, answer, citations, local: true };
}

function qaStopRequest() {
  QA.seq++;
  QA.abort?.abort();
  QA.abort = null;
  QA.running = false;
}

function qaCancel() {
  qaStopRequest();
  qaRenderResult();
}

/* ---------- 渲染 ---------- */
function qaChannelText() {
  const cfg = qaApiConfig();
  if (qaCustomReady()) return '自定义 · ' + cfg.model;
  if (QA.modelState === 'disabled') return '平台未开通';
  return '未配置';
}

function qaAuthText() {
  if (!qaEnabled()) return '本地打开时不启用';
  if (!qaLoggedIn()) return '未登录';
  if (!QA_AUTH.checked) return '提问时校验名单';
  return QA_AUTH.allowed ? '已授权' : ('未授权 · ' + (QA_AUTH.error || '不在名单'));
}

function qaPanelHTML() {
  qaSyncAuth();
  const r = QA.result;
  const blocked = qaBlockedReason();
  const needLogin = qaEnabled() && !qaLoggedIn();
  return `
  <section class="card">
    <div class="seg" style="margin-bottom:14px">
      <button data-qatab="search" aria-pressed="false">普通检索</button>
      <button data-qatab="qa" aria-pressed="true">AI 问答</button>
    </div>
    <div class="sec-head">
      <div><h2>AI 问答</h2>
      <p class="muted small" style="margin-top:4px">描述现场情况，给出结论、适用条件与可核对的原文段落。</p></div>
    </div>
    <div class="qa-input">
      <textarea id="qaQ" rows="3" maxlength="300" placeholder="例如：有客人到了，名单上查不到，该找谁？">${esc(QA.draft)}</textarea>
      <div class="row wrap" style="margin-top:10px">
        <button class="btn btn-primary" data-act="qaAsk" ${QA.running ? 'disabled' : ''}>${QA.running ? '回答中…' : '提问'}</button>
        ${QA.running ? '<button class="btn btn-ghost" data-act="qaCancel">取消</button>' : ''}
        <button class="btn btn-ghost" data-act="qaToSearch" ${QA.q ? '' : 'disabled'}>用同一问题普通检索</button>
      </div>
      ${needLogin ? '<p class="tiny muted" style="margin-top:8px">当前未登录，提问前请先在「数据」页登录。</p>' : ''}
    </div>
    ${QA.error ? `<p class="qa-err small">${esc(QA.error)}</p>` : ''}
    ${r ? qaResultHTML(r, QA.q) : ''}
    <details class="qa-api qa-api-bottom">
      <summary>连接与授权 <span class="tiny muted">· ${esc(qaChannelText())}</span></summary>
      <div class="qa-api-body">
        <p class="tiny muted">授权：${esc(qaAuthText())}</p>
        ${blocked ? `<p class="tiny muted">${esc(blocked)}</p>` : ''}
        <div class="qa-api-grid">
          <label class="tiny">接口地址<input id="qaApiBase" type="text" value="${esc(qaApiConfig().base)}" placeholder="https://api.deepseek.com"></label>
          <label class="tiny">模型<input id="qaApiModel" type="text" value="${esc(qaApiConfig().model)}" placeholder="deepseek-chat"></label>
          <label class="tiny qa-api-wide">API Key<input id="qaApiKey" type="password" value="${esc(qaApiConfig().key)}" placeholder="sk-..." autocomplete="off"></label>
        </div>
        <div class="row wrap" style="margin-top:10px">
          <button class="btn btn-primary btn-sm" data-act="qaSaveApi">保存</button>
          <button class="btn btn-ghost btn-sm" data-act="qaTestApi">测试连接</button>
          <button class="btn btn-ghost btn-sm" data-act="qaClearApi">清除 Key</button>
          <span class="tiny muted" style="align-self:center">提问时会把问题和相关原文发送给所选模型。Key 保存在本机，仅随请求发往你填写的接口。</span>
        </div>
      </div>
    </details>
  </section>`;
}

function qaRich(text, evidence) {
  const escapeRe = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const NUM = String.raw`\d{1,2}[:：]\d{2}|\d{1,4}(?:\s*[–\-~至]\s*\d{1,4})?\s*(?:元|单|名|个?工作日|天|小时|分钟|米|个|次|处|层|周|个月|年)`;
  const KEY = String.raw`(?:核验(?:学生|访客|本人)?身份|(?:完成)?未带卡登记|每学期独立统计|下发警告信|方可放行|全程陪同|免费|必须|不得|严禁|禁止|仅限|不超过|最多|至少|除外|需先|须先)`;
  const labels = new Set(['登记流程', '收费规则']);
  const GENERIC = new Set(['无人机', '无人驾驶航空器', '校园', '学校', '学生', '老师', '人员', '工作']);
  const words = new Set();
  for (const entry of evidence || []) {
    const item = itemById(entry.itemId);
    const point = /^(answer|steps|special):(\d+)$/u.exec(entry.pointId || '');
    const label = point && item?.[point[1]]?.[Number(point[2])]?.label;
    if (label && label.length <= 24) labels.add(label);
    for (const word of item?.keywords || []) {
      if (typeof word === 'string' && word.length >= 3 && word.length <= 22 && !GENERIC.has(word)) words.add(word);
    }
  }
  const keyword = [...words].sort((a, b) => b.length - a.length).slice(0, 60).map(escapeRe).join('|');
  const headings = [...labels].sort((a, b) => b.length - a.length).map(escapeRe).join('|');
  const parts = [String.raw`\*\*([^*\n]{1,60})\*\*`, `(${NUM})`, `(${KEY})`,
    `(^[ \\t]*(?:${headings})(?=\\s*(?:[（(]|[：:])))`];
  if (keyword) parts.push(`(${keyword})`);
  const re = new RegExp(parts.join('|'), 'gmu');
  const raw = String(text || '');
  let out = '', offset = 0, seen = new Map();
  for (const match of raw.matchAll(re)) {
    out += esc(raw.slice(offset, match.index));
    if (match[1] != null) out += '<b class="qa-hl">' + esc(match[1]) + '</b>';
    else if (match[2] != null) out += '<b class="qa-num">' + esc(match[2]) + '</b>';
    else if (match[3] != null) out += '<b class="qa-key">' + esc(match[3]) + '</b>';
    else if (match[4] != null) out += '<b class="qa-hl">' + esc(match[4]) + '</b>';
    else {
      const word = match[0];
      const count = seen.get(word) || 0;
      if (count < 2) out += '<b class="qa-hl">' + esc(word) + '</b>';
      else out += esc(word);
      seen.set(word, count + 1);
    }
    offset = match.index + match[0].length;
  }
  return out + esc(raw.slice(offset));
}

function qaAnswerLinks(evidence) {
  const unique = new Map();
  for (const e of evidence) {
    const item = itemById(e.itemId);
    for (const link of item ? knowledgeLinks(item) : []) {
      if (link.pointId === e.pointId && (e.sec || e.text.includes(link.u))) unique.set(link.u, link);
    }
  }
  return unique.size ? `<ul class="link-list">${[...unique.values()].map(link =>
    `<li><a href="${esc(link.u)}" target="_blank" rel="noopener">${esc(linkLabel(link))}</a></li>`).join('')}</ul>` : '';
}

const DORM_CARD_FOLLOWUPS = [
  { question: '宿舍没带卡怎么登记？', ref: 'FAQ-008/answer:0' },
  { question: '宿舍未带卡的收费规则？', ref: 'FAQ-008/answer:1' },
  { question: '学生校园卡已经挂失，回宿舍忘带卡，这次计进收费次数吗？',
    label: '已挂失还计入次数吗？', ref: 'FAQ-008/special:0' },
  { question: '补办校园卡要几天？', ref: 'FAQ-007/answer:1' }
];

// Each terrace area and each access or timing question has its own reviewed scope.
// Keep the cited source available until same-scope follow-ups are reviewed.
const QA_FOLLOWUP_SOURCE_ONLY = new Set(['FAQ-081']);

function qaRelatedQuestions(source) {
  if (QA_FOLLOWUP_SOURCE_ONLY.has(source.itemId)) return [];
  if (source.itemId === 'FAQ-002') return DORM_VISITOR_FACTS;
  if (source.itemId === 'FAQ-008') return DORM_CARD_FOLLOWUPS;
  if (source.handbook) {
    return (QA_HANDBOOK.rules || []).filter(rule => rule.entry === source.itemId).map(rule => ({
      question: (rule.handbookOnly ? '学生手册 ' : '') + rule.forms[0],
      ref: rule.refs[0]
    }));
  }
  return (QA_INTENTS.batches || []).flatMap(({ forms, destination }) => {
    const rule = QA_INTENTS.rules[destination];
    if (rule?.itemId !== source.itemId) return [];
    const question = forms[0].map(part => part[0]).join('');
    return [{ question, ref: source.itemId + '/' + rule.required[0].pointId }];
  });
}

function qaVerifiedFollowups(question, candidates, cited) {
  const seen = new Set([searchPhraseKey(question)]);
  const verified = [];
  for (const candidate of candidates) {
    const key = searchPhraseKey(candidate.question);
    if (seen.has(key) || (!candidate.power && cited.has(candidate.ref))) continue;
    seen.add(key);
    const decision = qaDecide(candidate.question, qaEvidence(candidate.question));
    if (decision.state !== 'grounded' || !decision.localOnly || !decision.answer || !decision.citations?.includes(candidate.ref)) continue;
    if (candidate.power && decision.power !== candidate.power) continue;
    verified.push(candidate);
    if (verified.length === 2) break;
  }
  return verified;
}

function qaFollowupHTML(question, result) {
  if (!question) return '';
  const evidence = result.evidence || [];
  const cited = new Set(result.citations || []);
  const source = result.state === 'grounded' && result.answer
    ? evidence.find(entry => cited.has(qaEvidenceKey(entry))) : null;
  let candidates = source ? qaRelatedQuestions(source) : [];
  if (source && result.power) {
    // A boundary check can cite the same clause as a summary but is a separate intent.
    candidates = [
      {question:'宿舍公共空间800瓦能用吗？',power:'rating',ref:QA_FIRE_REF+'common'},
      {question:'宿舍套间合计2000瓦合规吗？',power:'total',ref:QA_FIRE_REF+'apartment'},
      {question:'宿舍能用电热毯吗？',power:'device',ref:QA_FIRE_REF+'apartment'},
      {question:'宿舍插线板能串联吗？',power:'strips',ref:QA_FIRE_REF+'strips'}
    ].filter(c=>c.power !== result.power);
  }
  if (result.state === 'need' && result.clarify) {
    const rule = searchFocusedRule(question);
    if (rule?.followup && [rule.missing, rule.clarify].includes(result.clarify)) candidates = [rule.followup];
  }
  const suggestions = qaVerifiedFollowups(question, candidates, cited);
  const pendingStep = !result.answer && !result.clarify && evidence.find(entry => entry.sec === 'steps');
  const procedureSource = source || (pendingStep && evidence.every(entry => entry.itemId === pendingStep.itemId) && pendingStep);
  const item = procedureSource && itemById(procedureSource.itemId);
  if (item && !result.power && item.id !== 'FAQ-002' && !QA_FOLLOWUP_SOURCE_ONLY.has(item.id)
      && suggestions.length < 2 && !searchProcedureRequest(question)) {
    const request = item.title + '的完整操作步骤是什么？';
    const procedure = searchProcedureRequest(request);
    if (procedure && qaProcedureSources(procedure).some(p => !cited.has(qaEvidenceKey(p)))) {
      suggestions.push({ question: request, label: '继续查该条目完整步骤' });
    }
  }

  const buttonClass = 'chip chip-btn qa-followup-btn';
  const buttons = [];
  if (source && (source.handbook || qaParagraphs().some(entry => qaEvidenceKey(entry) === qaEvidenceKey(source)))) {
    buttons.push(`<button type="button" class="${buttonClass}" data-act="qaOpenRef" data-id="${esc(source.itemId)}" data-pt="${esc(source.pointId)}">查看引用原文</button>`);
  }
  for (const suggestion of suggestions) {
    const label = result.state === 'need' ? `只问${suggestion.question}` : suggestion.label || suggestion.question;
    buttons.push(`<button type="button" class="${buttonClass}" data-act="qaFillFollowup" data-question="${esc(suggestion.question)}">${esc(label)}</button>`);
  }
  if (!buttons.length) return '';
  return `${source && suggestions.length ? '<p class="small muted">你可能还会问</p>' : ''}
    <div class="chips qa-followups" role="group" aria-label="继续查">${buttons.join('')}</div>`;
}

function qaResultHTML(r, question = '') {
  const ev = r.evidence || [];
  const cite = new Set(r.citations || []);
  const hasAnswer = r.state === 'grounded' && Boolean(r.answer);
  const dormScope = hasAnswer && QA_HANDBOOK_ENTRIES.size && cite.has('FAQ-002/answer:3');
  const showState = r.local || r.state !== 'grounded';
  const stateLabel = r.referral ? '请向授权渠道核实' : r.local && r.state === 'grounded' ? (hasAnswer ? '原文摘录' : '找到相关原文，暂无可核对的直接答案')
    : r.state === 'need' && !r.ask && !r.clarify ? '资料不足' : qaStateLabel(r.state);
  return `
  <div class="qa-result">
    <div class="row wrap" style="gap:8px;margin-bottom:10px">
      ${showState ? `<span class="chip ${r.state === 'need' ? 'chip-warn' : ''}">${esc(stateLabel)}</span>` : ''}
      ${r.local ? '<span class="chip sm">本地检索</span>' : ''}
      ${r.handbook ? '<span class="chip sm">2026 秋季手册 · 附件快照</span>' : ''}
      ${r.answer && !r.local ? '<span class="chip sm">模型回答</span>' : ''}
    </div>
    ${dormScope ? '<p class="small muted qa-dorm-scope" style="margin-bottom:8px">以下为岗亭登记访客的离场口径。同楼住户短访和过夜可查 2026 秋季手册的对应条款。</p>' : ''}
    ${r.answer ? `<div class="qa-answer">${qaRich(r.answer, ev)}</div>` : ''}
    ${r.answer && r.local ? qaAnswerLinks(ev.filter(e => cite.has(qaEvidenceKey(e)))) : ''}
    ${r.clarify ? `<p class="small" style="margin-top:10px">${esc(r.clarify)}</p>`
      : r.state === 'need' && r.ask ? '<p class="small" style="margin-top:10px">请补充与这件事有关的对象、条件或时间，再试一次。</p>' : ''}
    ${r.state === 'none' ? '<p class="small" style="margin-top:10px">资料里没有直接对应的规则。换个说法，或用下方普通检索按关键词查找。</p>' : ''}
    ${qaFollowupHTML(question, r)}
    ${ev.length ? `
    <div class="qa-ev">
      <div class="block-h">${hasAnswer ? '依据段落' : '待核对段落'} <span class="sub">共 ${ev.length} 段 · 点击打开原文并定位</span></div>
      <ul class="qa-ev-list">
        ${ev.map(e => `<li class="${cite.has(qaEvidenceKey(e)) ? 'cited' : ''}">
          <button class="qa-ev-btn" data-act="qaOpenRef" data-id="${esc(e.itemId)}" data-pt="${esc(e.pointId)}">
            <span class="qa-ev-head"><span class="q-id">${esc(e.itemId)}</span><span class="qa-ev-m">${esc(e.locator || e.pointId)}</span></span>
            <span class="qa-ev-t">${esc(e.text)}</span>
          </button>
        </li>`).join('')}
      </ul>
    </div>` : ''}
  </div>`;
}

function qaStateLabel(state) {
  return state === 'grounded' ? '有依据' : state === 'need' ? '需要补充条件' : '知识库没有明确答案';
}

function qaSyncAuth() {
  const uid = qaLoggedIn() ? CLOUD.user.id : '';
  if (QA_AUTH.checked && QA_AUTH.userId !== uid) qaResetAuth();
}

function qaOpenRef(itemId, pointId, opener) {
  QA.openPoint = pointId || null;
  openSheet(itemId, opener);
  if (!pointId) return;
  const node = [...document.querySelectorAll('#sheetBody [data-pt]')].find(element => element.dataset.pt === pointId);
  if (node) {
    node.classList.add('qa-hit');
    node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setTimeout(() => node.classList.remove('qa-hit'), 2400);
  }
}
