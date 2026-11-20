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
  minGrounded: 3.2,
  minWeak: 1.4,
  allowlistTable: 'e118_qa_allowlist',
  allowlistRequired: true
};

const QA = {
  tab: 'search',
  q: '',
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
const QA_AUTH = { checked: false, userId: '', email: '', allowed: false, error: '' };

function qaLoggedIn() {
  return typeof CLOUD !== 'undefined' && CLOUD && CLOUD.user && CLOUD.user.id;
}

async function qaCheckAllowlist() {
  if (QA_AUTH.checked) return QA_AUTH;
  QA_AUTH.checked = true;
  QA_AUTH.error = '';
  if (!qaLoggedIn()) { QA_AUTH.allowed = false; QA_AUTH.error = '未登录'; return QA_AUTH; }
  QA_AUTH.userId = CLOUD.user.id;
  QA_AUTH.email = CLOUD.user.email || '';
  if (!QA_CFG.allowlistRequired) { QA_AUTH.allowed = true; return QA_AUTH; }
  try {
    if (typeof cloudClient === 'undefined' || !cloudClient || !cloudClient.database) throw new Error('云服务未初始化');
    const { data, error } = await cloudClient.database
      .from(QA_CFG.allowlistTable)
      .select('enabled')
      .eq('user_id', QA_AUTH.userId)
      .maybeSingle();
    if (error) throw error;
    QA_AUTH.allowed = !!(data && data.enabled);
    if (!QA_AUTH.allowed) QA_AUTH.error = '账号不在授权名单';
  } catch (e) {
    QA_AUTH.allowed = false;
    QA_AUTH.error = '名单校验不可用：' + String(e && e.message || e).slice(0, 60);
  }
  return QA_AUTH;
}

function qaResetAuth() { QA_AUTH.checked = false; QA_AUTH.allowed = false; QA_AUTH.error = ''; QA_AUTH.userId = ''; }

function qaBlockedReason() {
  if (!qaEnabled()) return 'AI 问答需要在线上环境使用（本地文件打开时不启用）。';
  if (qaCustomReady()) return '';
  if (QA.modelState === 'disabled') return '平台模型通道未开通（403），也未配置自定义接口；当前显示本地检索参考。可在下方「接口设置」填入自己的 API Key。';
  if (!qaModelReady()) return '尚未配置模型来源。可在下方「接口设置」填入 OpenAI 兼容接口与 API Key。';
  return '';
}

/* ---------- 同义词（业务口径） ---------- */
const QA_SYNONYMS = [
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

function qaExpandTerms(q) {
  const terms = new Set();
  const base = String(q || '').toLowerCase();
  if (!base.trim()) return [];
  /* 英文/数字按整词；中文按「整串 + 2-gram + 3-gram」切分，避免整句无法匹配 */
  const raw = base.match(/[a-z0-9]{2,}|[\u4e00-\u9fa5]{2,}/g) || [];
  raw.forEach(t => {
    if (/^[a-z0-9]+$/i.test(t)) { terms.add(t); return; }
    terms.add(t);
    for (let i = 0; i < t.length - 1; i++) terms.add(t.slice(i, i + 2));
    for (let i = 0; i < t.length - 2; i++) terms.add(t.slice(i, i + 3));
  });
  QA_SYNONYMS.forEach(group => {
    const hit = group.some(w => base.indexOf(w.toLowerCase()) >= 0);
    if (hit) group.forEach(w => terms.add(w));
  });
  return [...terms];
}

/* ---------- 证据索引 ---------- */
function qaParagraphs() {
  if (qaParagraphs.cache && qaParagraphs.cacheLen === BANK.items.length) return qaParagraphs.cache;
  const out = [];
  BANK.items.forEach(item => {
    ['answer', 'steps', 'special'].forEach(sec => {
      (item[sec] || []).forEach((b, i) => {
        const text = String(b && (b.body || b.text) || '').trim();
        if (!text) return;
        out.push({ itemId: item.id, title: item.title, topic: item.topic, pointId: sec + ':' + i, sec, text,
          keywords: (item.keywords || []).map(x => String(x).toLowerCase()),
          phrasings: (item.phrasings || []).map(x => String(x).toLowerCase()) });
      });
    });
  });
  qaParagraphs.cache = out;
  qaParagraphs.cacheLen = BANK.items.length;
  return out;
}

function qaScore(p, terms, q) {
  const t = p.text.toLowerCase();
  let s = 0;
  if (String(q).indexOf(p.itemId) >= 0) s += 6;
  terms.forEach(term => {
    const w = term.toLowerCase();
    if (w.length < 2) return;
    let wgt = w.length >= 4 ? 1.6 : (w.length === 3 ? 1.0 : 0.3);
    if (QA_SYNONYMS.some(g => g.indexOf(w) >= 0)) wgt += 0.7;
    if (t.indexOf(w) >= 0) s += wgt;
    if (p.title.toLowerCase().indexOf(w) >= 0) s += w.length >= 3 ? 0.8 : 0.2;
    /* 精确短语匹配：只认关键词/用户问法字段里的完整词条，泛词不参与，避免抢词误判 */
    if (w.length >= 3 && p.keywords && p.keywords.some(k => k === w)) s += 1.0;
    if (w.length >= 3 && p.phrasings && p.phrasings.some(k => k === w)) s += 1.2;
  });
  /* 关键数字命中加权 */
  const nums = String(q).match(/\d{2,4}/g) || [];
  nums.forEach(n => { if (t.indexOf(n) >= 0) s += 1.2; });
  return s;
}

function qaEvidence(q) {
  const terms = qaExpandTerms(q);
  if (!terms.length) return [];
  const scored = qaParagraphs()
    .map(p => ({ p, s: qaScore(p, terms, q) }))
    .filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s);
  return qaPickEvidence(scored, q);
}

function qaPickEvidence(scored, q) {
  const picked = [];
  const seenItem = {};
  const EXCEPTION = /(狂犬|疫苗|就医|接种|不对外|不可提供|禁止|不得)/;
  for (const x of scored) {
    if (picked.length >= QA_CFG.maxEvidence) break;
    const n = seenItem[x.p.itemId] || 0;
    /* 同条目最多2段；第3段仅在含关键例外且问题确实问到此例外时允许 */
    if (n >= 2 && !(n === 2 && EXCEPTION.test(x.p.text) && EXCEPTION.test(String(q || '')))) continue;
    seenItem[x.p.itemId] = n + 1;
    picked.push({ itemId: x.p.itemId, title: x.p.title, pointId: x.p.pointId, text: x.p.text, score: Math.round(x.s * 10) / 10 });
  }
  /* 问「找谁 / 投诉 / 怎么办」时，在首选条目内补一段处置口径，替换末位证据 */
  const INTENT = /(找谁|投诉|怎么办|怎么处理|如何处理|联系|上报|举报|报警)/;
  const DISPOSE = /(联系|转办|转属地|转交|上报|举报|处置|部门|城管|公安|值班|反馈|处理)/;
  if (picked.length && INTENT.test(String(q || ''))) {
    const main = picked[0].itemId;
    const cand = scored
      .filter(x => x.p.itemId === main && DISPOSE.test(x.p.text) && x.s > 0)
      .sort((a, b) => b.s - a.s)[0];
    if (cand && !picked.some(x => x.pointId === cand.p.pointId)) {
      picked[picked.length - 1] = {
        itemId: cand.p.itemId, title: cand.p.title, pointId: cand.p.pointId,
        text: cand.p.text, score: Math.round(cand.s * 10) / 10
      };
    }
  }
  return picked;
}

/* 用模型改写出的检索词再检索同一份已审核段落 */
function qaEvidenceByTerms(terms, originalQ) {
  const all = new Set(qaExpandTerms(originalQ));
  (terms || []).forEach(t => {
    const base = String(t || '').toLowerCase();
    const raw = base.match(/[a-z0-9]{2,}|[\u4e00-\u9fa5]{2,}/g) || [];
    raw.forEach(x => {
      if (/^[a-z0-9]+$/i.test(x)) { all.add(x); return; }
      all.add(x);
      for (let i = 0; i < x.length - 1; i++) all.add(x.slice(i, i + 2));
      for (let i = 0; i < x.length - 2; i++) all.add(x.slice(i, i + 3));
    });
  });
  const scored = qaParagraphs()
    .map(p => ({ p, s: qaScore(p, [...all], originalQ) }))
    .filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s);
  return qaPickEvidence(scored, originalQ);
}

/* 模型只收到用户问题，不收到任何内部资料 */
async function qaRewriteQuery(question, signal) {
  const sys = '你是检索词生成助手。把用户问题改写成最多3条用于中文全文检索的短词或短语，每行一条。'
    + '不要编号、不要解释、不要标点，每条不超过20字。只输出这些短词。';
  let text = '';
  if (qaCustomReady()) {
    const cfg = qaApiConfig();
    const res = await fetch(cfg.base.replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.key },
      body: JSON.stringify({ model: cfg.model, max_tokens: 80, stream: false, temperature: 0,
        messages: [{ role: 'system', content: sys }, { role: 'user', content: question }] }),
      signal
    });
    if (!res.ok) throw new Error('改写请求 HTTP ' + res.status);
    const j = await res.json();
    text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
  } else if (qaModelReady()) {
    const it = cloudClient.llm.chat.completions.create({ model: QA_CFG.model, stream: true, temperature: 0,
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

function qaMergeEvidence(a, b) {
  const map = new Map();
  [...a, ...b].forEach(e => {
    const old = map.get(e.pointId);
    if (!old || old.score < e.score) map.set(e.pointId, e);
  });
  return [...map.values()].sort((x, y) => y.score - x.score).slice(0, QA_CFG.maxEvidence);
}

/* ---------- 自定义模型接口（DeepSeek 等 OpenAI 兼容端点） ---------- */
const QA_API_KEY_STORE = 'e118.qa.api.v1';

function qaApiConfig() {
  let cfg = null;
  try { cfg = loadJSON(QA_API_KEY_STORE, null); } catch (e) { cfg = null; }
  return {
    mode: cfg && cfg.mode === 'platform' ? 'platform' : 'custom',
    base: (cfg && cfg.base) || 'https://api.deepseek.com',
    model: (cfg && cfg.model) || 'deepseek-chat',
    key: (cfg && cfg.key) || ''
  };
}

function qaSaveApiConfig(patch) {
  const cur = qaApiConfig();
  const next = Object.assign({}, cur, patch || {});
  /* Key 只存本机，不写进产物、不进备份、不上云 */
  saveJSON(QA_API_KEY_STORE, next);
  QA.modelState = 'unknown';
  return next;
}

function qaClearApiKey() {
  const cur = qaApiConfig();
  saveJSON(QA_API_KEY_STORE, Object.assign({}, cur, { key: '' }));
  QA.modelState = 'unknown';
}

function qaHasCustomKey() {
  const c = qaApiConfig();
  return c.mode === 'custom' && !!c.key;
}

async function qaAskCustom(question, evidence, signal) {
  const cfg = qaApiConfig();
  if (!cfg.key) throw new Error('未配置 API Key');
  const sys = '你是校园安全业务知识库的检索助手。只能依据给定证据回答，不得补充证据之外的规则。'
    + '输出三段：第一段「结论」一句话；第二段「适用条件」逐条列；第三段「引用」列出用到的段落 ID，格式 引用：answer:0, steps:1。'
    + '把关键数字、时限、权限、禁止项和例外用 **双星号** 包裹，例如 **50单**、**23:00–08:00**、**必须**、**不得**。'
    + '证据不足时只输出「知识库没有明确答案」。';
  const ctx = evidence.map(e => `[${e.itemId} ${e.pointId}] ${e.text}`).join('\n');
  const res = await fetch(cfg.base.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.key },
    body: JSON.stringify({
      model: cfg.model, stream: true, temperature: 0.2,
      messages: [{ role: 'system', content: sys }, { role: 'user', content: `问题：${question}\n\n证据：\n${ctx}` }]
    }),
    signal
  });
  if (!res.ok) {
    let msg = 'HTTP ' + res.status;
    try { const j = await res.json(); msg = (j && j.error && j.error.message) || msg; } catch (e) { }
    const err = new Error(msg); err.status = res.status; throw err;
  }
  const reader = res.body && res.body.getReader ? res.body.getReader() : null;
  if (!reader) throw new Error('流式读取不可用');
  const dec = new TextDecoder();
  let buf = '', out = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (signal && signal.aborted) throw new Error('已取消');
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      const t = line.trim();
      if (!t || t.indexOf('data:') !== 0) continue;
      const d = t.slice(5).trim();
      if (!d || d === '[DONE]') continue;
      try {
        const j = JSON.parse(d);
        const c = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
        if (c) out += c;
      } catch (e) { }
    }
    if (out.length > 4000) break;
  }
  return out.trim();
}

/* 连通性自检：用最小请求验证地址与 Key */
async function qaPingApi() {
  const cfg = qaApiConfig();
  if (!cfg.base || !cfg.key) return '请先填写接口地址与 API Key';
  try {
    const res = await fetch(cfg.base.replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.key },
      body: JSON.stringify({ model: cfg.model, max_tokens: 4, stream: false, messages: [{ role: 'user', content: 'ping' }] })
    });
    if (res.ok) return '连接正常';
    let msg = 'HTTP ' + res.status;
    try { const j = await res.json(); msg = (j.error && j.error.message) || msg; } catch (e) { }
    return '失败：' + msg;
  } catch (e) {
    return '失败：' + String(e && e.message || e).slice(0, 80);
  }
}

/* ---------- 三态判定 ---------- */
function qaDecide(q, evidence) {
  if (!evidence.length) return { state: 'none', evidence };
  const top = evidence[0].score;
  const asksCondition = /(算不算|是否|能不能|可不可以|需不需要|要不要|什么情况|哪些情况|如果|假如)/.test(q);
  if (top < QA_CFG.minWeak) return { state: 'none', evidence };
  if (top < QA_CFG.minGrounded) return { state: 'need', evidence, ask: asksCondition };
  return { state: 'grounded', evidence };
}

/* ---------- 引用校验 ---------- */
function qaValidCitations(list, evidence) {
  const allow = new Set(evidence.map(e => e.pointId));
  if (!Array.isArray(list)) return [];
  return list.filter(id => allow.has(id));
}

/* ---------- 模型通道（流式） ---------- */
function qaModelReady() {
  return typeof cloudClient !== 'undefined' && cloudClient && cloudClient.llm && cloudClient.llm.chat;
}

function qaCustomReady() {
  const c = qaApiConfig();
  return c.mode === 'custom' && !!c.key && !!c.base;
}

async function qaAskModel(question, evidence, signal) {
  if (qaCustomReady()) return qaAskCustom(question, evidence, signal);
  if (!qaModelReady()) throw new Error('模型通道未初始化');
  const sys = '你是校园安全业务知识库的检索助手。只能依据给定证据回答，不得补充证据之外的规则。'
    + '输出三段：第一段「结论」一句话；第二段「适用条件」逐条列；第三段「引用」列出用到的段落 ID，格式 引用：answer:0, steps:1。'
    + '把关键数字、时限、权限、禁止项和例外用 **双星号** 包裹，例如 **50单**、**23:00–08:00**、**必须**、**不得**。'
    + '证据不足时只输出「知识库没有明确答案」。';
  const ctx = evidence.map(e => `[${e.itemId} ${e.pointId}] ${e.text}`).join('\n');
  const messages = [{ role: 'system', content: sys }, { role: 'user', content: `问题：${question}\n\n证据：\n${ctx}` }];
  const it = cloudClient.llm.chat.completions.create({ model: QA_CFG.model, stream: true, messages, temperature: 0.2 });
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
  QA.q = ''; QA.result = null; QA.error = ''; QA.running = false; QA.mode = ''; QA.openPoint = null;
}

async function qaAsk(q) {
  const question = String(q || '').trim();
  if (!question) return;
  const now = Date.now();
  if (now - QA.lastAt < QA_CFG.rateLimitMs) {
    QA.error = '操作太快，请稍后再试。'; render(); return;
  }
  QA.lastAt = now;

  if (QA.abort) { try { QA.abort.abort(); } catch (e) { } }
  const seq = ++QA.seq;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  QA.abort = ctrl;

  QA.q = question; QA.running = true; QA.error = ''; QA.result = null; QA.mode = '';
  render();

  qaSyncAuth();
  if (qaEnabled() && QA_CFG.allowlistRequired) {
    const auth = await qaCheckAllowlist();
    if (seq !== QA.seq) return;
    if (!auth.allowed) {
      QA.running = false;
      QA.mode = 'denied';
      QA.error = 'AI 问答仅向授权账号开放：' + (auth.error || '未授权') + '。';
      render(); return;
    }
  }

  let evidence = qaEvidence(question);
  let decided = qaDecide(question, evidence);
  QA.rewritten = false;

  /* 弱命中时用模型把问题改写成检索词，再检索同一份已审核清单 */
  if (decided.state !== 'grounded' && (qaCustomReady() || qaModelReady()) && ctrl && !ctrl.signal.aborted) {
    const rewriteCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const rewriteTimer = setTimeout(() => { try { rewriteCtrl && rewriteCtrl.abort(); } catch (e) { } }, 9000);
    try {
      const terms = await qaRewriteQuery(question, rewriteCtrl ? rewriteCtrl.signal : null);
      if (seq !== QA.seq) return;
      clearTimeout(rewriteTimer);
      if (terms.length) {
        const extra = qaEvidenceByTerms(terms, question);
        const merged = qaMergeEvidence(evidence, extra);
        if (merged.length > evidence.length || (merged[0] && evidence[0] && merged[0].score > evidence[0].score)) {
          evidence = merged;
          decided = qaDecide(question, evidence);
          QA.rewritten = true;
        }
      }
    } catch (e) {
      clearTimeout(rewriteTimer);
      /* 改写失败不改变原结果，继续回答流程 */
    }
  }

  /* 未开通模型时：直接给本地检索参考，不伪装成 AI 回答 */
  if (!qaEnabled() || (!qaModelReady() && !qaCustomReady())) {
    QA.running = false;
    QA.mode = 'local';
    QA.result = { state: decided.state, evidence, answer: '', citations: evidence.map(e => e.pointId), local: true, ask: decided.ask };
    render();
    return;
  }

  const timer = setTimeout(() => { if (ctrl) { try { ctrl.abort(); } catch (e) { } } }, QA_CFG.timeoutMs);
  try {
    const text = await qaAskModel(question, evidence, ctrl ? ctrl.signal : null);
    if (seq !== QA.seq) return;                 /* 丢弃迟到响应 */
    clearTimeout(timer);
    const cites = qaValidCitations((text.match(/(?:answer|steps|special):\d+/g) || []), evidence);
    let state = decided.state;
    if (/知识库没有明确答案/.test(text)) state = 'none';
    else if (cites.length || text.length > 30) state = 'grounded';
    QA.result = { state, evidence, answer: text, citations: cites, local: false, ask: decided.ask };
    QA.running = false;
    QA.mode = 'model';
  } catch (e) {
    if (seq !== QA.seq) return;
    clearTimeout(timer);
    QA.running = false;
    QA.mode = 'local';
    QA.modelState = /403|capability_disabled|未开通/.test(String(e && e.message)) ? 'disabled' : QA.modelState;
    QA.error = QA.modelState === 'disabled'
      ? '模型通道未开通（403），以下为本地检索参考。'
      : '模型调用失败，以下为本地检索参考。';
    QA.result = { state: decided.state, evidence, answer: '', citations: evidence.map(e => e.pointId), local: true, ask: decided.ask };
  }
  render();
}

function qaCancel() {
  QA.seq++;
  if (QA.abort) { try { QA.abort.abort(); } catch (e) { } QA.abort = null; }
  QA.running = false;
  render();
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
      <textarea id="qaQ" rows="3" placeholder="例如：有客人到了，名单上查不到，该找谁？">${esc(QA.q)}</textarea>
      <div class="row wrap" style="margin-top:10px">
        <button class="btn btn-primary" data-act="qaAsk" ${QA.running ? 'disabled' : ''}>${QA.running ? '回答中…' : '提问'}</button>
        ${QA.running ? '<button class="btn btn-ghost" data-act="qaCancel">取消</button>' : ''}
        <button class="btn btn-ghost" data-act="qaToSearch" ${QA.q ? '' : 'disabled'}>用同一问题普通检索</button>
      </div>
      ${needLogin ? '<p class="tiny muted" style="margin-top:8px">当前未登录，提问前请先在「数据」页登录。</p>' : ''}
    </div>
    ${QA.error ? `<p class="qa-err small">${esc(QA.error)}</p>` : ''}
    ${r ? qaResultHTML(r) : ''}
    <details class="qa-api qa-api-bottom">
      <summary>连接与授权 <span class="tiny muted">· ${qaChannelText()}</span></summary>
      <div class="qa-api-body">
        <p class="tiny muted">授权：${qaAuthText()}</p>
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
          <span class="tiny muted" style="align-self:center">Key 仅存本机浏览器，不上传、不进备份</span>
        </div>
      </div>
    </details>
  </section>`;
}

function qaCleanAnswer(text) {
  /* 去掉模型回写的内部引用行（依据已在下方列出）与多余空行 */
  return String(text || '')
    .split('\n')
    .filter(l => !/^\s*引用\s*[:：]/.test(l))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function qaRich(text) {
  const NUM = /(\d{1,4}(?:[:：]\d{2})?(?:\s*[–\-~至]\s*\d{1,4}(?:[:：]\d{2})?)?\s*(?:元|单|名|天|小时|分钟|米|个|次|处|层|周|个月|年))/g;
  const KEY = /(必须|不得|严禁|禁止|仅限|不超过|最多|至少|除外|需先|须先)/g;
  const mark = frag => frag
    .replace(NUM, m => '<b class="qa-num">' + m + '</b>')
    .replace(KEY, m => '<b class="qa-key">' + m + '</b>');
  let h = esc(String(text || ''));
  /* 1) **粗体** → qa-hl；2) 仅在非 qa-hl 片段里高亮数字与关键词，避免嵌套 */
  h = h.replace(/\*\*([^*\n]{1,60})\*\*/g, '<b class="qa-hl">$1</b>');
  h = h.split(/(<b class="qa-hl">[\s\S]*?<\/b>)/).map(seg => {
    if (seg.indexOf('<b class="qa-hl">') === 0) return seg;
    return mark(seg);
  }).join('');
  return h;
}

function qaResultHTML(r) {
  const ev = r.evidence || [];
  const cite = new Set(r.citations || []);
  const showState = r.state !== 'grounded';
  return `
  <div class="qa-result">
    ${showState ? `<div class="row wrap" style="gap:8px;margin-bottom:10px">
      <span class="chip ${r.state === 'need' ? 'chip-warn' : ''}">${esc(qaStateLabel(r.state))}</span>
      ${r.local ? '<span class="chip sm">本地检索</span>' : ''}
    </div>` : ''}
    ${r.answer ? `<div class="qa-answer">${qaRich(qaCleanAnswer(r.answer))}</div>` : ''}
    ${r.state === 'need' && r.ask ? '<p class="small" style="margin-top:10px"><b>请先确认：</b>是否已确认、由谁批准、人数与时段——这些会改变结论。</p>' : ''}
    ${r.state === 'none' ? '<p class="small" style="margin-top:10px">资料里没有直接对应的规则。换个说法，或用下方普通检索按关键词查找。</p>' : ''}
    ${ev.length ? `
    <div class="qa-ev">
      <div class="block-h">依据段落 <span class="sub">共 ${ev.length} 段 · 点击打开原文并定位</span></div>
      <ul class="qa-ev-list">
        ${ev.map(e => `<li class="${cite.has(e.pointId) ? 'cited' : ''}">
          <button class="qa-ev-btn" data-act="qaOpenRef" data-id="${esc(e.itemId)}" data-pt="${esc(e.pointId)}">
            <span class="qa-ev-head"><span class="q-id">${esc(e.itemId)}</span><span class="qa-ev-m">${esc(e.pointId)}</span></span>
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

function qaOpenRef(itemId, pointId) {
  QA.openPoint = pointId || null;
  openSheet(itemId);
  if (!pointId) return;
  const node = document.querySelector(`#sheetBody [data-pt="${pointId}"]`);
  if (node) {
    node.classList.add('qa-hit');
    node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setTimeout(() => node.classList.remove('qa-hit'), 2400);
  }
}
