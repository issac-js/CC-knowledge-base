/* ============================================================
   视图层：题库 / 检索 / 数据 + 详情抽屉
   ============================================================ */

let LIB = { q: '', topic: '', sort: 'no' };
let SRCH = { mode: 'fwd', q: '', draft: null, ran: false };
const sheetState = { id: null, opener: null, overflow: '' };

function libItems() {
  let arr = BANK.items.slice();
  if (LIB.topic) arr = arr.filter(i => i.topic === LIB.topic);
  if (LIB.q) {
    const t = LIB.q.toLowerCase();
    arr = arr.filter(i => (i.title + ' ' + i.question + ' ' + i.keywords.join(' ') + ' ' + i.answer.map(a => a.text).join(' ')).toLowerCase().includes(t));
  }
  const order = BANK.topics.map(t => t.id);
  const s = LIB.sort;
  arr.sort((a, b) => {
    if (s === 'no') return a.no - b.no;
    if (s === 'topic') return order.indexOf(a.topic) - order.indexOf(b.topic) || a.no - b.no;
    if (s === 'weak') {
      const ca = PH.cards[a.id] || {}, cb = PH.cards[b.id] || {};
      const aa = ca.a ? ca.c / ca.a : -1, ab = cb.a ? cb.c / cb.a : -1;
      return aa - ab || a.no - b.no;
    }
    if (s === 'recent') {
      const ta = (PH.cards[a.id] || {}).t || 0, tb = (PH.cards[b.id] || {}).t || 0;
      return tb - ta || a.no - b.no;
    }
    return a.no - b.no;
  });
  return arr;
}

function viewLibrary() {
  const arr = libItems();
  const counts = BANK.topics.map(t => ({ ...t, n: BANK.items.filter(i => i.topic === t.id).length }));
  return `
  ${quickEntryHTML()}
  <section class="card">
    <div class="sec-head">
      <div><h2>题库</h2><p class="muted small" style="margin-top:4px">按主题归类，可排序、可检索，点开即是完整答案与解题思路。</p></div>
      <span class="chip chip-brand">${arr.length} 条</span>
    </div>
    <div class="toolbar">
      <div class="searchbox">
        <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input type="search" id="libQ" placeholder="在题库中过滤：标题 / 关键词 / 答案" value="${esc(LIB.q)}">
      </div>
      <select id="libSort" style="width:auto;min-width:132px">
        <option value="no" ${LIB.sort === 'no' ? 'selected' : ''}>按编号</option>
        <option value="topic" ${LIB.sort === 'topic' ? 'selected' : ''}>按主题</option>
        <option value="weak" ${LIB.sort === 'weak' ? 'selected' : ''}>掌握度最低</option>
        <option value="recent" ${LIB.sort === 'recent' ? 'selected' : ''}>最近练习</option>
      </select>
    </div>
    <div class="chips" style="margin-top:13px">
      <button class="chip chip-btn" data-libtopic="" aria-pressed="${!LIB.topic}">全部 ${BANK.items.length}</button>
      ${counts.map(t => `<button class="chip chip-btn" data-libtopic="${esc(t.id)}" aria-pressed="${LIB.topic === t.id}">${esc(t.name)} ${t.n}</button>`).join('')}
    </div>
  </section>

  <section class="card tight">
    ${arr.length ? `<div class="lib-list">${arr.map(i => {
    const st = itemStatus(i.id), c = PH.cards[i.id];
    const acc = accOf(c);
    return `<button class="lib-row" data-open="${i.id}">
        <span class="r-id">${i.id}</span>
        <span>
          <span class="r-title">${esc(i.title)}${(c && c.f) ? '<span class="chip sm chip-warn">标记</span>' : ''}</span>
          <span class="r-sub"><span class="chip sm">${esc(topicName(i.topic))}</span><span>${i.answer.length} 要点 · ${i.steps.length} 步</span>${c && c.a ? `<span>${tsLabel(c.t)}练过</span>` : '<span>未练习</span>'}</span>
        </span>
        <span class="r-right"><span class="dot ${st === 'ok' ? 'ok' : st === 'bad' ? 'bad' : st === 'mid' ? 'warn' : ''}"></span>${acc != null ? acc + '%' : '—'}</span>
      </button>`;
  }).join('')}</div>` : `<div class="empty"><b>没有匹配的条目</b>换个关键词，或清除主题筛选。</div>`}
  </section>`;
}

/* ---------------- 检索 ---------------- */
function searchTerms(q) {
  return String(q).trim().split(/\s+/).filter(Boolean).slice(0, 8);
}
const FIELD_LABEL = { title: '标题', question: '题目', keywords: '关键词', phrasings: '常见问法', answer: '标准答案', steps: '操作步骤', special: '特殊情况' };
const FWD_W = { title: 6, keywords: 5, question: 3.6, phrasings: 3, answer: 2, steps: 1.6, special: 1.3 };
const REV_W = { answer: 6, steps: 4.2, special: 3.2, phrasings: 2.8, question: 1.2, title: 1.2, keywords: 1 };

let SIDX = null;
function gramSet(s) {
  const n = norm(s), out = new Set();
  for (let i = 0; i < n.length - 1; i++) out.add(n.slice(i, i + 2));
  return out;
}
function buildIndex(force) {
  if (SIDX?.bank === BANK && !force) return SIDX;
  const docs = BANK.items.map(item => {
    const fields = {
      title: item.title,
      question: item.question,
      keywords: item.keywords.join(' '),
      phrasings: item.phrasings.join(' '),
      answer: item.answer.map(a => a.text).join('\n'),
      steps: item.steps.map(s => s.text).join('\n'),
      special: item.special.map(s => s.text).join('\n')
    };
    const grams = {};
    Object.keys(fields).forEach(k => { grams[k] = gramSet(fields[k]); });
    const all = new Set();
    Object.values(grams).forEach(g => g.forEach(x => all.add(x)));
    const plain = (fields.title + '\n' + fields.question + '\n' + fields.keywords + '\n' + fields.phrasings + '\n' + fields.answer + '\n' + fields.steps + '\n' + fields.special).toLowerCase();
    return { item, fields, grams, all, plain };
  });
  const df = new Map();
  docs.forEach(d => d.all.forEach(g => df.set(g, (df.get(g) || 0) + 1)));
  const phraseOwners = new Map();
  const titles = new Map();
  for (const doc of docs) {
    const {item} = doc;
    const title = searchPhraseKey(item.title);
    titles.set(title, titles.has(title) ? null : doc);
    for (const phrasing of item.phrasings) {
      const key = searchPhraseKey(phrasing);
      if (!key) continue;
      if (!phraseOwners.has(key)) phraseOwners.set(key, new Set());
      phraseOwners.get(key).add(item.id);
    }
  }
  SIDX = { bank: BANK, docs, df, phraseOwners, titles, N: docs.length };
  return SIDX;
}

function searchPhraseKey(text) {
  return norm(String(text).normalize('NFKC').replace(/^(?:你好[，, ]*|请问[，, ]*)+/u, '').replace(/[。？！?！\s]*谢谢[。？！?！\s]*$/u, ''));
}

// Prefer the detailed procedure over a summary for aliases that name the same
// task. Pairs with genuinely different scopes remain available for clarification.
const SEARCH_SHARED_PHRASE_PRIMARY = new Map([
  ['FAQ-003/FAQ-052', 'FAQ-003'], ['FAQ-011/FAQ-055', 'FAQ-011'],
  ['FAQ-033/FAQ-135', 'FAQ-033'], ['FAQ-040/FAQ-066', 'FAQ-066'],
  ['FAQ-049/FAQ-103', 'FAQ-049'], ['FAQ-051/FAQ-059', 'FAQ-059'],
  ['FAQ-066/FAQ-115', 'FAQ-115'], ['FAQ-068/FAQ-113', 'FAQ-068'],
  ['FAQ-114/FAQ-129', 'FAQ-114']
]);

function searchSharedPhrase(query) {
  const ids = buildIndex().phraseOwners.get(searchPhraseKey(query));
  if (!ids || ids.size < 2) return null;
  return { ids, primary: SEARCH_SHARED_PHRASE_PRIMARY.get([...ids].sort().join('/')) };
}

function searchPreferReviewedPhrasing(query, rows) {
  const index = buildIndex();
  const ids = index.phraseOwners.get(searchPhraseKey(query));
  if (!ids) return rows;
  const primary = ids.size > 1 ? searchSharedPhrase(query)?.primary : [...ids][0];
  const found = new Map(rows.map(row => [row.item.id, row]));
  const reviewed = index.docs.filter(doc => ids.has(doc.item.id)).map(({item, fields}) =>
    found.get(item.id) || { item, fields, best: { f: 'phrasings' }, score: 0 });
  reviewed.sort((a, b) => Number(b.item.id === primary) - Number(a.item.id === primary) || b.score - a.score);
  return [...reviewed, ...rows.filter(row => !ids.has(row.item.id))].slice(0, 20);
}

function exactRows(q, W, numeric = false) {
  const idx = buildIndex();
  const terms = searchTerms(q).map(t => t.toLowerCase());
  const phone = numeric ? searchPhoneKey(q) : '';
  const number = numeric ? new RegExp(`(?:^|[^0-9])${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![0-9])`) : null;
  const matches = (value, term) => phone ? searchTextHasPhone(value, phone) : number ? number.test(value.normalize('NFKC').replace(/[—–−]/g, '-'))
    : value.toLowerCase().includes(term);
  const rows = [];
  idx.docs.forEach(d => {
    let score = 0, bestField = null, bestVal = 0;
    let hit = false, matchAt = 0;
    terms.forEach(t => {
      Object.keys(d.fields).forEach(f => {
        if (matches(d.fields[f], t)) {
          hit = true;
          score += W[f] * 1.4;
          if (W[f] > bestVal) {
            bestVal = W[f]; bestField = f;
            if (number) matchAt = d.fields[f].normalize('NFKC').replace(/[—–−]/g, '-').search(number);
          }
        }
      });
    });
    if (!hit) return;
    if (matches(d.fields.title, terms[0])) score += 10;
    const best = { f: bestField || 'answer', idx: matchAt };
    if (phone) best.text = '匹配号码：' + phone;
    rows.push({ item: d.item, score, best, fields: d.fields });
  });
  rows.sort((a, b) => b.score - a.score);
  return rows.slice(0, 20);
}

function searchLexical(q, mode) {
  const idx = buildIndex();
  const terms = searchTerms(q);
  if (!terms.length) return [];
  const W = mode === 'rev' ? REV_W : FWD_W;
  const raw = q.trim().normalize('NFKC').replace(/[—–−]/g, '-');

  // 纯数字/时间/编号：只做精确子串匹配，避免 “23:00” 被电话号里的 23/00 干扰
  if (/^[+-]?(?:\d{2,}|\d+(?:[.:/-]\d+)+)$/.test(raw)) return exactRows(raw, W, true);
  // 纯英文/缩写（AED、Lenel、Cost Center）：精确匹配优先，命中不足再退回模糊
  if (/^[A-Za-z0-9\-. _/&]{2,}$/.test(raw)) {
    const rows = exactRows(raw, W);
    if (rows.length) return rows;
  }

  const qn = norm(q);
  const qGrams = Array.from(new Set((() => { const s = []; for (let i = 0; i < qn.length - 1; i++) s.push(qn.slice(i, i + 2)); return s; })()));
  const idf = b => Math.log((idx.N + 1) / ((idx.df.get(b) || 0) + 0.6));
  // 只取信息量最高的几个双字片段作为“核心词”，避免口语填充词拉低命中率
  const known = qGrams.filter(b => (idx.df.get(b) || 0) > 0);
  const core = (known.length ? known : qGrams).slice().sort((a, b) => idf(b) - idf(a)).slice(0, 5);
  const qMass = core.reduce((s, b) => s + idf(b), 0) || 1;

  const rows = [];
  idx.docs.forEach(d => {
    let mass = 0, bestField = null, bestVal = 0, matched = 0;
    core.forEach(b => {
      let maxW = 0, field = null;
      Object.keys(d.grams).forEach(f => {
        if (d.grams[f].has(b) && W[f] > maxW) { maxW = W[f]; field = f; }
      });
      if (maxW) {
        matched++;
        mass += idf(b) * maxW;
        if (maxW > bestVal) { bestVal = maxW; bestField = field; }
      }
    });
    let score = (mass / qMass) * 12;
    // 原样短语命中：强信号
    let exact = 0;
    terms.forEach(t => {
      const tt = t.toLowerCase();
      if (tt.length >= 2 && d.plain.indexOf(tt) >= 0) {
        exact++;
        Object.keys(d.fields).forEach(f => { if (d.fields[f].toLowerCase().indexOf(tt) >= 0) score += W[f] * 0.9; });
        if (!bestField) {
          Object.keys(d.fields).forEach(f => { if (d.fields[f].toLowerCase().indexOf(tt) >= 0 && (!bestField || W[f] > W[bestField])) bestField = f; });
        }
      }
    });
    if (exact) score += 6;
    if (d.fields.title.toLowerCase().indexOf(qn) >= 0) score += 8;
    // 长查询只命中一个高频片段时视为噪声（如乱码里夹一个常见词）
    if (qGrams.length >= 3 && matched < 2 && !exact) return;
    if (score < 8) return;
    rows.push({ item: d.item, score, best: { f: bestField || 'answer' }, fields: d.fields });
  });
  rows.sort((a, b) => b.score - a.score);
  return rows.slice(0, 20);
}

// Narrow intent aliases keep nearby procedures (e.g. losing vs finding a card) separate.
function searchAliases(q) {
  const text = String(q || '').normalize('NFKC').toLowerCase();
  const aliases = [];
  const add = (key, pattern) => { if (pattern.test(text)) aliases.push(key); };
  const card = /校园卡|学生卡|学生证|身份卡/.test(text);
  const found = /捡到|拾到|拾获|捡了|拾得|捡着/.test(text);
  const dormNoCard = DORM_SCOPE.test(text) && OMITTED_CARD.test(text);
  if (dormNoCard) aliases.push('宿舍 未带卡');
  else if (card && /自助(?:智能)?(?:服务)?机/.test(text)) aliases.push('校园卡自助智能服务机');
  else if (card && found) aliases.push('遗失校园卡');
  else if (card && /丢了|丢失|遗失|挂失|补卡|补办|重新领/.test(text)) aliases.push('校园卡补办');
  if (card && /刷不开|刷不了|刷不出|刷卡没反应|刷不进去|失效|刷卡失败|刷卡不成功|无法刷卡|突然不能刷/.test(text)) aliases.push('校园卡失效');
  if (!card && found && /物品|东西|包|伞/.test(text)) aliases.push('失物招领');
  const alumni = /校友/.test(text) && /入校|进校|进学校|来校|返校|预约/.test(text) && !/图书馆/.test(text);
  const visitor = /访客|来访|来客|客人|访校|参观|朋友.*来|亲友|家里人|家属|家长/.test(text);
  if (alumni) aliases.push('校友 入校');
  else if (visitor && /访客|进校|进校园|入校|预约|报备|登记|名单|刷不进/.test(text)) {
    aliases.push(/宿舍|住的楼|住宿楼|寝室/.test(text) ? '宿舍访客' : '访客预约');
  }
  add('机动车停车证', /停车(通行|许可证|证)|机动车.*(停放|许可)|私家车.*停车证/);
  const shuttle = /接驳车|校车|校园班车|班车|穿梭巴士/.test(text);
  if (shuttle) aliases.push(/联系|电话|邮箱|找.{0,8}部门|部门.{0,8}负责/.test(text) ? '班车 联系方式' : '校园班车');
  add('图书馆联系', /图书馆.*(联系|电话|邮箱)|借书的地方|图书馆.*找谁/);
  add('IT 技术支持', /校园(网|网络|无线).{0,10}(连不上|用不了|不通|断了)|(?:连不上|无法连接).{0,10}校园(网|无线)|(?:校园|学校).{0,10}(?:wi[ -]?fi|无线网).{0,12}(?:断|连不上|报修)|it.{0,6}(支持|报修|联系)/);
  add('宿舍管理联系', /(?:管理|负责).{0,3}宿舍.{0,5}(?:部门|办公室|老师)|宿管.{0,6}(?:联系|电话|找谁)|住宿.{0,6}(?:管理|联系|找谁)/);
  add('光污染', /光污染|光害|广告屏.{0,8}(太亮|刺眼|眩光)|(?:广告牌|灯箱).{0,6}(?:刺眼|晃眼)/);
  add('Workday 报销', /workday.{0,14}报销|(?:先)?垫.{0,4}(钱|款).{0,25}(费用|报销|报回来)/);
  return [...new Set(aliases)].slice(0, 3);
}

const SEARCH_MINOR = /未成年|未(?:满|到|足)\s*(?:18|十八)\s*(?:周)?岁|(?:18|十八)\s*(?:周)?岁(?:以下|以内)|小孩|儿童|小朋友/u;
const SEARCH_VISIT = /访客|来访|来宾|参观|进校|入校|来校|访校/u;
const SEARCH_VIDEO = /监控|摄像头|摄像机|视频设备/u;
const SEARCH_REPAIR = /报修|报障|故障|坏了|掉线|离线|黑屏|没(?:有)?画面|没(?:有)?信号|失灵|维修|不工作|用不了|不出(?:图|画面)/u;
const SEARCH_CONTACT = /找谁|找哪个|找哪位|联系|谁负责|归谁|打.{0,4}电话|报给|报修|报障/u;
const RECORDING_SCOPE = /(?:(?:学校|校内|校园)(?:里的|内的|的)?)?(?:(?:监控|摄像头|摄像机)(?:录像|视频)?|录像)/gu;
const RECORDING_ACCESS = /调阅|调取|调看|查看|查阅|查|看|调|申请/u;
const RECORDING_PROCEDURE = {
  recording: true,
  missing: '资料里没有找到校园监控录像的调阅申请流程。可以补充地点或用途后再查。',
  rank(text, title) {
    const application = /书面.{0,4}调阅申请|调阅.{0,5}申请表/u.test(text);
    if (application && SEARCH_VIDEO.test(text)) return 2;
    if (!/^.{0,6}监控(?:录像)?调阅申请/u.test(title)) return 0;
    if (application) return 2;
    return /填写.{0,12}(?:申请表|申请单)|审批.{0,12}(?:调取|查看)录像/u.test(text) ? 1 : 0;
  }
};

function asksRecordingProcedure(text) {
  if (!RECORDING_ACCESS.test(text) || !/监控|摄像头|摄像机|校(?:园|内|的).{0,3}录像/u.test(text)) return false;
  // Keep incident-, location-, permission- and purpose-specific questions on their own path.
  const detail = text.replace(RECORDING_SCOPE, '')
    .replace(/怎么|怎样|如何|需要|是否|是不是|要不要|必须|想要|想|要|请问|一下|先|应该|该|在(?:学校|校内|校园)|我|的|吗|呢|提交|填写|提供|手续|申请表|申请单|申请|流程|步骤|走|哪些|什么|调阅|调取|调看|查看|查阅|查|看|填|调|[^\p{L}\p{N}]/gu, '');
  if (!detail) return /怎么|怎样|如何|什么|是否|是不是|要不要|必须|需要|流程|步骤|手续/u.test(text);
  // 「监控调阅」「如何调阅监控」「监控录像怎么调」只有对象和动作，也按调阅流程处理；
  // 带材料、审批、地点等额外条件的问法仍走各自的判定。
  return /^(?:校园|校内)?(?:监控|录像|摄像头|摄像机|监控录像)$/u.test(detail);
}

function recordingApplicationFieldsRule(text) {
  const key = searchPhraseKey(text);
  const request = /^(?:(?:请问)?(?:校园|校内|学校)?监控(?:录像)?(?:调阅|调看|查看|调取)申请(?:表)?|填(?:写)?监控调阅申请(?:表)?|(?:申请|想)看(?:学校|校园|校内)(?:摄像记录|监控录像)时书面申请里|要?提交(?:一份)?书面的?(?:校园|校内)(?:监控|录像)(?:查看|调阅)(?:请求|申请)|(?:用|提交)书面申请(?:调阅|调取|查看)(?:校园|校内)?(?:摄像|校园|监控)?录像)(?:(?:里|中|上)?(?:需要|应该|得|须|要|必须)?(?:写明|写清|写|交代|填写|注明|说明)(?:哪些|什么)(?:内容|信息|要素|事项|条件)?|(?:需要|应该|得|须|要|必须)?(?:写明|写清|填写|注明)用途和什么)(?:吗|呢)?$/u;
  const outside = /校外|外校|(?:其他|别的)(?:学校|校区|校园)/u;
  if (outside.test(key) && request.test(key.replace(outside, ''))) {
    return unsupportedScope('资料里的调阅申请适用于本校，无法确认所问地点的填写要求。');
  }
  if (!request.test(key)) return null;
  return verifiedEntryRule(/^监控(?:录像)?调阅申请$/u,
    [/^申请前提.{0,12}书面调阅申请.{0,15}调阅时间.{0,8}地点.{0,10}(?:使用)?目的/u],
    '资料里没有找到可核对的校园监控调阅申请填写内容。', {parts: [text]});
}

function recordingScopeRule(text) {
  if (!/(?:调阅|调取|查阅|调看).{0,6}(?:监控|录像)|(?:监控|录像).{0,6}(?:调阅|调取|查阅|调看)/u.test(text)) return null;
  const dorm = /宿舍|寝室|璟耀/u.test(text);
  const desk = /(?:^|[^\d])119(?!\d)/u.test(text);
  if (!dorm && !desk) return null;
  const ambiguous = dorm && desk;
  const titleScope = ambiguous ? /宿舍|119/u : dorm ? /宿舍|寝室|璟耀/u : /(?:^|[^\d])119(?!\d)/u;
  const asksApproval = /审批|授权|谁.{0,4}批准/u.test(text);
  return {
    scopedRecording: true,
    bestOnly: !ambiguous,
    clarify: ambiguous ? '请确认是宿舍调阅，还是到 119 咨询的场景。' : '',
    missing: asksApproval ? '找到了调阅相关主题，但资料里没有明确说明该场景的审批或授权。' : '资料里没有找到这个场景的监控调阅流程。',
    rank(source, title) {
      if (!titleScope.test(title) || !/监控.{0,5}调阅|调阅.{0,5}监控/u.test(title)) return 0;
      if (asksApproval && !/审批|授权|批准/u.test(source)) return 0;
      if (!SEARCH_VIDEO.test(source) && !/录像/u.test(source)) return 0;
      return /协助/u.test(source) ? 2 : 1;
    }
  };
}

function entryFactRule(titlePattern, sourcePattern, missing, extra = {}) {
  return { missing, excerpt: true, ...extra,
    rank(source, title) { return titlePattern.test(title) && sourcePattern.test(source) ? 1 : 0; }
  };
}

function reviewedEntryRule(title, required, missing, extra = {}) {
  return entryFactRule(title, new RegExp(required.map(source => source.source).join('|'), 'u'), missing,
    { required, requiredMissing: missing, ...extra });
}

function verifiedEntryRule(title, required, missing, extra = {}) {
  return reviewedEntryRule(title, required, missing, {
    ...extra,
    verifiedAnswer: sources => sources.map(source => source.text).join('\n')
  });
}

const OUTSIDE_CAMPUS = /校外(?!人员|访客|来宾)|外校|海外校区|(?:其他|别的|另一所)(?:学校|校区|校园)|商场|小区/u;

function unsupportedScope(missing) {
  return { missing, rank: () => 0 };
}

const DORM_SCOPE = /宿舍|寝室/u;
const OMITTED_CARD = /(?:未带|没(?:有)?带|没拿|忘(?:了|记)?带).{0,4}卡|卡(?:未带|没(?:有)?带|没拿|忘(?:了|记)?带)|(?:门禁|进).{0,4}没卡|没卡.{0,4}怎么进/u;
const DORM_FEE_REQUEST = /收费|扣费|缴费|交费|罚款|免费|费用|多少钱|(?:要|交|付|收|扣|花)钱/u;
const DORM_ENTRY_REQUEST = /(?:怎么|如何|怎样)(?:进|登记)|还能进|能不能进|能进去|放行|登记|手续/u;
const DORM_FEE_SOURCE = /(?:收费规则|免费).{0,55}(?:\d+\s*元|收费)/u;
const DORM_ENTRY_SOURCE = /身份.{0,25}(?:登记|放行)/u;
const DORM_FEE_TIERS = /^收费规则[（(]一学期统计[）)][:：]\s*前(\d+)次免费[；;]\s*第(\d+)(?:至|到|-)(\d+)次每次(\d+)元[；;]\s*(\d+)次以上每次(\d+)元(并下发警告信)?[。.]\s*(.*)$/u;
const DORM_COUNT_FEE = /^(?:(?:一|本|这个)学期)?(?:第(\d+)次(以上)?|(\d+)次以上|超过(\d+)次)(.*)$/u;

const DORM_CLAUSE_CONTEXT = /^(?:请问|如果|假如|(?:那|这|本)次|这种情况(?:下)?|那|今天|现在|接着|还|我|(?:学生|同学)(?!卡)|(?:在|进|到|回)?(?:宿舍|寝室)(?:楼|门口|门禁|住的同学)?|(?:未带|没(?:有)?带|没拿|忘(?:了|记)?带)(?:校园|学生|门禁)?卡(?:了)?|(?:校园|学生|门禁)?卡(?:未带|没(?:有)?带|没拿|忘(?:了|记)?带)(?:了)?|没卡|先)/u;
const DORM_FEE_CLAUSE = /^(?:(?:要不要|要|会不会|会|是否|需要|需不需要|用不用|收不收|交不交|扣不扣|可不可以|可以|能否|能不能)?(?:收费|扣费|罚款|交钱|付钱|收钱|扣钱|花钱|免费|钱|有费用)|(?:怎么|如何|怎样)(?:收费|扣费|算费用)|(?:每次)?(?:要|交|付|收|扣|花)?多少钱|(?:收费|扣费)多少|(?:登记(?:的)?|的)?(?:收费|扣费)(?:标准|规则)(?:是什么|在哪里|在哪查)?|(?:第几次|从第几次)(?:开始)?(?:收费|扣费)|(?:前)?几次(?:免费|不收费))(?:吗|么|呢)?$/u;
const DORM_ENTRY_CLAUSE = /^(?:(?:怎么|如何|怎样)(?:进去?|登记|办理|放行)|(?:能|能不能|可以|是否可以)(?:进去?|放行)|(?:登记|放行)(?:的)?(?:流程|手续)(?:是什么|怎么走)?|(?:办理|登记)(?:什么|哪些)手续)(?:吗|么|呢)?$/u;

function dormCardClauseText(part) {
  let clause = norm(part.normalize('NFKC')).replace(/缴费|交费/gu, '交钱')
    .replace(/^(?:到|去)(?:宿舍|寝室)?(?:岗亭|值班台)/u, '')
    .replace(/(?:谢谢|谢啦|的话|的情况下)$/u, '');
  // Strip only the known dorm/no-card context at the start of the question.
  // Any remaining operation must match the entire request, not just a fee word.
  while (DORM_CLAUSE_CONTEXT.test(clause)) clause = clause.replace(DORM_CLAUSE_CONTEXT, '');
  return clause;
}

function dormCardFeeCount(clause) {
  const match = DORM_COUNT_FEE.exec(clause);
  if (!match) return null;
  const [, nth, above, atLeast, greaterThan, rest] = match;
  const request = dormCardClauseText(rest);
  if (request && !DORM_FEE_CLAUSE.test(request) && !/^(?:扣费|收费|费用|罚)(?:标准|规则)?(?:是多少|是多少元|要多少|多少钱|吗|呢)$/u.test(request)) return null;
  const count = Number(nth || atLeast || greaterThan);
  return Number.isSafeInteger(count) && count > 0 ? { count, range: Boolean(above || atLeast || greaterThan) } : null;
}

function dormCardClause(part) {
  const clause = dormCardClauseText(part);
  if (!clause) return 'context';
  if (DORM_FEE_CLAUSE.test(clause) || /^(?:第)?几次开始(?:罚款|收费|扣费)(?:吗|呢)?$/u.test(clause) || dormCardFeeCount(clause)) return 'fee';
  if (DORM_ENTRY_CLAUSE.test(clause)) return 'entry';
  return null;
}

function dormFeeText(sources, countRequest) {
  const fee = sources.find(source => DORM_FEE_SOURCE.test(source.text));
  const match = fee && DORM_FEE_TIERS.exec(fee.text.normalize('NFKC'));
  if (!match) return countRequest ? '' : sources.map(source => source.text).join('\n');
  const [free, firstPaid, lastPaid, middleAmount, upperBoundary, upperAmount] = match.slice(1, 7).map(Number);
  if (![free, firstPaid, lastPaid, middleAmount, upperBoundary, upperAmount].every(Number.isSafeInteger)
    || free < 1 || firstPaid !== free + 1 || lastPaid < firstPaid || upperBoundary !== lastPaid) return '';
  const warning = match[7] ? '，并下发警告信' : '';
  const {count, range} = countRequest || {};
  let note = '';
  if (count && !range) {
    const charge = count <= free ? '免费' : count <= lastPaid ? `收费 ${middleAmount} 元` : `收费 ${upperAmount} 元${warning}`;
    note = `按同一学期内宿舍未带卡登记次数，第 ${count} 次${charge}。`;
  }
  const tiers = `收费规则（每学期独立统计）：前 ${free} 次免费；第 ${firstPaid} 至 ${lastPaid} 次每次 ${middleAmount} 元；第 ${lastPaid + 1} 次起每次 ${upperAmount} 元${warning}。`;
  return [note, ...sources.map(source => source === fee ? tiers + match[8] : source.text)].filter(Boolean).join('\n');
}

function dormCardParts(text) {
  return text.split(/[，,。；;？！?!\n]|以及|并且|然后|还有|另外|顺便问/u).flatMap(part => {
    if (/^(?:那|这次)?登记(?:流程|方式)?和(?:收费|扣费)(?:规则|标准)?分别(?:是什么|怎么(?:办|查))(?:吗|呢)?$/u.test(norm(part)))
      return ['登记流程', '收费规则'];
    for (const marker of part.matchAll(/还(?:要|需|能|可|会|收费)/gu)) {
      const prefix = part.slice(0, marker.index);
      const kind = dormCardClause(prefix);
      if (kind === 'fee' || kind === 'entry') return [prefix, part.slice(marker.index)];
    }
    return [part];
  });
}

function dormCardFreeAllowanceRule(text) {
  const key = searchPhraseKey(text);
  const request = /^(?:本学期|每学期)?(?:在册住宿学生|住校生|学生)?(?:(?:头|前)(?:几|多少)(?:回|次))?(?:未带|没(?:有)?带|忘(?:了|记)?带?)(?:校园|学生)?卡(?:(?:进|入|回)(?:宿舍|寝室))?(?:的)?(?:(?:头|前)?(?:几|多少)(?:回|次)(?:免费|不收费|不用(?:交|缴)钱)|免费登记(?:有)?(?:几|多少)次|不用(?:交|缴)钱)(?:吗|呢)?$/u;
  if (!request.test(key) || !/免费登记|(?:几|多少)(?:回|次)/u.test(key)) return null;
  return verifiedEntryRule(/宿舍.{0,6}未带卡/u, [DORM_FEE_SOURCE],
    '资料里没有找到可核对的宿舍未带卡免费次数。');
}

function dormCardLookupRule(text) {
  if (!OMITTED_CARD.test(text) || /挂失|被盗|被偷|丢卡|遗失|丢失|补卡|借卡|转借|代刷|审批/u.test(text)) return null;
  const parts = dormCardParts(text);
  const countRequests = parts.map(part => dormCardFeeCount(dormCardClauseText(part))).filter(Boolean);
  const fee = DORM_FEE_REQUEST.test(text) || countRequests.length > 0;
  const entry = DORM_ENTRY_REQUEST.test(text);
  if (!DORM_SCOPE.test(text) && !fee) return null;
  if (!fee && !entry) return null;
  if (fee && (OUTSIDE_CAMPUS.test(text) || /教学楼|图书馆|实验室|体育馆|办公室|教学区|教职工|校友/u.test(text))) {
    return unsupportedScope('资料只说明了学生进入宿舍时未带卡的收费规则，无法确认所问场所或身份是否适用。');
  }
  const counted = countRequests.length > 0;
  const required = [(entry || counted) && DORM_ENTRY_SOURCE, fee && DORM_FEE_SOURCE].filter(Boolean);
  const unsupported = parts.some(part => !dormCardClause(part)) || countRequests.length > 1;
  return entryFactRule(/宿舍.{0,6}未带卡/u, fee && (entry || counted) ? /收费规则|免费|身份/u : required[0],
    '资料里没有找到宿舍未带卡的对应规则。', {
      required,
      requiredMissing: '找到了相关条款，但还缺少你问到的另一部分依据。可以分开查登记方式和收费标准。',
      clarify: unsupported ? '找到了宿舍未带卡的登记或收费规则，但你问的具体条件缺少对应依据。请把那个条件单独提问，或打开原文核对。' : '',
      followup: unsupported && parts.some(part => dormCardClause(part) === 'fee')
        ? { question: '宿舍未带卡的收费规则？', ref: 'FAQ-008/answer:1' } : undefined,
      verifiedAnswer: fee ? sources => dormFeeText(sources, countRequests[0]) : undefined,
      parts,
      supportsClause(part, passages) {
        const kind = dormCardClause(part);
        const source = kind === 'fee' ? DORM_FEE_SOURCE : kind === 'entry' ? DORM_ENTRY_SOURCE : null;
        return Boolean(source && passages.some(p => source.test(p.text)));
      }
    });
}

function groupVisitSplitRule(text) {
  const visitor = /访客|来访|客人|亲友|参观|访校|团体|来(?:看|逛)学校/u.test(text);
  const split = /拆分|拆开|拆成|分组|分成.{0,6}(?:组|拨|批)|借.{0,12}名额|分批.{0,12}名额/u.test(text);
  const group = /团体|多人|学生|超过\s*(?:3|三)|(?:[4-9]|\d{2,}|[四五六七八九十多])\s*(?:个|位|名|人)|(?:访客|来访者|客人|亲友)有?\s*(?:[4-9]|\d{2,}|[四五六七八九十多])/u.test(text);
  const differentForms = /(?:分成|拆成)(?:不同|多|几|数个)(?:张|个|份)?个人登记(?:单|表)?/u.test(text);
  const borrowedQuota = /(?:借|借用).{0,12}(?:访客|登记)(?:额度|名额)/u.test(text)
    && /(?:同一|同个)(?:队|组|批|团|群)/u.test(text);
  if ((split || differentForms || borrowedQuota) && visitor && OUTSIDE_CAMPUS.test(text)) {
    return unsupportedScope('资料仅说明本校的学生访客拆分登记规则，无法核对所问校外场所。');
  }
  if (!visitor || !(split || differentForms || borrowedQuota || (group && /分开.{0,3}(?:约|登记|报备)|分别.{0,3}(?:登记|预约|报备)|各自.{0,8}名额/u.test(text)))) return null;
  const clarify = /教职工|教师|老师|校友|员工/u.test(text)
    ? '资料里找到的是学生访客拆分登记的规定。请确认负责登记的是学生还是其他身份。' : '';
  return entryFactRule(/访客.{0,10}团体参观/u, /拆分.{0,8}(?:登记|团体)|团体.{0,12}拆分/u,
    '资料里没有找到学生访客拆分登记的规定。', {
      clarify,
      parts: /^(?:[四五六七八九十]|[4-9]|\d{2,})个人来(?:看|逛)学校[，,]把他们分批用(?:几个|多个|不同)学生的名额登记(?:可行|可以)吗[?？]?$/u.test(text) ? [text] : undefined
    });
}

function cardFailureChoiceRule(text) {
  if (!/校园卡|学生卡/u.test(text) || !/刷.{0,6}没反应|刷不进|刷不了|刷卡失败|失效/u.test(text) ||
      !/先.{0,4}(?:查|看|核对).{0,6}权限/u.test(text) || !/还是.{0,6}(?:补卡|补办)/u.test(text)) return null;
  const diagnose = /分.{0,6}层排查|(?:核查|查看|检查).{0,24}权限/u;
  const repair = /根据.{0,8}(?:故障|原因).{0,10}(?:补卡|补办)/u;
  return entryFactRule(/校园卡失效排查流程/u, new RegExp(`${diagnose.source}|${repair.source}`, 'u'),
    '资料里没有找到这个刷卡故障对应的排查或补卡依据。', { required: [diagnose, repair] });
}

function shuttleLostPropertyRule(text) {
  const lost = /失物|遗失|遗落|丢(?:失|了)|落(?:在|了|车里|车上)|掉了/u.test(text);
  if (!lost || !/联系|电话|找谁|招领|怎么处理|哪里问/u.test(text)) return null;
  const taxi = /出租车|的士|网约车/u.test(text);
  if (taxi && !/班车|接驳车|校车/u.test(text) && !/滴滴/u.test(text)) {
    const company = text.match(/强生|大众|锦江|海博|巴士/u)?.[0];
    return {
      missing: '资料里没有找到这家出租车公司的失物联系方式。',
      excerpt: true,
      clarify: company || /失物招领|联系表/u.test(text) ? '' : '请补充出租车公司名称，或说明是否通过网约车平台叫车。',
      rank(source) {
        if (!/出租车.{0,8}失物/u.test(source)) return 0;
        if (company) return source.includes(company) ? 2 : 0;
        return /\d(?:[\d -]{5,})\d/u.test(source) ? 2 : 0;
      }
    };
  }
  if (!/班车|接驳车|校车/u.test(text)) return null;
  const isEastChina = /ECNU|华师大|华东师大/iu.test(text);
  const isDorm = /宿舍|璟耀|前滩/u.test(text);
  const route = isEastChina === isDorm ? null : isEastChina ? /ECNU|华师大|华东师大/iu : /前滩.{0,6}宿舍班车|宿舍班车/u;
  return {
    missing: '资料里没有找到这个班车场景的失物招领联系方式。',
    clarify: !route && /电话|号码/u.test(text) ? '请确认是哪条班车线路，再核对对应失物招领电话。' : '',
    rank(source) {
      if (!/班车.{0,8}失物|失物.{0,8}班车/u.test(source) || !/联系|电话/u.test(source)) return 0;
      if (route) return route.test(source) ? 2 : 0;
      return /班车失物.{0,55}调度.{0,28}(?:ECNU|华师大)/iu.test(source) ? 2 : 1;
    }
  };
}

const RESIDENCE_EXPIRED = /错过.{0,10}(?:续期|续证|续办)(?:日期|期限|截止日)|过期|过(?:了)?截止日|已(?:经)?到期|过(?:了)?有效期|有效期.{0,3}(?:已过|过了)|已(?:经)?(?:失效|作废)|(?:失效|作废)(?:了|后|还能|怎么|如何)|到期.{0,6}(?:没(?:有)?|未|一直未)(?:续|更新)/u;

function residenceValidityRule(text) {
  if (!/居住证/u.test(text) || !(/续期|续签|续证|续办|更新|有效期|时效|失效|作废/u.test(text) || RESIDENCE_EXPIRED.test(text))) return null;
  const beforeExpiry = /^(?:上海)?居住证(?:还未|未|尚未|还没)过期,?(?:能不能|是否可以|可不可以|能否|可以|能)(?:办|办理|进行)?线上续(?:证|办|期)(?:吗|呢)?$/u;
  if (beforeExpiry.test(searchPhraseKey(text))) {
    return verifiedEntryRule(/居住证.{0,8}办理/u, [/到期前.{0,18}线上续证/u],
      '资料里没有找到到期前线上续证的说明。', {parts: [text]});
  }
  const expired = RESIDENCE_EXPIRED.test(text)
    && !/(?:没(?:有)?|未)(?:过期|过(?:有效期|截止日)|失效|作废)|还没到期|尚未到期/u.test(text);
  if (/代办|代为办理|替我办理|报销|承担费用|垫付|代付/u.test(text)) {
    const rule = unsupportedScope('现有资料说明了居住证的有效期和续办规则，但未核实你问到的代办或费用承担条件。');
    if (expired) rule.followup = { question: '居住证过期后怎么办？', ref: 'FAQ-019/special:1' };
    return rule;
  }
  if (/材料|凭证|身份证|链接|网址|电话|地址|费用|收费|提前|几天/u.test(text)) return null;
  const valid = /(?:有效期|时效).{0,6}(?:多久|多长|多少|几年)|(?:多久|多长).{0,4}(?:有效期|时效)|有效期.{0,4}是/u.test(text);
  const duration = /有效期.{0,10}\d+\s*(?:[年月天]|日)/u;
  const after = /过期.{0,28}(?:失效|重新)/u;
  const renew = /(?:到期前|有效期).{0,18}(?:续期|续证)/u;
  const asksRegistration = part => /登记.{0,8}(?:多久|多长|几个月)|(?:多久|多长|几个月).{0,10}(?:才能|方可).{0,4}(?:办理|申领)/u.test(part);
  const registration = /居住登记满\d+个月.{0,10}(?:申领|办理)/u;
  const firstApplication = asksRegistration(text);
  const required = [];
  if (firstApplication) required.push(registration);
  if (valid || (firstApplication && expired)) required.push(duration);
  if (expired) required.push(after);
  if (!required.length) required.push(renew);
  const procedure = text.match(/加急|免预约|代办|代签|上门办|邮寄|补办费/u)?.[0];
  if (procedure) required.push(new RegExp(procedure, 'u'));
  return entryFactRule(/居住证.{0,8}办理/u, new RegExp(required.map(re=>re.source).join('|'), 'u'),
    '资料里没有找到能核对的居住证有效期或后续办理说明。', {
      required,
      supportsClause(part, passages) {
        if (asksRegistration(part)) return passages.some(p => registration.test(p.text));
        if (/有效期|时效/u.test(part) && /多久|多长|多少|几年/u.test(part))
          return passages.some(p => duration.test(p.text));
        if (RESIDENCE_EXPIRED.test(part) && /怎么办|怎么|如何|重新|还能/u.test(part))
          return passages.some(p => after.test(p.text));
        return false;
      }
    });
}

function practicalLookupRule(text) {
  const resident = residenceValidityRule(text);
  if (resident) return resident;
  const lookup = groupVisitSplitRule(text) || dormCardFreeAllowanceRule(text) || dormCardLookupRule(text) || cardFailureChoiceRule(text) || shuttleLostPropertyRule(text);
  if (lookup) return lookup;
  if (/毕业/u.test(text) && /门禁|校园卡.{0,5}(?:进门|开门)|刷卡.{0,4}进/u.test(text)
    && /多久|截止|到什么时间|什么时候|哪天|还能用/u.test(text)) {
    const otherStatus = /硕士|研究生|博士|延毕/u.test(text);
    const ordinary = /本科.{0,18}门禁权限.{0,10}\d+\s*月\s*\d+\s*日/u;
    const exception = /延毕.{0,18}另行确认/u;
    const refs = /延毕/u.test(text) ? [ordinary, exception] : [ordinary];
    return entryFactRule(/毕业生.{0,6}门禁权限/u, new RegExp(refs.map(rule => rule.source).join('|'), 'u'),
      '资料里没有找到毕业后校园卡门禁权限的截止说明。', {
        required: refs,
        clarify: otherStatus ? '现有条款写的是本科大四学生。请单独核对你的毕业类别和门禁期限。' : ''
      });
  }
  if (/烟感|烟雾报警器/u.test(text) && /巡检|日常检查/u.test(text)) {
    return entryFactRule(/消防安全管理.{0,14}巡检/u, /巡检.{0,35}烟感/u,
      '资料里没有找到烟感是否纳入日常巡检的规定。');
  }
  if (/宿舍|住宿楼|学生公寓/u.test(text) && /物业/u.test(text) && SEARCH_CONTACT.test(text)) {
    const namedSite = /璟耀/u.test(text);
    return entryFactRule(/宿舍.{0,18}物业.{0,12}联系/u, /璟耀物业管理处.{0,30}(?:位置|地址)|(?:物业事务.{0,8}联系).{0,12}璟耀物业/u,
      '资料里没有找到相符的宿舍物业联系方式。', {
        bestOnly: true,
        clarify: namedSite ? '' : '请补充宿舍楼名或地址，便于确认负责的物业。'
      });
  }
  if (/宿舍|室友|寝室/u.test(text) &&
      /噪音|噪声|太吵|很吵|一直(?:有人)?吵|扰民|(?:半夜|深夜|夜里|夜间|晚上).{0,10}(?:放歌|放音乐|喧哗)/u.test(text)) {
    return entryFactRule(/宿舍.{0,6}噪音/u, /处置顺序|第一次.{0,12}(?:劝|提醒)|了解噪音.{0,45}提醒/u,
      '资料里没有找到宿舍噪音的处理方式。');
  }
  return null;
}
const MONITOR_REPAIR = {
  excerpt: true,
  bestOnly: true,
  missing: '资料里没有找到监控故障的报修联系方式。可以补充设备或故障情况再查。',
  rank(text, title) {
    if (/报修.{0,12}联系人|维修.{0,12}联系人/u.test(title)
      && /^(?:监控|摄像头|摄像机)[：:]/u.test(text)
      && /联系|(?<!\d)\d{8,11}(?!\d)/u.test(text)) return 2;
    return text.split(/[。！？；\n]/u).some(sentence => SEARCH_VIDEO.test(sentence)
      && /报修|联系.{0,10}(?:部门|负责人|值班)/u.test(sentence)) ? 1 : 0;
  }
};
function visitorGuardianshipRule(question) {
  if (OUTSIDE_CAMPUS.test(question)) {
    return unsupportedScope('资料里没有找到适用于你所问学校或地点的未成年访客监护规定。');
  }
  if (/宿舍|寝室|住宿楼/u.test(question)) {
    return unsupportedScope('这份资料无法核对未成年访客进宿舍的监护条件，请向宿舍管理方确认。');
  }
  const asksStudent = /学生.{0,8}(?:监护人|担任监护)/u.test(question);
  const studentRestriction = /学生.{0,12}(?:不得|不能).{0,14}监护人/u;
  const adultRequirement = /(?:必须|须|需要).{0,14}(?:成年监护人|成年人).{0,6}陪同/u;
  return {
    excerpt: true,
    bestOnly: true,
    missing: '资料里没有找到未成年访客的监护要求。可以补充是个人访客还是活动来宾。',
    rank(text, title) {
      if (!SEARCH_VISIT.test(title) && !SEARCH_VISIT.test(text)) return 0;
      const scoped = this.excerptFormat(text);
      if (asksStudent) return studentRestriction.test(scoped) ? (adultRequirement.test(scoped) ? 1 : 2) : 0;
      return adultRequirement.test(scoped) ? 1 : 0;
    },
    excerptFormat(text) {
      return text.split(/(?<=[。！？；])|\n/u).filter(sentence => SEARCH_MINOR.test(sentence)
        && (asksStudent ? studentRestriction : adultRequirement).test(sentence)).join('').trim();
    }
  };
}

const MISSING_CARD = /未带|没带|忘(?:了)?带/u;
const COUNTED_FEES = /收费|扣费/u;
const UNREPORTED_CARD = /(?:还没|没有|尚未|未完成|没|未|忘了)挂失/u;
function lostCardFeeRule(text) {
  if (/怎么收费|怎么扣费|多少钱|收费多少|扣费多少|收费标准|收费金额/u.test(text)) return null;
  const question = text.split(/[。！？；\n]/u).find(part => /挂失/u.test(part) && MISSING_CARD.test(part)
    && COUNTED_FEES.test(part) && /计入|统计|累计|算|记|次数/u.test(part));
  if (!question) return null;
  const unreported = UNREPORTED_CARD.test(question);
  return {
    missing: '资料里没有找到这个挂失状态下，未带卡是否计入收费次数的说明。',
    rank(source) {
      return source.split(/[。！？；\n]/u).some(sentence => /挂失/u.test(sentence)
        && MISSING_CARD.test(sentence) && COUNTED_FEES.test(sentence)
        && /计入|统计|累计|算|次数/u.test(sentence)
        && UNREPORTED_CARD.test(sentence) === unreported) ? 1 : 0;
    }
  };
}

const TRANSPORT_CLARIFY = '你想联系校园班车、访客车辆还是停车服务？可以补充路线、地点或要办的事。';
const TRANSPORT_CONTACT = {
  missing: TRANSPORT_CLARIFY,
  clarify: TRANSPORT_CLARIFY,
  rank(source) {
    return /班车|接驳|停车场|停车服务|访客车辆/u.test(source)
      && /联系|咨询|电话|邮箱/u.test(source) ? 1 : 0;
  }
};

function asksGeneralTransportContact(text) {
  if (!/交通/u.test(text) || !/找谁|联系|咨询|电话|邮箱/u.test(text)) return false;
  return !text.replace(/交通|校园|学校|服务|业务|要问|怎么|如何|在哪儿?|哪里|咨询|联系|电话|邮箱|找谁|要|谁|我|想|一下|方式|方法|可以|能|查|的|吗|呢|[^\p{L}\p{N}]/gu, '');
}

const CLINIC_DISTRICT = /浦东|黄浦|徐汇|静安|长宁|普陀|虹口|杨浦|闵行|宝山|嘉定|松江|青浦|奉贤|金山|崇明/u;
const CLINIC_LOCATION = /门诊|医院|接种点/u;
const CLINIC_INJURY = /犬伤|狂犬(?:病)?疫苗|动物(?:致伤|咬伤)|(?:猫|狗|犬).{0,4}(?:咬|抓)/u;

function clinicAddresses(text) {
  const compact = String(text).normalize('NFKC').replace(/\s+/gu, '')
    .replace(/上海市|(?:浦东新区|(?:黄浦|徐汇|静安|长宁|普陀|虹口|杨浦|闵行|宝山|嘉定|松江|青浦|奉贤|金山|崇明)区)|请问|请查(?:一下)?|我想查|我想问|想问|这个|那个|坐落于|位于|地址(?:在|是|为)?|设在|就在|在(?=[\p{Script=Han}]{1,12}(?:路|街|道|巷)\d)/gu, ' ');
  return [...new Set(compact.match(/[\p{Script=Han}]{1,12}(?:路|街|道|巷)\d{1,6}(?:号|弄)/gu) || [])];
}

function clinicAreaText(text, addresses) {
  return addresses.reduce((value, address) => value.replace(address, ''),
    text.normalize('NFKC').replace(/\s+/gu, ''));
}

function clinicFocusedRule(text) {
  const addresses = clinicAddresses(text);
  const injury = CLINIC_INJURY.test(text) && /门诊|医院|接种点|地址|电话|在哪|哪里|哪儿|去哪|到哪|几点|开放/u.test(text);
  const international = /国际生|国际学生|GeoBlue/iu.test(text) && CLINIC_LOCATION.test(text)
    && /就医|急诊|首选|哪儿|哪里|哪家|地址/u.test(text) && !/报销|理赔|保险费/u.test(text);
  if (!injury && !international && !(addresses.length && CLINIC_LOCATION.test(text))) return null;
  if (/(?:有(?:没有|无)?|还剩|能挂到|还能挂|是否有)(?:空|剩余)?(?:号源|号|名额)|排队.{0,8}(?:多久|多少|几人)/u.test(text)) {
    return unsupportedScope('知识库的门诊资料无法核对实时号源或排队时间，请查看门诊当前挂号信息。');
  }
  const namedHospital = injury && text.trim().replace(/^(?:请问|我想问|在|去|到)\s*/u, '')
    .match(/^([\p{Script=Han}]{2,12}?医院)/u)?.[1];
  const institution = namedHospital && !/哪|什么|这家|那家|某家/u.test(namedHospital) ? namedHospital : '';
  const vaccine = injury && /疫苗|接种|打针/u.test(text);
  const district = injury || addresses.length
    ? clinicAreaText(text, addresses).match(CLINIC_DISTRICT)?.[0]
    : '';
  const emergency = !injury && /急诊|国际(?:生|学生)|GeoBlue/iu.test(text);
  const phone = /电话|联系方式|怎么联系/u.test(text);
  const timings = /几点|开放|营业|服务时间|24小时/u.test(text);
  const phoneField = /(?:电话|联系方式)[：:\s]*(\+?\d[\d ()-]{6,}\d)/u;
  const phoneOnly = phone && !/地址|在哪|哪里|哪儿|去哪|到哪|以及|还有/u.test(text) && !timings;
  const supportedLookup = injury && !/今天|明天|现在|节假日|预约|排队|收费|费用|携带|医保|报销|理赔|线上/u.test(text);
  return {
    bestOnly: true,
    excerpt: supportedLookup,
    excerptFormat: phoneOnly ? source => '门诊电话：' + source.match(phoneField)[1] : undefined,
    clarify: injury && !district && !addresses.length && !institution ? '资料中找到可核对的点位。你想查哪个区？' : '',
    missing: vaccine ? '资料里没有确认这个范围内的狂犬疫苗接种点。可补充区名或完整地址再查。'
      : '资料里没有找到与你问的地区、地址及门诊类型相符的记录。可补充区名或完整地址再查。',
    rank(source) {
      if (!CLINIC_LOCATION.test(source)) return 0;
      if (institution && !source.includes(institution)) return 0;
      const points = clinicAddresses(source);
      if (addresses.length && !addresses.every(address => points.includes(address))) return 0;
      if (district && !clinicAreaText(source, points).includes(district)) return 0;
      if (phone && !phoneField.test(source)) return 0;
      if (timings && !/服务时间|开放时间|营业时间/u.test(source)) return 0;
      if (vaccine && (!/狂犬(?:病)?疫苗.{0,10}接种|接种.{0,10}狂犬(?:病)?疫苗/u.test(source)
        || /(?:(?:不|未)(?:提供|开展|接种)|没有|无法).{0,8}(?:接种|疫苗)/u.test(source))) return 0;
      if (injury && !vaccine && !/犬伤.{0,8}门诊|动物(?:致伤|咬伤).{0,8}(?:处置|门诊)/u.test(source)) return 0;
      if (emergency && !/急诊|国际(?:生|学生)|GeoBlue/iu.test(source)) return 0;
      return points.length === 1 && /(?:门诊|接种点)\s*[:：]/u.test(source) ? 2 : 1;
    }
  };
}

const SEARCH_REVIEWED_ENGLISH = [
  [/^(?:after reporting (?:my|a) (?:campus|student|nyu) card (?:as )?lost and applying for (?:a |the )?replacement[, ]+)how long (?:is (?:card )?production|does (?:card )?production take)$/iu, '补办校园卡要多久'],
  [/^(?:can|may) (?:an|my) authori[sz]ed (?:person|representative) (?:collect|pick up) (?:my|the|a) (?:replacement|reissued) (?:campus|student|nyu) card$/iu, '授权人员可以代为领取补办校园卡吗'],
  [/^(?:can|may) (?:a|the) (?:residence hall|dormitory|dorm) (?:visitor|guest) (?:walk around|move around|be inside) without (?:the|their) (?:resident|host)$/iu, '宿舍访客需要住户陪同吗'],
  [/^(?:what is|what's) (?:the )?height limit (?:in|at|for) (?:the )?campus underground (?:car park|garage|parking garage)$/iu, '前滩校内车库入口限高是多少'],
  [/^(?:is|do i need) (?:prior )?(?:airspace|flight) approval(?: required)? for (?:a )?(?:small|micro|lightweight) drone (?:at|on|in) (?:the )?qiantan campus$/iu, '前滩校区小型无人机需要审批吗'],
  [/^who (?:may|can|is allowed to) (?:enter|access) (?:the )?(?:exterior|outer|outdoor) terrace$/iu, '外露台平时能进的是什么人'],
  [/^(?:can|may) (?:a )?student(?:'s)? (?:badge|card|campus card) (?:unlock|open|access) (?:the )?(?:inner|interior) terrace(?: during (?:open|opening) hours)?$/iu, '内露台在开放时段是否只有教职工能刷卡'],
  [/^who (?:handles|takes|receives) (?:a )?(?:found|lost) (?:power strip|extension strip) (?:that )?(?:does not meet|doesn't meet|fails to meet) (?:the )?(?:national|chinese national) standards?$/iu, '非国标拖线板怎么处理'],
  [/^who (?:handles|takes|receives) (?:a )?found power bank$/iu, '捡到的充电宝交给谁'],
  [/^what happens to (?:an )?unclaimed power bank after (?:a|one) month$/iu, '充电宝无人认领怎么办'],
  [/^what (?:must|should|do) i (?:need to )?include in (?:a )?written (?:request|application) to (?:review|view) (?:campus|school) (?:cctv|surveillance) (?:footage|recordings?)$/iu, '监控调阅申请要写什么内容'],
  [/^(?:what (?:is|are) the (?:procedure|steps)|what (?:do|should) i do) after (?:my|a|the) shanghai residence permit has (?:already )?expired$/iu, '居住证过期后怎么办'],
  [/^how many (?:dorm|dormitory|residence hall) (?:entries|visits) without (?:my|a|the) (?:campus|student|nyu) card (?:are|remain) free (?:each|per) semester$/iu, '宿舍未带卡前几次免费'],
  [/^(?:can|may) students (?:split|divide) (?:a|the) (?:tour|visitor) group (?:across|into) (?:multiple|separate) individual (?:visitor )?registrations$/iu, '学生能拆分团体访客登记吗']
];

function searchReviewedEnglishWithExtra(text) {
  if (!/^[a-z]/iu.test(text)) return false;
  for (const boundary of text.matchAll(/[,;.!?]|\s+(?:and|also|or)\s+/giu)) {
    const prefix = text.slice(0, boundary.index).trim();
    const extra = text.slice(boundary.index + boundary[0].length).trim();
    if (extra && SEARCH_REVIEWED_ENGLISH.some(([test]) => test.test(prefix))) return true;
  }
  return false;
}

// Map complete requests so that added conditions cannot disappear during normalization.
const SEARCH_ENGLISH = [
  [/^(?:where (?:is|are|can i find) (?:the )?(?:aed(?:s)?|defibrillator(?:s)?)|(?:campus )?aed locations?)(?: on campus| in (?:the )?campus)?$/iu, '校内AED除颤仪在哪'],
  [/^where (?:are|can i find) (?:the )?(?:aed units|automatic external defibrillators?)(?: located)? (?:on|around) campus(?: and in (?:the )?residence halls)?$/iu, '校内AED除颤仪在哪'],
  [/^(?:when|by what time) (?:must|do(?:es)?) (?:a |the )?(?:visitor|visitors|guest|guests)(?: have to)? leave (?:the )?(?:residence halls?|dorms?|dormitory)$/iu, '宿舍访客最晚几点走'],
  [/^(?:(?:what is|what's) (?:the )?(?:parking )?garage height limit|height limit (?:for|of) (?:the )?(?:parking )?garage)$/iu, '校内车库限高是多少'],
  [/^(?:how (?:do|can) i (?:replace|reissue) (?:a |my |the )?(?:lost )?(?:campus|student|nyu) card|(?:lost )?(?:campus|student|nyu) card replacement)(?:怎么做)?$/iu, '校园卡丢了怎么补办'],
  [/^how long (?:does|will) it take to (?:replace|reissue|receive|get) (?:a |my |the )?(?:replacement |new |lost )?(?:campus|student|nyu) card$/iu, '补办校园卡要多久'],
  [/^(?:how long does (?:campus |student |nyu )?card replacement take|(?:campus |student |nyu )?card replacement time|how many (?:working |business )?days for (?:campus |student |nyu )?card replacement)$/iu, '补办校园卡要多久'],
  [/^(?:how long to|how many (?:working |business )?days to) (?:replace|reissue|receive|get) (?:a |my |the )?(?:replacement |new |lost )?(?:campus|student|nyu) card$/iu, '补办校园卡要多久'],
  [/^where (?:is|can i find) (?:the )?east gate(?: of (?:the )?campus)?$/iu, '前滩校区东门地址在哪里'],
  [/^where (?:can|do|should) i park (?:my |a |the )?(?:bike|bicycle)(?: on campus)?$/iu, '自行车停放点在哪里'],
  [/^(?:visitor registration怎么做|how (?:do|can) i (?:register|book) (?:a |for a )?(?:campus )?visitor|campus visitor registration)$/iu, '校外访客怎么预约'],
  [/^(?:police station phone number|(?:what is|what's) (?:the )?police station phone number)$/iu, '派出所联系方式']
];

function searchPhoneKey(text) {
  const value = text.normalize('NFKC').trim().replace(/[—–−]/gu, '-');
  const mobile = /^(?:\+86[\s-]*)?(1[3-9]\d)\s*-?\s*(\d{4})\s*-?\s*(\d{4})$/u.exec(value);
  if (mobile) return mobile.slice(1).join('');
  const number = /^(?:(?:\+86[\s-]*)?(?:\(0?21\)|0?21)[\s-]*)?([2-9]\d{3})[\s-]?(\d{4})$/u.exec(value);
  return number ? number[1] + number[2] : '';
}

function searchTextHasPhone(text, phone) {
  const pattern = phone.length === 11
    ? /(?<!\d)(?:\+86[\s-]*)?1[3-9]\d[\s-]*\d{4}[\s-]*\d{4}(?!\d)/gu
    : /(?<!\d)(?:(?:\+86[\s-]*)?(?:\(0?21\)|0?21)[\s-]*)?[2-9]\d{3}[\s-]?\d{4}(?!\d)/gu;
  return [...text.normalize('NFKC').matchAll(pattern)]
    .some(match => searchPhoneKey(match[0]) === phone);
}

const DORM_GUEST_ACCOMPANIMENT = [
  /^(?:带进|领进)(?:宿舍|寝室|住宿楼)的(?:朋友|客人|访客)(?:可不可以|能不能|可以|能)(?:离开(?:房主|住户|宿主))?(?:自己|单独)在楼里(?:走|走动|活动)(?:吗|呢)?$/u,
  /^(?:住在)?(?:宿舍|寝室)(?:的)?(?:同学|住户|学生)(?:是否|要不要|需要|必须|要)(?:一直|全程)(?:跟着|陪同|陪着)(?:来访的)?(?:客人|访客|朋友)(?:吗|呢)?$/u,
  /^(?:我)?把(?:朋友|客人|访客)(?:领|带)进(?:宿舍|寝室|住宿楼)后(?:可不可以|能不能|可以|能)留(?:他|她|他们|访客)在(?:里面|楼里)(?:自己|单独)(?:走动|活动)(?:吗|呢)?$/u,
  /^(?:在)?(?:宿舍|寝室|住宿楼)(?:里)?接待(?:朋友|客人|访客),?(?:住户|房主|住宿学生)(?:能否|能不能|可以|能)(?:中途|提前)(?:离开|走)(?:吗|呢)?$/u,
  /^(?:宿舍|寝室|住宿楼)(?:有)?(?:来客|访客|客人|朋友),?(?:住户|房主|住宿学生)(?:能否|能不能|可以|能)(?:中途|提前)(?:离开|走)(?:吗|呢)?$/u
];

const CARD_PRODUCTION_PARAPHRASES = [
  /^(?:校园卡|学生卡)(?:弄丢|遗失|丢了)(?:后)?(?:重新申领|补办|补领)(?:之后|后)?(?:的)?(?:制作周期|制卡周期|制卡时效)(?:是)?(?:多久|几天|多少个?工作日)(?:吗|呢)?$/u,
  /^(?:新)?(?:校园卡|学生卡)从(?:递交|提交)(?:补领|补办|换领)申请到(?:做好|制好)(?:得|要|需)?等(?:多久|几天|多少个?工作日)(?:吗|呢)?$/u,
  /^(?:补发|补办|补制)的(?:校园卡|学生卡)(?:什么时候|何时)(?:能|会)?(?:做好|制好|完成制作)(?:吗|呢)?$/u,
  /^(?:学校卡|校园卡|学生卡)(?:重新制一张|补制一张),?从(?:提交)?申请(?:算起|开始)(?:要|得|需)?等(?:几天|多久|多少个?工作日)(?:吗|呢)?$/u
];

const REVIEWED_CHINESE_PARAPHRASES = [
  [DORM_GUEST_ACCOMPANIMENT, '宿舍访客需要住户陪同吗'],
  [CARD_PRODUCTION_PARAPHRASES, '补办校园卡要多久'],
  [[/^(?:留宿区|住宿区|住宿楼|宿舍|寝室)(?:来了|来|有)(?:来访的)?(?:客人|访客|朋友),?(?:到了)?(?:晚上|夜里)?(?:最晚)?几点(?:得|要|必须)(?:送走|离开|走)(?:吗|呢)?$/u,
    /^(?:璟耀)?(?:宿舍|寝室|住宿楼)访客(?:的)?(?:离开|离场)截止时间(?:是|为)?(?:几点|什么时候)$/u], '宿舍访客最晚几点走'],
  [[/^(?:补发|补办|补制)的?(?:校园卡|学生卡|卡片|卡)(?:做好|制好|完成)后(?:能否|能不能|可不可以|可以|能)(?:请|让)授权(?:人员|人|代表)(?:代为|代)?(?:领取|取卡|领卡)(?:吗|呢)?$/u,
    /^(?:补制|补发|补办)(?:的)?(?:卡片|校园卡|学生卡)的?(?:领卡人|取卡人|领取人)(?:必须|一定)(?:是)?持卡人本人(?:吗|呢)?$/u], '授权人员可以代为领取补办校园卡吗'],
  [[/^我带的是(?:微型|小型|轻型)(?:的)?无人驾驶(?:飞行器|航空器),?前滩(?:校区|校园)起飞(?:是否|是不是)(?:也)?要(?:申报|报备|审批)(?:吗|呢)?$/u,
    /^前滩(?:校区|校园)(?:无人)?飞行器(?:很小|比较小)(?:也)?要走uom审批(?:吗|呢)?$/iu], '前滩校区小型无人机需要审批吗'],
  [[/^(?:本校)?前滩(?:校区|校园)(?:想)?用无人机拍照,?(?:能|能否|可以|可不可以)直接放飞(?:不|不用)(?:申报|报备|审批)(?:吗|呢)?$/u], '前滩校区无人机可以直接放飞吗'],
  [[/^(?:学校)?前滩(?:校区|校内|校园)(?:的)?地下(?:车位|停车位|车库|停车场)(?:的)?入口(?:能|可)(?:容许|允许|容纳)多高的?(?:车辆|车)(?:吗|呢)?$/u], '前滩校内车库入口限高是多少'],
  [[/^(?:(?:给)?心脏(?:进行)?电击(?:用的)?(?:的)?(?:那个)?(?:急救机器|急救设备|仪器))(?:在)?(?:学校|校内|校园)(?:都)?(?:放|配备|安装)在?(?:哪里|哪儿|哪些地方)(?:吗|呢)?$/u,
    /^(?:AED|除颤仪|除颤器)在(?:本校|学校|校内|校园)(?:的)?(?:哪些|哪几个)(?:地点|地方|位置)(?:吗|呢)?$/iu], '校内AED除颤仪在哪']
];

const DORM_COUNTED_FEE_PARAPHRASES = [
  /^(?:出门)?把(?:校园卡|学生卡)留(?:在)?(?:宿舍|寝室)(?:里)?(?:了)?,?(?:本?学期(?:里|内)?|一学期)第([一二三四五六七八九十]|[1-9]\d*)次回(?:宿舍|寝室)(?:要|会)?(?:扣|收|交)(?:多少|多少钱)(?:吗|呢)?$/u,
  /^(?:一学期|本学期|每学期)第([一二三四五六七八九十]|[1-9]\d*)次(?:没带|忘带|未带)(?:校园|学生)?卡回(?:宿舍|寝室),?(?:扣费|收费)(?:标准)?(?:是)?多少(?:吗|呢)?$/u
];

function searchReviewedChinese(text) {
  const key = searchPhraseKey(text);
  for (const [patterns, query] of REVIEWED_CHINESE_PARAPHRASES) {
    if (patterns.some(pattern => pattern.test(key))) return query;
  }
  for (const pattern of DORM_COUNTED_FEE_PARAPHRASES) {
    const count = pattern.exec(key)?.[1];
    if (!count) continue;
    const index = '一二三四五六七八九十'.indexOf(count);
    return '宿舍未带卡第' + (index < 0 ? count : index + 1) + '次收费多少钱';
  }
  return '';
}

function searchQueryText(value) {
  const text = String(value || '').normalize('NFKC').trim();
  const plain = text.replace(/[?.！!。？]+$/u, '').replace(/\s+/gu, ' ');
  return searchPhoneKey(plain)
    || SEARCH_REVIEWED_ENGLISH.find(([test]) => test.test(plain))?.[1]
    || SEARCH_ENGLISH.find(([test]) => test.test(plain))?.[1] || searchReviewedChinese(plain) || text;
}

// An explicit request to open the original source accepts only a complete
// current entry ID or title. Extra conditions never widen this route.
function searchSourceRequest(query) {
  const key = searchPhraseKey(query);
  const request = /^(?:查看条目([a-z]+[0-9]+[a-z]?)原文|查看(.+?)的知识库原文)(.*)$/u.exec(key);
  if (!request) return null;
  const [, id, title, rest] = request;
  if (rest) return {extra: true};
  const index = buildIndex();
  const doc = id ? index.docs.find(({item}) => searchPhraseKey(item.id) === id) : index.titles.get(title);
  return {doc};
}

function searchTitleOwner(query) {
  const titles = buildIndex().titles;
  const key = searchPhraseKey(query);
  const direct = titles.get(key);
  if (direct) return direct;
  const topic = /^(?:我想了解|我想查(?:一下)?|想了解|请(?:帮我)?(?:查一下|介绍一下)|帮我查(?:一下)?|能介绍一下|可以介绍一下|介绍一下|了解一下|查一下)(.+)$/u.exec(key)?.[1];
  if (!topic) return null;
  // Any additional conditions stay in the query. Only a complete existing title is accepted.
  return titles.get(topic) || (topic.endsWith('吗') && titles.get(topic.slice(0, -1))) || null;
}

const AED_PROCEDURE_TITLE = 'AED设备分布与应急操作';
const AED_SUBJECT = String.raw`(?:校园|校内|本校)?(?:aed(?:设备)?|(?:自动)?(?:体外)?除颤(?:仪|器))`;
const AED_USE_ACTION = String.raw`(?:(?:要)?(?:怎么|如何)(?:使用|操作|用)|(?:完整)?(?:使用|操作)(?:的)?(?:流程|步骤|方法|注意事项)(?:是什么|有哪些)?|使用时(?:有)?(?:什么讲究|什么注意事项|什么需要注意|哪些注意事项)|使用时(?:要|应|需要)?注意什么)`;
const AED_USE_REQUEST = new RegExp(
  `^(?:${AED_SUBJECT}(?:的)?${AED_USE_ACTION}|(?:如何|怎么)(?:使用|操作|用)${AED_SUBJECT})(?:吗|呢)?$`, 'iu'
);
const AED_USE_ENGLISH = /^(?:how (?:do|should) (?:i|you) (?:use|operate) (?:an?|the) aed|how to (?:use|operate) (?:an?|the) aed|aed (?:operating|usage) (?:procedure|steps))[?.!。！？]*$/iu;

function searchProcedureRequest(text) {
  const key = searchPhraseKey(text);
  const {titles} = buildIndex();
  const aedKey = searchPhraseKey(AED_PROCEDURE_TITLE);
  if (AED_USE_REQUEST.test(key) || AED_USE_ENGLISH.test(text)) {
    return {doc: titles.get(aedKey), aed: true};
  }
  // A word such as 操作 can belong to the title or to the question suffix.
  // Consider the longest exact title first and stop on ambiguous titles.
  const ending = /(?:的)?(?:完整)?(?:操作步骤|操作流程|办理步骤|办理流程|处理流程|处理步骤|使用流程|使用步骤|步骤)(?:是什么|有哪些|是怎样的)?$/u;
  const tail = ending.exec(key);
  if (!tail) return null;

  let systemTitle = '';
  for (let end = key.length - 2; end >= tail.index && end > 0; end--) {
    const rest = key.slice(end);
    if (ending.exec(rest)?.index !== 0) continue;
    const title = key.slice(0, end);
    if (titles.has(title)) {
      const doc = titles.get(title);
      return doc ? {doc, aed: title === aedKey} : null;
    }
    // System names may omit the final 操作 in the entry title.
    if (!systemTitle && title.endsWith('系统') && /^(?:的)?(?:完整)?操作/u.test(rest)) {
      systemTitle = title + '操作';
    }
  }
  const doc = systemTitle && titles.get(systemTitle);
  return doc ? {doc, aed: false} : null;
}

function asksCampusGarageHeight(text) {
  if (/校外|校区外|非(?:校内|校园)|不在(?:校内|校园|学校)|周边|附近|边上|旁边|隔壁|外面|贵宾|其他|所有|商场|广场|购物中心|酒店|宾馆|写字楼|小区|公共停车场|太古里|东方悦耀|雅辰/u.test(text)) return false;
  return /校内|校园|前滩校区|前滩学校|学校(?:的)?(?:地下)?(?:车库|停车场)|B3(?:层)?(?:车库|停车场)/iu.test(text)
    || /^(?:(?:请问|想问|问一下|我想查|请告诉我)[，,\s]*)*(?:车库|停车场)(?:的)?(?:限高|有无|有没有|能|可以|多高|高度|\d)/u.test(text)
    || /(?:进|驶入)(?:车库|停车场)(?:吗|么|呢)?[。？！?!]*$/u.test(text);
}

const CARD_REPLACEMENT_TITLE = /校园卡.{0,8}(?:补办|补卡)/u;
const CARD_REPLACEMENT_DURATION = /(?:制卡|制作|补卡).{0,10}(?:要|需|用时)\s*\d+\s*(?:个)?(?:工作日|日|天|小时)|(?:等待|提交申请后|申请后|办理时效[：:])\s*\d+\s*(?:个)?(?:工作日|日|天|小时)(?:内)?(?:完成制卡|制卡完成|完成补卡)/u;

function cardReplacementTimingRule(text) {
  const replacement = /补卡|补办.{0,5}(?:校园卡|学生卡|学生证)|(?:校园卡|学生卡|学生证).{0,8}补办/u;
  if (!replacement.test(text) || /社保卡|银行卡|门禁卡|身份证/u.test(text)) return null;
  const completed = /(?:补卡|补办|制卡|制作).{0,8}(?:完成|完|做好|制好)后/u.test(text);
  const pickup = /领(?:取|卡)|取卡|拿卡/u.test(text);
  const deadline = /(?:几天|几日|多久|多长时间|几个工作日)内|领取期限|最迟.{0,12}(?:领取|领卡|取卡|拿卡)/u.test(text);
  const pickupLocation = /^(?:(?:校园卡|学生卡)?补(?:办|卡)(?:完成|做好|制好)?后|补办的(?:校园卡|学生卡)(?:超期|过期)?)(?:去)?(?:哪(?:里|儿)?)(?:取|领|拿)(?:取|卡)?(?:吗|呢)?$/u;
  if ((completed && pickup && deadline) || pickupLocation.test(searchPhraseKey(text))) {
    return entryFactRule(CARD_REPLACEMENT_TITLE,
      /\d+\s*(?:个)?(?:工作日|日|天)内.{0,22}柜台.{0,8}(?:领(?:取|卡)|取卡|拿卡)/u,
      '资料里没有找到补卡完成后的柜台领取期限。');
  }
  const timing = /多久|几天|多长时间|几个工作日|多少个工作日|什么时候能拿|何时能拿|办理时效|等几天/u;
  if (!timing.test(text) || /挂失后.{0,6}(?:必须|最迟)|最迟.{0,8}(?:补卡|补办)|(?:存放|保留).{0,6}(?:多久|几天)/u.test(text)) return null;
  return {
    excerpt: true,
    missing: '资料里没有找到符合所问条件的补卡办理时效。',
    clarify: /加急|邮寄|快递|当天|周末|节假日|最快/u.test(text)
      ? '资料只列出正常制卡时效。你提到的办理条件需要单独核对。' : '',
    rank(source, title) {
      if (!CARD_REPLACEMENT_TITLE.test(title) || !CARD_REPLACEMENT_DURATION.test(source)) return 0;
      return /提交申请后|申请后|办理时效/u.test(source) ? 2 : 1;
    }
  };
}

function dronePermissionRule(text) {
  const aircraft = /无人机|无人驾驶航空器|航拍/u.test(text);
  const airspace = /管制空域|适飞空域|什么空域/u.test(text);
  const permission = /(?:是否|能不能|可不可以|能否|可否|允许|可以|能|可).{0,16}(?:飞|起飞|放飞|航拍)|(?:飞行|起飞|放飞|航拍|飞).{0,8}(?:可以吗|行不行)|(?:是否|需要|要不要).{0,8}(?:审批|申请)/u.test(text);
  if (!aircraft && !airspace) return null;
  if (/罚款|处罚|罚(?:多少|钱|金)|法律责任|黑飞|未实名|(?:怎么|如何).{0,5}(?:申请|报备|登记)|流程|步骤|电话/u.test(text)) return null;

  const key = searchPhraseKey(text);
  const overview = /^(?:上海纽约大学|上纽大)?前滩(?:校区|校园)?(?:的)?(?:无人机|无人驾驶航空器)(?:飞行)?(?:管理规定|合规规则|规定|规则)?$/u.test(key);
  if (!permission && !airspace && !overview) return null;
  const core = key.replace(/上海纽约大学|上纽大|前滩校区|前滩|学校规定|校园内|校园|学校|校内|校区|管制空域|适飞空域|什么空域|无人驾驶航空器|无人机|未经审批|没有审批|没审批|无需审批|不用审批|不审批|不用申请|不申请|没有报备|不报备|不属于|微型|轻型|小型|是否|能不能|可不可以|能否|可否|允许|可以|直接|行不行|要不要|需要|飞行|起飞|放飞|航拍|审批|申请|飞|可|能|请问|想问|用|吗|么|呢|在|里|属于|是不是|是|的|[^\p{L}\p{N}]/gu, '');
  const campus = /前滩|校园|学校|校内|上纽大|上海纽约大学/u.test(text);
  if (!overview && (!campus || core)) {
    return {
      missing: '资料只确认了前滩校区的无人机飞行审批规则。请核对具体地点、时段或飞行条件。',
      rank: () => 0
    };
  }

  const required = /前滩校区\s*(?:属于|位于|是)\s*管制空域.{0,60}(?:飞行|起飞)前(?:必须|须|需).{0,55}(?:提交审批|申请审批|办理审批)/u;
  const modelSpecific = /微型|轻型|小型/u.test(text);
  return {
    excerpt: true,
    excerptNote: permission || overview ? '未经审批，不能直接飞。' : '',
    missing: '资料里没有找到适用于所问条件的前滩校区飞行审批规则。',
    rank(source, title) {
      if (!/无人机.{0,10}飞行/u.test(title) || !required.test(source)) return 0;
      return !modelSpecific || /(?:无论|不论)机型(?:大小)?|所有机型/u.test(source) ? 1 : 0;
    }
  };
}

const DORM_VISITOR_FACTS = [
  { question: '宿舍访客怎么登记？', ref: 'FAQ-002/answer:1', source: /^预约渠道.{0,32}线上预约.{0,32}现场登记/u, name: '登记方式' },
  { question: '宿舍访客需要住户陪同吗？', ref: 'FAQ-002/answer:2', source: /^陪同要求.{0,40}全程.{0,12}陪同/u, name: '陪同要求' },
  { question: '宿舍访客最晚几点离场？', ref: 'FAQ-002/answer:3', source: /^离场时限.{0,36}\d{1,2}[:：]\d{2}.{0,12}离开/u, name: '离场时限' }
];

function dormVisitorOverviewRule(text) {
  const key = searchPhraseKey(text);
  const overview = /^(?:(?:学生(?:的|带)?)?访客(?:(?:进|入)校(?:后)?)?(?:可以|能否|能不能|能)?(?:进入|进|入)?(?:宿舍|寝室)|(?:璟耀)?(?:宿舍|寝室)访客)(?:的)?(?:进出|出入|入楼|门禁)?(?:的)?(?:规定|规则|要求|管理)?(?:吗|么|呢)?$/u;
  const departure = /^(?:(?:璟耀)?(?:宿舍|寝室|住宿楼)访客|(?:学生)?访客(?:进|进入)(?:宿舍|寝室))(?:的)?(?:最晚几点(?:走|离开|离场)|几点(?:必须)?(?:走|离开|离场)|离场时限|什么时候(?:必须)?(?:离开|离场)|离开截止时间)(?:吗|么|呢)?$/u.test(key)
    || /^访客在(?:宿舍|寝室|住宿楼)(?:里的?|的)?(?:离开|离场)截止时间(?:是几点|是什么时候)?$/u.test(key)
    || /^(?:(?:朋友|访客)在(?:宿舍|寝室)(?:待到(?:晚上|夜里))?|来(?:宿舍|寝室)做客)(?:最(?:迟|晚)(?:什么时候|几点)(?:要|得|必须)?(?:走|离场|离开)|最(?:迟|晚)(?:要|得|必须)?(?:什么时候|几点)(?:走|离场|离开)|有(?:结束|离场)时间吗)$/u.test(key);
  const fact = departure ? DORM_VISITOR_FACTS[2] : DORM_VISITOR_FACTS.find(entry => searchPhraseKey(entry.question) === key);
  if (!fact && !overview.test(key)) return null;
  const required = fact ? [fact.source] : [/^预约前提.{0,32}在册.{0,16}住宿权限/u, ...DORM_VISITOR_FACTS.map(entry => entry.source)];
  return reviewedEntryRule(/^(?:璟耀)?宿舍访客管理/u, required,
    fact ? `资料里没有找到可核对的宿舍访客${fact.name}。` : '宿舍访客的预约、陪同或离场规定缺少部分依据。请打开原文核对。',
    { overview: !fact, excerptNote: fact ? '' : '以下是宿舍访客规定。' });
}

function terraceAccessRule(text) {
  const key = searchPhraseKey(text);
  const innerPermission = /^内露台[：:].{0,90}教职工.{0,16}学生/u;
  if (/^(?:(?:普通)?学生(?:的卡)?(?:可以|能不能|能)刷开内露台(?:吗|呢)?|(?:校内高层)?内露台(?:(?:在开放时段)?(?:哪些|什么)(?:身份|人)(?:可以|能)刷卡(?:进去|进入)?|(?:在开放时段)?(?:是否|是不是)只有教(?:工|职工)能刷卡|刷卡开放时(?:对学生放行|学生(?:能|可以)进))(?:吗|呢)?)$/u.test(key)) {
    return verifiedEntryRule(/^外露台.{0,6}内露台.{0,6}门禁$/u,[innerPermission],
      '资料里没有找到可核对的内露台刷卡权限说明。');
  }
  const outer = /^外露台[：:].{0,90}全天.{0,10}(?:上锁|锁闭).{0,32}授权/u;
  const outerRequest = /^(?:室外的?)?外露台(?:的)?(?:门(?:平常|平时)(?:上锁|锁住|锁闭)还是开放|(?:是)?(?:一直|全天)(?:上锁|锁住|锁闭)(?:还是(?:有)?(?:每日|每天)?开放(?:时段|时间))?|(?:平时)?(?:能进的是(?:什么|哪些)人|(?:什么|哪些)人(?:能|可以)进(?:入)?)|(?:有没有可能|能否|能不能|可不可以|可以)申请(?:添加)?门禁权限)(?:吗|呢)?$/u;
  if (outerRequest.test(key)) {
    return verifiedEntryRule(/^外露台.{0,6}内露台.{0,6}门禁$/u, [outer],
      '资料里没有找到可核对的外露台通行权限或开放规则。');
  }
  const area = /^(内(?:外)?露台|外露台|露台)(?:(?:与|和|及)?(内露台|外露台))?/u.exec(key);
  if (!area) return null;
  const request = key.slice(area[0].length).replace(/^的/u, '');
  const hours = /^(?:锁闭时段|几点锁门|什么时候锁门|何时锁闭)(?:吗|呢)?$/u.test(request);
  if (!hours && !/^(?:(?:门禁|进出|出入|进入|通行|开放)(?:规定|规则|要求|管理|权限)?|规定|规则|要求|管理|权限|(?:能|可以)进去?吗)?$/u.test(request)) return null;
  const timetable = /^内露台锁闭时段[：:].{0,140}\d{1,2}[:：]\d{2}/u;
  const both = (area[2] && area[2] !== area[1]) || area[1] === '内外露台' || area[1] === '露台';
  const required = [];
  if (both || area[1] === '外露台') required.push(outer);
  if (both || area[1] === '内露台') {
    if (!hours) required.push(innerPermission);
    required.push(timetable);
  }
  return reviewedEntryRule(/外露台.{0,6}内露台.{0,6}门禁|内露台.{0,6}外露台.{0,6}门禁/u, required,
    '资料里没有找到与所问露台对应的门禁规定。', { overview: !hours });
}

const REVIEWED_POLICY_LOOKUPS = [
  {
    query: /^(?:校园禁烟(?:政策|规定|规则)?|学校(?:里)?能(?:不能)?抽(?:电子)?烟(?:吗)?|学校可以抽(?:电子)?烟吗)$/u,
    title: /^校园禁烟政策$/u,
    required: [/^禁烟范围.{0,65}(?:禁止|禁烟).{0,65}指定室外吸烟点/u],
    missing: '资料里没有找到可核对的校园禁烟范围和指定吸烟点规则。'
  },
  {
    query: /^(?:(?:学校|校园|校内|教学楼)的?)?吊顶漏水(?:应急处置(?:流程)?|怎么办|怎么处理|如何处置|处置流程)?$/u,
    title: /^吊顶漏水应急处置流程$/u,
    required: [/^现场处置.{0,28}隔离漏水/u, /^上报路径.{0,52}工单.{0,35}通知/u,
      /大面积漏水.{0,20}电路受潮.{0,25}切断.{0,12}电源/u],
    missing: '资料里没有找到完整的吊顶漏水处置、上报和电气风险说明。'
  },
  {
    query: /^(?:(?:校内)?(?:大型)?活动(?:专用|共享)?日历(?:管理|怎么用|怎么录入|如何使用|规则|规定)?|活动信息(?:怎么|如何)录入日历)$/u,
    title: /^大型活动专用日历管理$/u,
    required: [/^活动审批通过后.{0,45}录入.{0,20}日历/u, /^活动信息包括.{0,50}主办方.{0,20}人数/u,
      /^同步发送邮件日志/u, /临时(?:增加|新增).{0,25}(?:变更|更改).{0,25}更新日历/u],
    missing: '资料里没有找到完整的活动日历录入、记录和变更要求。'
  },
  {
    query: /^(?:学校)?物品出门单(?:制度|怎么用|怎么开|如何办理|流程|规则)?$/u,
    title: /^物品出门单制度$/u,
    required: [/^适用范围.{0,55}学校资产.{0,65}出门单/u, /^提前.{0,25}申领物品出门单模板/u,
      /^审批签字三要素.{0,70}三方签字/u, /^离校查验.{0,65}出示出门单/u,
      /施工单位.{0,50}仅允许.{0,20}东校门/u],
    missing: '资料里没有找到完整的物品出门单适用范围、办理及放行要求。'
  }
];

function reviewedPolicyLookup(text) {
  const key = searchPhraseKey(text);
  if (/访客/u.test(key) && /预约|登记/u.test(key) && /(?:他人|其他人|别人|同学)的?校园卡/u.test(key)) {
    return { rank: () => 0, missing: '资料里没有说明能否使用他人校园卡预约或登记访客，请向访客服务窗口核对。' };
  }
  const match = REVIEWED_POLICY_LOOKUPS.find(rule => rule.query.test(key));
  if (match) {
    const required = /电子烟/u.test(key)
      ? match.required.map(rule => new RegExp('(?=.*电子烟)' + rule.source, 'u')) : match.required;
    return reviewedEntryRule(match.title, required, match.missing, { overview: true });
  }
  if (/^体育馆(?:参观与闸机时段|(?:前台)?闸机(?:时段|什么时候开|几点开))$/u.test(key)) {
    const overview = key === '体育馆参观与闸机时段';
    const hours = [/^体育部前台闸机学生权限时段.{0,65}\d{1,2}[:：]\d{2}/u, /^时段调整以体育部通知为准/u];
    const required = overview ? [/^参观路线调整/u, ...hours, /^其他教职员工权限不变/u] : hours;
    return reviewedEntryRule(/^体育馆参观与闸机时段$/u, required,
      '资料里没有找到可核对的体育馆参观路线或前台闸机时段。', { overview });
  }
  if (/^体育馆(?:的)?参观(?:时间|时段|几点开)$/u.test(key)) {
    return { rank: () => 0, missing: '资料里没有可核对的体育馆参观时段。具体参观时间请向体育部核对。' };
  }
  if (/^新办(?:好的)?校园卡(?:超期|过期)(?:去)?哪(?:里|儿)?(?:领|取)(?:取|卡)?(?:吗|呢)?$/u.test(key)) {
    return { rank: () => 0, missing: '请确认是首次领卡还是补办后领卡，两种流程需要分开核对。' };
  }
  return null;
}

function aedLocationRule(text) {
  if (!/\bAED\b|除颤器|除颤仪/iu.test(text)) return null;
  if (!/在(?:哪|什么地方)|哪(?:几|些|个|里|儿)|分布|点位|位置|布(?:置)?在|装(?:有)?在哪/u.test(text)) return null;
  if (OUTSIDE_CAMPUS.test(text) || /校区外|学校外|医院|公园|地铁站|酒店/u.test(text)) {
    return unsupportedScope('资料只列出了本校的 AED 点位，无法核对你问到的地点。');
  }
  const key = searchPhraseKey(text).replace(/(?:自动)?体外除颤(?:仪|器)|除颤(?:仪|器)|\bAED\b(?:设备|机)?/giu, '');
  const request = key.replace(/^(?:请问|请帮我查(?:一下)?|想查(?:一下)?|帮我查(?:一下)?|要看一下|我想知道)/u, '')
    .replace(/^(?:学校(?:和宿舍)?|校内|校园(?:内|里)?|(?:前滩)?校区(?:内|里)?|宿舍(?:楼)?)/u, '')
    .replace(/^(?:里|内|的)/u, '').replace(/(?:吗|呢)$/u, '');
  if (!/^(?:(?:分别|都)?(?:放|布|安装|配备)?在(?:哪(?:里|儿|些(?:点|地方|位置)?|几个地方)?|什么地方)|哪(?:几|些)个?(?:地方|位置|点)(?:安装|配备|装)?有|(?:的)?(?:分布|点位|位置)(?:在哪(?:里|儿)?|有哪些)?|分布在(?:哪些(?:地方|位置|点)?|哪里))$/u.test(request)) return null;
  return reviewedEntryRule(/AED.{0,8}(?:设备|分布)/iu, [/^AED点位[：:]/iu],
    '资料里没有找到可核对的 AED 点位。');
}

function lookupAuditedFact(text) {
  const garageHeight = searchPhraseKey(text);
  if (/^(?:查一下|请问)?(?:本校前滩|前滩校内|前滩校区)(?:地下)?(?:停车库|停车场|车库)(?:限制的最高车辆高度是多少米?|的?车辆高度上限(?:是多少)?|入口(?:的)?限高(?:是多少)?)(?:吗|呢)?$/u.test(garageHeight)) {
    return verifiedEntryRule(/^车库管理$/u,[/^车库位于前滩校园.{0,110}车库限高\s*\d+(?:\.\d+)?\s*米/u],
      '资料里没有找到可核对的前滩校内车库限高。');
  }
  const garage = /车库|停车场/u.test(text);
  if (garage && /限高|高度限制|多高|\d+(?:\.\d+)?\s*(?:厘米|米)|[一二两三四五六七八九]米[一二两三四五六七八九]?/u.test(text)) {
    if (!asksCampusGarageHeight(text)) {
      return {
        missing: '资料只确认了校内车库限高，无法核对你问的停车场。请以该停车场的公告或入口标识为准。',
        rank: () => 0
      };
    }
    const owners = buildIndex().phraseOwners.get(searchPhraseKey(text));
    const ownerTitle = owners?.size === 1 ? itemById([...owners][0])?.title : '';
    return {
      bestOnly: true,
      excerpt: true,
      excerptNote: '以下仅核对车库限高。车辆入校资格和车位请另查。',
      missing: '资料里没有找到这个停车场的限高规定。请补充停车场名称。',
      rank(source, title) {
        if (!/车库.{0,10}(?:管理|通行)|车库管理/u.test(title) || !/车库限高\s*\d+(?:\.\d+)?\s*米/u.test(source)) return 0;
        if (title === ownerTitle) return 3;
        return /车库管理/u.test(title) ? 2 : 1;
      }
    };
  }
  const cardTiming = cardReplacementTimingRule(text);
  if (cardTiming) return cardTiming;
  const aedLocation = aedLocationRule(text);
  if (aedLocation) return aedLocation;
  if (/AED|除颤仪/iu.test(text) && /在哪|哪里|哪儿|分布|点位|位置/u.test(text)
    && !/以及|另(?:外|有)|，|,/u.test(text)) {
    return entryFactRule(/AED.{0,8}(?:设备|分布)/iu, /(?:分布|点位|放置|位置|配置).{0,55}(?:楼|层|岗亭)|(?:楼|层).{0,55}(?:AED|除颤仪)/iu,
      '资料里没有找到可核对的 AED 点位。');
  }
  if (/校园卡/u.test(text) && /(?:丢了|丢失|遗失).{0,8}(?:补办|补卡)/u.test(text)) {
    return {
      excerpt: true,
      missing: '资料里没有找到校园卡遗失后的补办步骤。',
      rank(source, title) {
        if (!CARD_REPLACEMENT_TITLE.test(title)) return 0;
        if (/线上.{0,8}(?:提交|申请).{0,8}(?:补办|补卡)|提交.{0,8}补卡申请/u.test(source)) return 2;
        return /申请|提交|办理/u.test(source) ? 1 : 0;
      }
    };
  }
  if (/财务(?:部|处|办公室)|Bursar/iu.test(text) && /联系|电话|邮箱/u.test(text)
    && !/退款|报销|外币|换汇|会计|工资/u.test(text)) {
    const department = /财务部|Finance/iu.test(text) && !/Bursar|学费/iu.test(text);
    const tuition = /Bursar|学费/iu.test(text);
    const phone = /电话/u.test(text);
    const source = department ? /Finance财务部|财务部综合事务/iu
      : tuition ? /Bursar|学费事务/iu : /Bursar|Finance财务部/iu;
    return {
      excerpt: true,
      missing: '资料里没有找到你问的财务联系方式。请区分学费办公室与财务部。',
      clarify: phone && !department && !tuition ? '你要联系学费办公室还是财务部？两者的联系方式不同。' : '',
      rank(passage, title) {
        if (title !== '财务联系方式' || !source.test(passage)) return 0;
        if (phone && (department || tuition) && !/电话[：:\s]*(?:\+?\d[\d ()-]{5,}\d)/u.test(passage)) return 0;
        if (/邮箱/u.test(text) && !/\b[\w.%+-]+@[\w.-]+\.[a-z]{2,}\b/iu.test(passage)) return 0;
        return /@[^\s]+/u.test(passage) ? 2 : 1;
      }
    };
  }
  if (/什么话|哪(?:些|种)(?:话|措辞|话术)/u.test(text) && /激化|加剧.{0,4}矛盾/u.test(text)) {
    return entryFactRule(/冲突降级.{0,6}自我控制/u, /沟通障碍|触发语言/u,
      '资料里没有找到关于易激化矛盾的沟通方式。');
  }
  if (/东门/u.test(text) && /地址|在哪|哪里/u.test(text) && !/其他|西门|北门|南门/u.test(text)) {
    return entryFactRule(/前滩校区地址.{0,8}岗亭/u, /东门.{0,14}(?:路|街)\d+号/u,
      '资料里没有找到前滩校区东门的地址。');
  }
  if (/自行车|非机动车/u.test(text) && /(?:停放|停哪里|停哪).{0,6}(?:哪里|哪儿|在哪|点|位置)|(?:停哪里|停哪)/u.test(text)) {
    const dorm = /宿舍|璟耀/u.test(text);
    const campus = /校内|校园|前滩|教学楼/u.test(text);
    return entryFactRule(dorm ? /宿舍非机动车/u : /教学楼非机动车/u,
      dorm ? /停车|停放/u : /非机动车停车位置|地面指定停车/u,
      '资料里没有找到这个位置的非机动车停放点。', {
        clarify: dorm || campus ? '' : '请补充是校区还是宿舍。同一条停车规则不一定适用于两个地点。'
      });
  }
  return null;
}

function busScheduleRule(text) {
  if (!/班车|接驳车|校车/u.test(text)
    || /失物|遗失|洗衣|洗车|预约|预订/u.test(text)
    || !/末班|最后一班|几点.{0,6}(?:发车|结束|停运|有车|收车|出发)|(?:发车|停运|结束|收车|开到|出发).{0,5}几点|哪天.{0,6}(?:停运|停开)|临时.{0,4}(?:停运|停开)/u.test(text)) return null;
  const clarify = '资料里没有可核对的发车、末班或临时停运时间。请到学校官网或企业微信 Shuttle 栏目查看最新时刻表和通知。';
  return entryFactRule(/班车.{0,8}(?:服务|时刻)/u,
    /(?:官网|企业微信).{0,24}(?:查看|查询).{0,15}班车时刻表/u, clarify, { clarify });
}

function cardDelegationRule(text) {
  if (!/校园卡|补卡/u.test(text)) return null;
  const pickupOnly = /^(?:请问)?(?:授权人员|别人|家长|他人)(?:可以|能否|能不能|能)(?:代为|代)?(?:领取|领|取)(?:补办的?|补发的?)?(?:校园卡|补办的卡|补卡)[吗么呢？?。]*$/u;
  const pickupAfterIssue = /^(?:校园卡(?:重新制好|补制完成)|补发的校园卡做好后)(?:我不在)?(?:能否|能|可以)?(?:请|让)?授权(?:其他人|他人|人|人员)(?:去拿|取卡|代为领取)(?:可以)?(?:吗|呢)?$/u;
  if (pickupOnly.test(text) || pickupAfterIssue.test(searchPhraseKey(text))) {
    return verifiedEntryRule(CARD_REPLACEMENT_TITLE, [/本人或授权人员.{0,32}领取/u],
      '资料里没有找到授权他人领取补办校园卡的规定。');
  }
  if (!/代办|代理办理|代为(?:申请|补办)|替.{0,5}(?:申请|补办)|(?:家长|他人|别人|同学).{0,3}(?:身份证|证件)/u.test(text)) return null;
  return { missing: '资料没有说明能否由他人代办补卡，或使用他人的证件提交申请。请向校园卡服务中心核对。', rank: () => 0 };
}

function aedReportingRule(text) {
  if (!/AED|除颤仪/iu.test(text) || !/上报|报告|登记|报备/u.test(text)) return null;
  if (OUTSIDE_CAMPUS.test(text)) {
    return unsupportedScope('资料里没有适用于所问地点的 AED 报告或登记口径。');
  }
  const core = searchPhraseKey(text).replace(/校园内|校内|校园|学校|使用了|使用过|使用|用完|用过|用|急救结束|之后|后|AED|除颤仪|上报|报告|登记|报备|(?:要不要|需不需要|需要|是否|要|须|必须|还|怎么|如何|向谁|给谁|找谁)|吗|么|呢|的|在/giu, '');
  if (core || !/使用后|用完|使用过后|急救结束后|用过之后|使用\s*(?:AED|除颤仪)(?:之)?后/iu.test(text)) {
    return unsupportedScope('资料里没有核对报告渠道、时限或未使用 AED 时的登记要求。请单独核对你问的条件。');
  }
  return entryFactRule(/AED.{0,8}(?:设备|分布)/iu,
    /^(?:急救结束后联系公共安全部登记AED使用记录|使用后必须上报公共安全部.{0,10}登记使用记录)/iu,
    '资料里没有找到 AED 使用后的报告或登记规定。');
}

const EQUIPMENT_HANDOFF = /^(?:怎么(?:办|处理|上交|弄)|如何(?:处理|上交)|交给谁|交谁|找谁处理|处理)?$/u;
const EQUIPMENT_ACTIONS = {
  found: /^(?:怎么登记|如何登记|(?:要不要|需不需要|需要|是否|要)走?(?:常规)?(?:录入)?(?:失物)?登记(?:吗)?|不登记吗)$/u,
  unclaimed: /^(?:怎么回收|如何回收|多久回收|几天后回收|回收|(?:隔多久|什么时候|何时)(?:转|交)?回收|(?:要|应)?由(?:谁|哪位)(?:负责)?(?:统一)?(?:处理|回收))$/u
};

function equipmentActionMatches(kind, action) {
  return EQUIPMENT_HANDOFF.test(action) || Boolean(EQUIPMENT_ACTIONS[kind]?.test(action));
}

function equipmentDisposalIntent(part, previous) {
  const text = searchPhraseKey(part)
    .replace(/^(?:我|我们)?(?:(?:在)?(?:校内|校园|学校|宿舍)(?:里|内)?)?/u, '')
    .replace(/^失物是/u, '').replace(/^有人交来/u, '').replace(/(?:吗|呢)$/u, '')
    .replace(/便携式充电电源/gu, '移动电源');
  const action = value => value.replace(/^(?:(?:正确|按校内规定|校内规定|规定|正常|应该|应当|最终|按|应|须|得))+/u, '');
  const handoff = /^(?:移交给谁|移交的对象是谁|交到谁手里|找哪位交接|什么人接收|谁接收)$/u;
  if (previous && text && (equipmentActionMatches(previous, action(text)) || handoff.test(action(text)))) return previous;
  const found = /^(?:(?:捡到|拾到|拾获|拾得|捡了|捡来)了?的?(?:一(?:个|只|件))?(?:充电宝|移动电源)|(?:充电宝|移动电源)(?:被)?(?:捡到|拾到|拾获)了?)/u;
  const unclaimed = /^(?:(?:拾获的|捡到的|捡来的)?(?:充电宝|移动电源)((?:放着)?一直|长期|一个月后|满一个月)?(?:还|仍)?(?:无(?:人|人来)(?:认领|领取)|没人(?:来)?(?:认领|拿|领取)|未被认领)|(?:无人(?:来)?认领|没人认领)的(?:充电宝|移动电源)|失主(?:迟迟|一直)?没来领(?:充电宝|移动电源))/u;
  const nonstandard = /^(?:(?:确认|发现)|(?:捡到|拾到)(?:一(?:个|只|件))?)?(?:非国标|不是国标|不符合(?:国家标准|国标)|不合国标)的?(?:拖线板|插线板|排插)(?:(?:拾获|拾到|捡到)后)?/u;
  for (const [kind, prefix] of [['found', found], ['unclaimed', unclaimed], ['strip', nonstandard]]) {
    const matched = prefix.exec(text);
    if (!matched) continue;
    const remainder = action(text.slice(matched[0].length));
    if (equipmentActionMatches(kind, remainder) || handoff.test(remainder)) return kind;
  }
  return '';
}

function equipmentDisposalRule(text) {
  if (!/充电宝|移动电源|便携式充电电源|拖线板|插线板|排插/u.test(text)
    || !/处理|回收|认领|登记|交|捡|拾|接收|怎么办|怎么弄|被盗|被偷|起火|冒烟|带上飞机|带回家|使用|能用/u.test(text)) return null;
  const parts = text.split(/[，,；;。！？!?\n]|另外|顺便/u).filter(part => searchPhraseKey(part));
  const kinds = [];
  for (const part of parts) kinds.push(equipmentDisposalIntent(part, kinds.at(-1)));
  if (kinds.some(kind => !kind)) {
    if (/起火|冒烟|燃烧/u.test(text)) {
      return unsupportedScope('你问的是现场消防情况。这份交接资料无法核对现场处置，请按现行消防应急口径核对。');
    }
    if (/飞机|航班|航空/u.test(text)) return unsupportedScope('资料里没有可以核对的航空携带规则，请查看承运方当前规定。');
    return unsupportedScope('请确认是在查拾获或无人认领的充电宝，还是明确为非国标的拖线板。其他情形需要另查。');
  }
  const clauses = {
    found: /(拾获充电宝不登记[，,]\s*直接交[^。！？；;\r\n]+)/u,
    unclaimed: /(拾获充电宝不登记[，,]\s*直接交[^。！？；;\r\n]+)[；;]([^。！？；;\r\n]*一个月后[^。！？；;\r\n]*无人认领[^。！？；;\r\n]*回收处理[^。！？；;\r\n]*)/u,
    strip: /(非国标拖线板[^。！？；;\r\n]*直接交[^。！？；;\r\n]*处理[^。！？；;\r\n]*)/u
  };
  const checks = [...new Set(kinds)].map(kind => clauses[kind]);
  const asked = new Map(parts.map((part, index) => [searchPhraseKey(part), kinds[index]]));
  const excerptFormat = source => {
    const ordered = new Set(kinds);
    if (ordered.has('unclaimed')) ordered.delete('found');
    return [...ordered].map(kind => {
    const matched = clauses[kind].exec(source);
    if (!matched) return '';
    if (kind === 'unclaimed') {
      const detail = matched[2]
        .replace('一个月后仍无人认领', '**一个月后仍无人认领**')
        .replace('赵老师', '**赵老师**')
        .replace('2026.8.12', '**2026.8.12**');
      return '**' + matched[1] + '**；' + detail;
    }
    return '**' + matched[1] + '**';
  }).filter(Boolean).join('\n');
  };
  const missing = '资料里没有找到与这项物品及处理环节相符的交接规定。';
  return {
    excerpt: true, excerptFormat, missing, parts,
    supportsClause(part, evidence) {
      const check = clauses[asked.get(searchPhraseKey(part))];
      return Boolean(check && evidence.some(source => check.test(source.text)));
    },
    rank(source, title) {
      return title === '失物招领处理路径' && checks.every(check => check.test(source)) ? 1 : 0;
    }
  };
}

function searchFocusedRule(q) {
  const text = searchQueryText(q);
  const fact = equipmentDisposalRule(text) || cardDelegationRule(text) || busScheduleRule(text) || aedReportingRule(text)
    || lookupAuditedFact(text) || dronePermissionRule(text) || dormVisitorOverviewRule(text) || terraceAccessRule(text)
    || reviewedPolicyLookup(text);
  if (fact) return fact;
  const clinic = clinicFocusedRule(text);
  if (clinic) return clinic;
  if (/活动/u.test(text) && SEARCH_MINOR.test(text)
    && /签(?:什么|字|署)|确认书|同意书|(?:带|提供|提交|出示)什么(?:凭证|文件)/u.test(text)) {
    return entryFactRule(/活动.{0,12}(?:申请|报备)/u, /未成年人入校确认书/u,
      '资料里没有找到未成年人参加活动需要签署的文件。');
  }
  if (SEARCH_MINOR.test(text) && SEARCH_VISIT.test(text)
    && /监护|陪同|大人|成年人|自己.{0,6}(?:进|来)|一个人|(?:如何|能否|能不能|可以).{0,5}(?:进校|入校|来校|参观)/u.test(text)) return visitorGuardianshipRule(text);
  if (SEARCH_VIDEO.test(text) && SEARCH_REPAIR.test(text)
    && (SEARCH_CONTACT.test(text) || /(?:哪位|哪个)(?:同事|人|部门).{0,3}负责/u.test(text))
    && !/调阅|调取|回放/u.test(text)) {
    if (OUTSIDE_CAMPUS.test(text)) return unsupportedScope('资料里没有找到你所问地点的监控报修负责人。');
    return MONITOR_REPAIR;
  }
  const fields = recordingApplicationFieldsRule(text);
  if (fields) return fields;
  const scoped = recordingScopeRule(text);
  if (scoped) return scoped;
  if (asksRecordingProcedure(text)) return RECORDING_PROCEDURE;
  const fee = lostCardFeeRule(text);
  if (fee) return fee;
  const lookup = practicalLookupRule(text);
  if (lookup) return lookup;
  if (asksGeneralTransportContact(text)) return TRANSPORT_CONTACT;
  return null;
}

function searchFocusRows(rule, rows) {
  if (!rule) return rows;
  const positions = new Map(rows.map((row, index) => [row.item.id, index]));
  const scores = new Map(rows.map(row => [row.item.id, row.score]));
  const matched = buildIndex().docs.flatMap(({item, fields}) => {
    let rank = 0, best;
    for (const f of ['answer', 'steps', 'special']) {
      for (const {text} of item[f]) {
        const found = rule.rank(text, fields.title);
        if (found > rank) {
          rank = found;
          best = { f, text: rule.excerptFormat ? rule.excerptFormat(text) : text };
        }
      }
    }
    return rank ? [{ rank, row: { item, fields, best, score: scores.get(item.id) ?? rank } }] : [];
  });
  matched.sort((a,b) => b.rank - a.rank
    || (positions.get(a.row.item.id) ?? rows.length) - (positions.get(b.row.item.id) ?? rows.length));
  return matched.slice(0, 20).map(match => match.row);
}

function searchRun(q, mode, aliases) {
  const handbookRows = qaHandbookSearch(q);
  if (handbookRows !== null) return handbookRows;
  const source = searchSourceRequest(q);
  if (source) {
    const doc = source.doc;
    return doc ? [{item: doc.item, fields: doc.fields, score: 100, best: {f: 'title'}}] : [];
  }
  let query = searchQueryText(q);
  const exact = buildIndex().docs.find(({ item }) => item.id.toLowerCase() === query.toLowerCase()) || searchTitleOwner(query);
  if (exact) return [{ item: exact.item, fields: exact.fields, score: 100, best: { f: 'question' } }];
  const reviewed = typeof qaReviewedIntent === 'function' && qaReviewedIntent(q)?.rule;
  const passage = reviewed && qaReviewedSources(reviewed)[0];
  if (passage) {
    const {item, fields} = buildIndex().docs.find(doc => doc.item.id === passage.itemId);
    return [{item, fields, score: 100, best: {f: passage.sec, text: reviewed.required[0].quote ?? passage.text}}];
  }
  const procedure = searchProcedureRequest(query);
  if (procedure?.doc) {
    const {item, fields} = procedure.doc;
    const step = item.steps[0];
    return [{item, fields, score: 100, best: step ? {f: 'steps', text: step.text} : {f: 'question'}}];
  }
  const links = typeof qaScopedLinkSources === 'function' ? qaScopedLinkSources(query) : null;
  if (links?.length) {
    const ids = new Set(links.map(link => link.itemId));
    return buildIndex().docs.filter(({item}) => ids.has(item.id))
      .map(({item, fields}) => ({ item, fields, score: 100, best: { f: 'answer' } }));
  }
  aliases ??= searchAliases(query);
  if (typeof qaPersonMatch === 'function') {
    const person = qaPersonMatch(query);
    if (person && !query.includes(person.canonical)) query = `${query} ${person.canonical}`;
  }
  if (typeof qaRoleAliasQuery === 'function') query = qaRoleAliasQuery(query);
  const focused = searchFocusedRule(query);
  const original = searchLexical(query, mode);
  const finish = rows => focused ? searchFocusRows(focused, rows) : searchPreferReviewedPhrasing(query, rows);
  if (!aliases.length || original[0]?.item.title.includes(query)) return finish(original);
  const merged = new Map();
  const add = (rows, weight) => rows.forEach((row, rank) => {
    const prior = merged.get(row.item.id);
    const votes = weight / (rank + 3);
    if (prior) prior.votes += votes;
    else merged.set(row.item.id, { row, votes });
  });
  add(original, 1);
  for (const alias of aliases) {
    const rows = searchLexical(alias, mode);
    add(rows, 1.25);
  }
  const ranked = [...merged.values()].sort((a, b) => b.votes - a.votes).slice(0, 20).map(x => x.row);
  return finish(ranked);
}

function snippet(text, terms, idx) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  let at = -1;
  for (const term of terms) { const i = t.toLowerCase().indexOf(term.toLowerCase()); if (i >= 0) { at = i; break; } }
  if (at < 0) at = idx || 0;
  const start = Math.max(0, at - 46), end = Math.min(t.length, at + 96);
  let s = esc(t.slice(start, end));
  terms.forEach(term => {
    if (!term) return;
    const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    s = s.replace(re, m => `<mark>${m}</mark>`);
  });
  return (start > 0 ? '…' : '') + s + (end < t.length ? '…' : '');
}

function viewSearch() {
  const q = SRCH.q;
  const rows = SRCH.ran && q ? searchRun(q, SRCH.mode) : [];
  const hot = ['访客', '门禁', '监控调阅', 'AED', '户口', '钥匙', '23:00', '停车', '禁烟', '报销'].slice(0, 12);
  const top = rows[0];
  const related = [];
  if (SRCH.mode === 'rev' && top) {
    const rel = new Set(top.item.related);
    const kws = new Set(top.item.keywords);
    BANK.items.forEach(i => {
      if (i.id === top.item.id) return;
      let n = 0; i.keywords.forEach(k => { if (kws.has(k)) n++; });
      if (n >= 2) rel.add(i.id);
    });
    rel.forEach(id => { const it = itemById(id); if (it) related.push(it); });
  }

  if (QA.tab === 'qa') return qaPanelHTML();

  return `
  <section class="card">
    <div class="sec-head">
      <div><h2>${SRCH.mode === 'fwd' ? '按问题找' : '按答案找'}</h2>
      <p class="muted small" style="margin-top:4px">${SRCH.mode === 'fwd'
      ? '输入问题或关键词，在标题、题目、答案和步骤里找。'
      : '记得一段答案或遇到一种情况？输入几个词，找对应条目和相关内容。'}</p></div>
    </div>
    <div class="seg" style="margin-bottom:12px">
      <button data-qatab="search" aria-pressed="true">普通检索</button>
      <button data-qatab="qa" aria-pressed="false">AI 问答</button>
    </div>
    <div class="seg" style="margin-bottom:13px">
      <button data-srmode="fwd" aria-pressed="${SRCH.mode === 'fwd'}">按问题或关键词找</button>
      <button data-srmode="rev" aria-pressed="${SRCH.mode === 'rev'}">按答案或情况找</button>
    </div>
    <div class="toolbar">
      <div class="searchbox">
        <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input type="search" id="srQ" placeholder="${SRCH.mode === 'fwd' ? '例如：访客限额 / 23:00 / 监控调阅 / Lenel' : '例如：有人晕倒 / 每天最多 3 名访客 / 迁移证过期怎么办'}" value="${esc(SRCH.draft ?? q)}">
      </div>
      <button class="btn btn-primary" data-act="doSearch">搜索</button>
      ${q ? '<button class="btn btn-ghost" data-act="clearSearch">清空</button>' : ''}
    </div>
    <div class="chips" style="margin-top:12px">
      <span class="tiny muted">常见检索：</span>
      ${hot.map(h => `<button class="chip chip-btn sm" data-hot="${esc(h)}">${esc(h)}</button>`).join('')}
    </div>
  </section>

  ${SRCH.ran && q ? `
  <section class="card">
    <div class="sec-head"><h2>${rows.length ? `命中 ${rows.length} 条` : '无命中'}</h2><span class="hint">${esc(q)}</span></div>
    ${rows.length ? rows.map(r => `
      <div class="res">
        <div class="res-h">
          <span class="q-id">${r.item.id}</span>
          <b>${esc(r.item.title)}</b>
          <span class="chip sm">${r.item.handbook ? '学生行为准则' : esc(topicName(r.item.topic))}</span>
        </div>
        <p class="res-snippet">${snippet(r.best.text ?? r.fields[r.best.f], searchTerms(q), r.best.idx)}</p>
        <div class="res-meta">
          <span class="chip sm chip-brand">${r.item.handbook ? '手册原文' : '命中字段：' + (FIELD_LABEL[r.best.f] || r.best.f)}</span>
          ${r.item.keywords.slice(0, 4).map(k => `<span class="chip sm">${esc(k)}</span>`).join('')}
          <span class="spacer"></span>
          <button class="chip chip-btn sm" data-open="${r.item.id}">查看全文 →</button>
        </div>
      </div>`).join('') : `<div class="empty"><b>没有找到匹配条目</b>试试更短的关键词，或切换到${SRCH.mode === 'fwd' ? '反向查询' : '正向查询'}。</div>`}
  </section>` : ''}
  ${qaHandbookCatalogHTML()}

  ${SRCH.mode === 'rev' && related.length ? `
  <section class="card">
    <div class="sec-head"><h2>相关条目</h2><span class="hint">来自关联 FAQ 与共享关键词</span></div>
    <div class="chips">
      ${related.slice(0, 12).map(i => `<button class="chip chip-btn" data-open="${i.id}">${i.id} ${esc(i.title)}</button>`).join('')}
    </div>
  </section>` : ''}`;
}

/* ---------------- 数据 ---------------- */
function viewData() {
  const bytes = (() => { let n = 0; try { for (const k in localStorage) if (k.startsWith('e118.')) n += (localStorage[k] || '').length; } catch (e) { } return n; })();
  return `
  ${learningHistoryHTML()}
  <section class="card">
    <div class="sec-head">
      <div><h2>导出</h2><p class="muted small" style="margin-top:4px">导出内容与题库同源，格式完整可回读。</p></div>
      <select id="expRange" style="width:auto;min-width:150px">
        <option value="all">全部题库（${BANK.items.length} 条）</option>
        <option value="wrong">错题与薄弱条目</option>
        <option value="progress">学习进度报告</option>
      </select>
    </div>
    <div class="fmt-grid">
      <button class="fmt" data-exp="md"><b>Markdown</b><small>.md · 可回读、可版本管理</small></button>
      <button class="fmt" data-exp="docx"><b>Word</b><small>.docx · 带标题层级与样式</small></button>
      <button class="fmt" data-exp="pdf"><b>PDF</b><small>打印排版 · 另存为 PDF</small></button>
      <button class="fmt" data-exp="png"><b>PNG</b><small>当前条目卡片图</small></button>
    </div>
    <p class="tiny muted" style="margin-top:10px">PNG 导出针对「当前打开的条目」；未打开条目时导出题库概览卡。</p>
  </section>

  <section class="card">
    <div class="sec-head"><div><h2>导入</h2><p class="muted small" style="margin-top:4px">导入后替换当前题库，进度按条目编号继续沿用。</p></div></div>
    <button type="button" class="dropzone" id="drop">
      <b>拖入文件，或点击选择</b>
      <small>支持 .md / .txt / .docx / .json / .pdf；.png 作为图片资料归档，不解析为题目</small>
      <span class="chips" style="justify-content:center;margin-top:12px">
        <span class="chip sm">MD</span><span class="chip sm">DOCX</span><span class="chip sm">PDF（文本层）</span><span class="chip sm">TXT</span><span class="chip sm">JSON 备份</span><span class="chip sm">PNG 资料</span>
      </span>
    </button>
    <div id="importStatus" class="small muted" style="margin-top:12px"></div>
  </section>

  ${updateRecoveryHTML()}
  <section class="card">
    <div class="sec-head"><h2>备份与存储</h2><span class="hint">${(bytes / 1024).toFixed(1)} KB</span></div>
    <div class="row wrap">
      <button class="btn btn-soft btn-sm" data-act="backup">导出进度备份（JSON）</button>
      <button class="btn btn-ghost btn-sm" data-act="restore">恢复备份</button>
      <button class="btn btn-ghost btn-sm" data-act="resetBank">恢复内置题库</button>
      <button class="btn btn-danger btn-sm" data-act="resetProgress">清空学习进度</button>
    </div>
    <div class="divider"></div>
    <dl class="kv">
      <dt>题库来源</dt><dd>${esc(BANK.source.file || 'MD指挥中心业务复习手册V6')}${BANK.source.supplement ? ' ＋ ' + esc(BANK.source.supplement) : ''}</dd>
      <dt>运行版本</dt><dd>${APP_VERSION}</dd><dt>文档编号</dt><dd>${esc(BANK.source.code || 'NYUSH-SAFETY-201')}</dd>
      <dt>条目 / 主题</dt><dd>${BANK.items.length} / ${BANK.topics.length}</dd>
      <dt>累计作答</dt><dd>${PH.total.a} 次</dd>
      <dt>已掌握</dt><dd>${masteredCount()} 条</dd>
      <dt>题目内搜索</dt><dd>前端全文索引，离线可用</dd>
    </dl>
  </section>

  <section class="card">
    <div class="sec-head"><h2>云同步</h2><span class="hint">手机与电脑合并进度</span></div>
    <button class="btn btn-soft" data-act="rollback">恢复上次操作前的记录</button><p class="tiny muted">换库、导入或清空前保存一份本机回滚副本；不会上传。</p><div id="cloudCard"><p class="small muted">检测中…</p></div>
  </section>

  <section class="card">
    <div class="sec-head"><h2>图片资料</h2><span class="hint">PNG 导入归档</span></div>
    <div id="imgList" class="chips"><span class="muted small">加载中…</span></div>
  </section>

  <section class="card">
    <details>
      <summary style="cursor:pointer;font-weight:650;font-size:14px">数据结构与存储位置</summary>
      <div class="divider"></div>
      <dl class="kv" style="text-align:left">
        <dt>题库</dt><dd style="text-align:left">内嵌于 HTML（首次打开即可用）；导入后写入 localStorage <code>e118.bank.v1</code></dd>
        <dt>学习进度</dt><dd style="text-align:left"><code>e118.progress.v1</code> — cards[id] = {{a 作答数, c 掌握数, g 最近判定, t 时间, f 标记, best 最高分}}</dd>
        <dt>本轮断点</dt><dd style="text-align:left"><code>e118.session.v1</code> — 题目序列、当前位置、作答结果、草稿</dd>
        <dt>偏好设置</dt><dd style="text-align:left"><code>e118.settings.v1</code> — 外观、题型、范围、题量、顺序</dd>
        <dt>图片资料</dt><dd style="text-align:left">IndexedDB <code>e118img / img</code> — 原始文件 Blob，不进入题库</dd>
        <dt>条目字段</dt><dd style="text-align:left">id · title · topic · question · phrasings[] · keywords[] · answer[] · steps[] · special[] · related[] · links[] · anchors[]</dd>
      </dl>
    </details>
  </section>

  <p class="tiny muted">规则判分基于「要点字符覆盖率 + 关键数字」计算，仅用于自测定位；答案原文以《指挥中心业务复习手册 V6》为准。所有数据保存在本机浏览器，清除浏览器数据会丢失进度，请定期导出备份。</p>`;
}

/* ---------------- 详情抽屉 ---------------- */
function openSheet(id, opener) {
  const handbook = qaHandbookEntry(id);
  if (handbook) {
    sheetState.id = id;
    $('#sheetTitle').textContent = id + ' · ' + handbook.title;
    $('#sheetBody').innerHTML = qaHandbookDrawerHTML(handbook);
    $('#sheetFoot').hidden = true;
    showSheet(opener);
    return;
  }
  const item = itemById(id);
  if (!item) return;
  sheetState.id = id;
  const c = PH.cards[id] || {};
  const st = itemStatus(id);
  $('#sheetTitle').textContent = item.id + ' · ' + item.title;
  $('#sheetBody').innerHTML = `
    <div class="row wrap" style="margin-bottom:14px">
      <span class="chip chip-brand">${esc(topicName(item.topic))}</span>
      <span class="chip ${st === 'ok' ? 'chip-ok' : st === 'bad' ? 'chip-bad' : st === 'mid' ? 'chip-warn' : ''}">${st === 'ok' ? '已掌握' : st === 'bad' ? '待加强' : st === 'mid' ? '学习中' : '未练习'}</span>
      ${c.a ? `<span class="chip">练过 ${c.a} 次 · ${accOf(c)}%</span>` : ''}
      ${c.f ? '<span class="chip chip-warn">已标记</span>' : ''}
      <span class="spacer"></span>
      <span class="tiny muted">${c.t ? tsLabel(c.t) : ''}</span>
    </div>
    <h3 style="font-size:18px;margin-bottom:8px">${esc(item.title)}</h3>
    <p class="q-stem" style="font-size:14.5px">${esc(item.question)}</p>
    ${item.phrasings.length ? `<div class="hint-zone" style="margin-top:12px"><div class="h-label">常见问法</div><ul>${item.phrasings.map(p => `<li>${esc(p)}</li>`).join('')}</ul></div>` : ''}
    ${item.note ? `<p class="tiny muted" style="margin-top:12px">${esc(item.note)}</p>` : ''}
    <div style="margin-top:16px">${revealHTML(item, null)}</div>`;
  const foot = $('#sheetFoot');
  foot.hidden = false;
  foot.innerHTML = `
    <button class="btn btn-primary btn-sm" data-act="practiceOne" data-id="${id}">练这一题</button>
    <button class="btn btn-ghost btn-sm" data-act="flagItem" data-id="${id}">${c.f ? '取消标记' : '标记待复习'}</button>
    <button class="btn btn-ghost btn-sm" data-act="pngItem" data-id="${id}">导出 PNG</button>`;
  showSheet(opener);
}

function showSheet(opener = document.activeElement) {
  const sheet = $('#sheet');
  if (sheet.hidden) {
    sheetState.opener = opener;
    sheetState.overflow = document.body.style.overflow;
    sheet.hidden = false;
    $('#scrim').hidden = false;
    document.body.style.overflow = 'hidden';
    $('#sheetBody').scrollTop = 0;
    document.querySelectorAll('[data-sheet-background]').forEach(node => node.inert = true);
  }
  if (!sheet.contains(document.activeElement)) $('#sheetClose').focus({ preventScroll: true });
}

function closeSheet() {
  if ($('#sheet').hidden) return;
  $('#sheet').hidden = true;
  $('#scrim').hidden = true;
  document.querySelectorAll('[data-sheet-background]').forEach(node => node.inert = false);
  document.body.style.overflow = sheetState.overflow;
  const opener = sheetState.opener;
  if (opener?.isConnected && opener.tabIndex >= 0 && !opener.matches(':disabled') && opener.getClientRects().length) {
    opener.focus({ preventScroll: true });
  } else {
    $('#main').focus({ preventScroll: true });
  }
  sheetState.id = null;
  sheetState.opener = null;
}

function sheetKeydown(event) {
  const sheet = $('#sheet');
  if (sheet.hidden) return false;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeSheet();
  } else if (event.key === 'Tab') {
    const focusable = [...sheet.querySelectorAll('button, a[href], input, select, textarea, summary, [tabindex]')]
      .filter(node => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length);
    const active = document.activeElement;
    if (!focusable.includes(active) || (event.shiftKey ? active === focusable[0] : active === focusable.at(-1))) {
      event.preventDefault();
      (event.shiftKey ? focusable.at(-1) : focusable[0])?.focus();
    }
  }
  return true;
}
