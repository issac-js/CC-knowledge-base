/* ============================================================
   视图层：导航 / 概览 / 刷题
   ============================================================ */

const ICONS = {
  home: '<svg viewBox="0 0 24 24"><path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z"/></svg>',
  arena: '<svg viewBox="0 0 24 24"><path d="M13 3L5 14h6l-1 7 8-11h-6z"/></svg>',
  library: '<svg viewBox="0 0 24 24"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M8 4v13"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  data: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/><path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/></svg>'
};
const NAVS = [
  { id: 'home', label: '概览' },
  { id: 'arena', label: '练习场' },
  { id: 'library', label: '题库' },
  { id: 'search', label: '检索' },
  { id: 'data', label: '数据' }
];

function currentView() {
  const h = location.hash.replace(/^#\/?/, '');
  const seg = h.split('?')[0] || 'home';
  if(seg==='practice')return 'practice';
  return seg==='scenario' && scenarioState ? 'scenario' : NAVS.some(n => n.id === seg) ? seg : 'home';
}
function queryParams() {
  const h = location.hash;
  const qi = h.indexOf('?');
  const out = {};
  if (qi < 0) return out;
  h.slice(qi + 1).split('&').forEach(kv => {
    const [k, v] = kv.split('=');
    if (k) out[decodeURIComponent(k)] = decodeURIComponent(v || '');
  });
  return out;
}
function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

function renderNav() {
  const view = currentView(),cur=['practice','scenario'].includes(view)?'arena':view;
  const tabs = NAVS.map(n => `<button class="tab" data-nav="${n.id}" ${n.id === cur ? 'aria-current="page"' : ''}>${n.label}</button>`).join('');
  $('#tabs').innerHTML = tabs;
  $('#tabbar').innerHTML = NAVS.map(n => `<button data-nav="${n.id}" ${n.id === cur ? 'aria-current="page"' : ''}>${ICONS[n.id]}<span>${n.label}</span></button>`).join('');
}

/* ============================================================
   概览
   ============================================================ */
function viewHome() {
  const total = BANK.items.length;
  const m = masteredCount(), l = learningCount(), nw = total - m - l;
  const acc = overallAcc();
  const ts = todayStat();
  const pct = total ? Math.round(m / total * 100) : 0;
  const nextId = SES ? SES.ids[SES.idx] : null;
  const nextItem = nextId ? itemById(nextId) : null;

  const topics = BANK.topics.map(t => {
    const its = BANK.items.filter(i => i.topic === t.id);
    const done = its.filter(i => itemStatus(i.id) === 'ok').length;
    const p = its.length ? Math.round(done / its.length * 100) : 0;
    return { ...t, count: its.length, done, p };
  }).sort((a, b) => b.count - a.count);

  const weak = BANK.items.map(i => ({ i, c: PH.cards[i.id] }))
    .filter(x => x.c && x.c.a > 0 && x.c.c / x.c.a < 0.7)
    .sort((a, b) => (a.c.c / a.c.a) - (b.c.c / b.c.a) || b.c.a - a.c.a)
    .slice(0, 4);

  const flagged = BANK.items.filter(i => (PH.cards[i.id] || {}).f);
  const wrong = BANK.items.filter(i => { const c = PH.cards[i.id]; return c && c.a > 0 && c.c / c.a < 0.5; });

  return `
  ${arenaEntryHTML()}
  ${quickEntryHTML()}
  ${learningHomeHTML()}
  <section class="hero">
    <div class="hero-in">
      <div class="hero-main">
        <div class="hero-kicker">NYU Shanghai · Campus Safety · E118</div>
        <h1>指挥中心业务知识库</h1>
        <p>${esc(BANK.source.code || 'NYUSH-SAFETY-201')} · 共 ${total} 个业务条目、${BANK.topics.length} 个主题。做题记进度，按主题找内容；输入问题或答案里的词，都能查。</p>
        <div class="hero-actions">
          ${SES && nextItem
      ? `<button class="btn btn-light" data-act="resume">继续上次 · ${esc(nextItem.title)}</button>
             <button class="btn btn-ghost" data-act="newSession" style="background:rgba(255,255,255,.12);border-color:rgba(255,255,255,.35);color:#fff">重新开始一轮</button>`
      : `<button class="btn btn-light" data-act="gotoPractice">开始刷题</button>
             <button class="btn btn-ghost" data-act="gotoLibrary" style="background:rgba(255,255,255,.12);border-color:rgba(255,255,255,.35);color:#fff">浏览题库</button>`}
        </div>
      </div>
      <div class="hero-side">
        <div class="hero-ring" style="--pct:${pct}%">
          <div><b>${pct}%</b><small>回忆较稳</small></div>
        </div>
      </div>
    </div>
  </section>

  <section class="kpis">
    <div class="kpi k-brand"><div class="k-label">回忆较稳</div><div class="k-val">${m}</div><div class="k-sub">共 ${total} 条 · ${pct}%</div></div>
    <div class="kpi k-warn"><div class="k-label">学习中</div><div class="k-val">${l}</div><div class="k-sub">练过但未稳固</div></div>
    <div class="kpi"><div class="k-label">未开始</div><div class="k-val">${nw}</div><div class="k-sub">尚未作答</div></div>
    <div class="kpi ${acc !== null && acc >= 75 ? 'k-ok' : ''}"><div class="k-label">总正确率</div><div class="k-val">${acc === null ? '—' : acc + '%'}</div><div class="k-sub">今日 ${ts.a} 题 · ${ts.a ? Math.round(ts.c / ts.a * 100) + '%' : '未开始'}</div></div>
  </section>

  <div class="grid-2">
    <section class="card">
      <div class="sec-head">
        <h2>主题进度</h2>
        <button class="btn btn-sm btn-ghost" data-act="gotoLibrary">全部题库</button>
      </div>
      ${topics.map(t => `
        <div class="topic-row" data-topic="${esc(t.id)}">
          <div class="t-name">${esc(t.name)}<span class="chip sm">${t.count}</span></div>
          <div class="t-meta">${t.done}/${t.count} · ${t.p}%</div>
          <div class="bar ${t.p >= 80 ? 'ok' : ''}"><i style="width:${t.p}%"></i></div>
        </div>`).join('')}
    </section>

    <div class="stack">
      <section class="card">
        <div class="sec-head"><h2>下一步</h2><span class="hint">按薄弱优先</span></div>
        <div class="quick-list">
          <button class="quick" data-act="quick" data-range="wrong"><span>错题重练</span><small>${wrong.length} 条 · 正确率低于 50%</small></button>
          <button class="quick" data-act="quick" data-range="unmastered"><span>未掌握</span><small>${total - m} 条 · 含未开始</small></button>
          <button class="quick" data-act="quick" data-range="flagged"><span>标记待复习</span><small>${flagged.length} 条</small></button>
          <button class="quick" data-act="quick" data-range="all"><span>随机 20 题</span><small>全题库抽测</small></button>
        </div>
      </section>

      <section class="card">
        <div class="sec-head"><h2>薄弱条目</h2><span class="hint">${streakDays()} 天连续</span></div>
        ${weak.length ? weak.map(x => `
          <button class="weak-row" data-open="${x.i.id}">
            <span class="dot ${itemStatus(x.i.id) === 'bad' ? 'bad' : 'warn'}"></span>
            <span class="w-main">${esc(x.i.title)}</span>
            <span class="w-acc">${Math.round(x.c.c / x.c.a * 100)}%</span>
          </button>`).join('') : '<p class="muted small" style="padding:8px 0">还没有作答记录。先做一轮 20 题，这里会自动列出薄弱条目。</p>'}
      </section>
    </div>
  </div>`;
}

/* ============================================================
   刷题
   ============================================================ */
function setupHTML() {
  const total = BANK.items.length;
  const scopeCount = buildIds(true).length;
  const ranges = [
    ['all', '全部题库', total],
    ['due', '到期复习', dueIds().length], ['retest', '订正复测', retestIds().length],
    ['unmastered', '未掌握', BANK.items.filter(i => itemStatus(i.id) !== 'ok').length],
    ['wrong', '错题本', BANK.items.filter(i => { const c = PH.cards[i.id]; return c && c.a > 0 && c.c / c.a < 0.5; }).length],
    ['flagged', '标记', BANK.items.filter(i => (PH.cards[i.id] || {}).f).length]
  ];
  return `
  ${quickEntryHTML()}
  <section class="card">
    <div class="sec-head">
      <div>
        <h2>开始一轮练习</h2>
        <p class="muted small" style="margin-top:4px">每答完一题立即计入进度；中途退出会保存断点。</p>
      </div>
      <span class="chip chip-brand">${scopeCount} 题可选</span>
    </div>

    <div class="setup-grid">
      <div class="field">
        <label>练习范围</label>
        <div class="seg" data-seg="range">
          ${ranges.map(([v, l, n]) => `<button data-v="${v}" aria-pressed="${ST.range === v}">${l} <span class="tiny">${n}</span></button>`).join('')}
        </div>
      </div>
      <div class="field">
        <label>主题筛选（可选）</label>
        <select id="setupTopic">
          <option value="">不限主题</option>
          ${BANK.topics.map(t => `<option value="${esc(t.id)}" ${ST.topic === t.id ? 'selected' : ''}>${esc(t.name)}（${BANK.items.filter(i => i.topic === t.id).length}）</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label>出题顺序</label>
        <div class="seg" data-seg="order">
          <button data-v="seq" aria-pressed="${ST.order === 'seq'}">顺序</button>
          <button data-v="rand" aria-pressed="${ST.order === 'rand'}">随机</button>
        </div>
      </div>
      <div class="field">
        <label>本轮题量</label>
        <div class="seg" data-seg="size">
          ${[10, 20, 50].map(v => `<button data-v="${v}" aria-pressed="${String(ST.size) === String(v)}">${v} 题</button>`).join('')}
          <button data-v="all" aria-pressed="${ST.size === 'all'}">全部</button>
        </div>
      </div>
      <div class="field">
        <label>作答方式</label>
        <div class="seg" data-seg="mode">
          <button data-v="write" aria-pressed="${ST.mode === 'write'}">要点核对</button>
          <button data-v="recall" aria-pressed="${ST.mode === 'recall'}">回忆自评</button>
        </div>
        <p class="tiny muted" style="margin-top:6px">${ST.mode === 'write'
      ? '先写自己的答案，再对照原文。系统只检查词句和数字，可能看错，需要你核对。'
      : '先在心里回忆，再显示答案自评三档，适合快速过题。'}</p>
      </div>
    </div>

    <div class="divider"></div>
    <div class="row wrap">
      <button class="btn btn-primary" data-act="start">开始练习</button>
      <span class="small muted">覆盖分仅供定位要点，不代表语义正确或实际处置能力。</span>
    </div>
  </section>`;
}

function buildIds(countOnly) {
  let pool = BANK.items.slice();
  const r = ST.range;
  if (r === 'due') pool = pool.filter(i=>dueIds().includes(i.id));
  else if (r === 'retest') pool = pool.filter(i=>retestIds().includes(i.id));
  else if (r === 'unmastered') pool = pool.filter(i => itemStatus(i.id) !== 'ok');
  else if (r === 'wrong') pool = pool.filter(i => { const c = PH.cards[i.id]; return c && c.a > 0 && c.c / c.a < 0.5; });
  else if (r === 'flagged') pool = pool.filter(i => (PH.cards[i.id] || {}).f);
  if (ST.topic) pool = pool.filter(i => i.topic === ST.topic);
  if (ST.order === 'rand') pool = shuffle(pool); else pool.sort((a, b) => a.no - b.no);
  const n = ST.size === 'all' ? pool.length : Math.min(parseInt(ST.size, 10) || 20, pool.length);
  pool = pool.slice(0, n);
  return countOnly ? pool : pool.map(i => i.id);
}


function quizTopHTML() {
  const total = SES.ids.length;
  const done = Object.keys(SES.results).length;
  const right = Object.values(SES.results).filter(r => r.g === 2).length;
  const pct = total ? Math.round(done / total * 100) : 0;
  return `
  <div class="prac-top">
    <button class="btn btn-sm btn-ghost" data-act="exitSession">退出</button>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <span class="counter">${Math.min(SES.idx + 1, total)} / ${total}</span>
    <span class="chip sm ${right && right / Math.max(done, 1) >= 0.75 ? 'chip-ok' : ''}">正确率 ${done ? Math.round(right / done * 100) + '%' : '—'}</span>
  </div>`;
}

const knowledgeLinkCache = new WeakMap();

function knowledgeLinks(item) {
  if (knowledgeLinkCache.has(item)) return knowledgeLinkCache.get(item);
  const found = new Map();
  const add = (link, pointId, context) => {
    const raw = typeof link?.u === 'string' ? link.u : '';
    if (!/^https?:\/\//iu.test(raw) || /[\s<>"'（）]/u.test(raw)) return;
    let url;
    try { url = new URL(raw); } catch (_) { return; }
    if (url.username || url.password || found.has(url.href)) return;
    const label = String(link.t || '').trim() || (context ? context.split(/[:：]/u, 1)[0] : '');
    found.set(url.href, { u: url.href, t: label, pointId: pointId || `links:${found.size}`, context });
  };
  for (const sec of ['answer', 'steps', 'special']) {
    item[sec].forEach(({text, links}, i) => {
      const pointId = `${sec}:${i}`;
      for (const link of links || []) add(link, pointId, text);
      for (const match of text.matchAll(/https?:\/\/[^\s<>"'（）。，；、]+/giu)) {
        add({ u: match[0].replace(/[).,!;]+$/u, '') }, pointId, text);
      }
    });
  }
  for (const link of item.links || []) add(link, '', '');
  const result = [...found.values()];
  knowledgeLinkCache.set(item, result);
  return result;
}

function linkLabel(l) {
  if (l.t && !/^https?:\/\//.test(l.t)) return l.t;
  try {
    const u = new URL(l.u);
    const path = u.pathname.replace(/\/$/, '');
    const short = u.hostname.replace(/^www\./, '') + (path.length > 1 ? path.slice(0, 34) : '');
    return short;
  } catch (e) { return l.u; }
}

function revealHTML(item, res) {
  const labels = item.labels || [];
  const hasLabels = labels.length > 0;
  const sequence = hasLabels ? labels : item.keywords.slice(0, 4);
  const anchors = (item.anchors || []).slice(0, 8);

  return `
  <div class="reveal">
  ${teachingHTML(item)}
  ${knowledgeHTML(item)}
    <div class="block">
      <div class="block-h">答题要点 <span class="sub">逐条对照${res && res.per ? '，绿底为已命中' : ''}</span></div>
      <ul class="bullets">
        ${item.answer.map((b, i) => {
    const hit = res && res.per ? res.per[i] && res.per[i].hit : null;
    return `<li class="${hit === true ? 'hit' : hit === false ? 'miss' : ''}" data-pt="answer:${i}">
          <span class="idx">${i + 1}</span>
          <span>${b.label ? `<span class="lab">${esc(b.label)}</span><span class="sep">：</span>` : ''}${rich(b.body || b.text, item)}${hit === true ? '<span class="hit-tag" style="color:var(--ok)">✓ 命中</span>' : hit === false ? '<span class="hit-tag" style="color:var(--bad)">未命中</span>' : ''}</span>
        </li>`;
  }).join('')}
      </ul>
    </div>

    <div class="block">
      <div class="block-h">解题思路 <span class="sub">先看条件 · 再定行动 · 核对例外</span></div>
      <div class="reasoning">
        <div class="reason-grid">
          <div class="reason-cell">
            <h4>这题在问什么</h4>
            <div class="chips">${sequence.map(l => `<span class="chip sm chip-brand">${esc(l)}</span>`).join('')}</div>
          </div>
          <div class="reason-cell">
            <h4>答题顺序</h4>
            ${hasLabels
      ? `<div class="flow">${sequence.map((l, i) => `<span class="flow-i">${esc(l)}</span>`).join('<span class="flow-a">→</span>')}</div>
                 <p class="tiny muted" style="margin-top:7px">按原文要点依次核对。这是阅读顺序；实际先后行动要结合本题条件。</p>`
      : `<p style="font-size:13px;line-height:1.8">共 ${item.answer.length} 条要点：先找<b>“什么条件、谁能做”</b>，再说<b>“先做什么、后做什么”</b>，最后核对<b>例外和需要转交的情况</b>。</p>`}
          </div>
          <div class="reason-cell">
            <h4>要记住的数字与名称</h4>
            <div class="anchor-list">${anchors.length ? anchors.map(a => `<span class="anchor" title="${esc(a.ctx)}">${esc(a.v)}</span>`).join('') : '<span class="muted small">当前条目未标出数字提示，请对照原文</span>'}</div>
          </div>
          <div class="reason-cell">
            <h4>特别要注意</h4>
            <ul>${(item.special.length ? item.special : [{ text: '当前未列出特殊情形；请核对适用条件，不能据此排除例外。' }]).map((s, i) => `<li${item.special.length ? ` data-pt="special:${i}"` : ''}>${rich(s.text,item)}</li>`).join('')}</ul>
          </div>
        </div>
      </div>
    </div>

    ${item.steps.length ? `
    <div class="block">
      <div class="block-h">操作步骤 <span class="sub">${item.steps.length} 步</span></div>
      <ul class="bullets">
        ${item.steps.map((s, i) => `<li data-pt="steps:${i}"><span class="idx">${i + 1}</span><span>${s.label ? `<span class="lab">${esc(s.label)}</span><span class="sep">：</span>` : ''}${rich(s.body || s.text, item)}</span></li>`).join('')}
      </ul>
    </div>` : ''}

    ${item.related.length ? `
    <div class="block">
      <div class="block-h">关联条目</div>
      <div class="chips">
        ${item.related.map(rid => {
    const r = itemById(rid);
    return r ? `<button class="chip chip-btn" data-open="${rid}">${rid} ${esc(r.title)}</button>` : `<span class="chip">${rid}</span>`;
  }).join('')}
      </div>
    </div>` : ''}

    ${knowledgeLinks(item).length ? `
    <div class="block">
      <div class="block-h">相关链接</div>
      <ul class="link-list">
        ${knowledgeLinks(item).map(l => `<li ${l.pointId.startsWith('links:') ? `data-pt="${l.pointId}"` : ''}><a href="${esc(l.u)}" target="_blank" rel="noopener" title="${esc(l.u)}">${esc(linkLabel(l))}</a></li>`).join('')}
      </ul>
    </div>` : ''}
  </div>`;
}

function viewPractice() {
  if (!SES) return setupHTML();
  if (SES.idx >= SES.ids.length) return summaryHTML();

  const id = SES.ids[SES.idx];
  const item = itemById(id);
  if (!item) { SES.idx++; saveSession(); return viewPractice(); }
  const res = SES.results[id];
  const graded = !!res;
  const revealed = !!(SES.revealed && SES.revealed[id]);
  const showAnswer = graded || revealed;
  const MODE = SES.mode || ST.mode;
  const card = PH.cards[id] || {};
  const topic = topicName(item.topic);

  const gradeBtns = (cur) => [[2, '自评正确'], [1, '模糊'], [0, '需重练']]
    .map(([g, l]) => `<button class="grade ${cur === g ? 'on' : ''}" data-grade="${g}" data-g="${g}">${l}</button>`).join('');

  const answerZone = MODE === 'write'
    ? (graded ? ''
      : `<div class="answer-foot">
           <button class="btn btn-primary" data-act="submit">提交核对</button>
           <button class="btn btn-ghost btn-sm" data-act="giveup">不会，直接看答案</button>
           <span class="tip kbd-hint">Ctrl / ⌘ + Enter 提交</span>
         </div>`)
    : (graded ? '' : revealed
      ? `<div class="verdict is-pending" style="background:var(--surface-2);border-color:var(--line)">
           <div>
             <div class="v-label">看完答案，给自己打分</div>
             <div class="v-note">自评立即计入进度；与规则判分互相独立，可随时改判</div>
           </div>
           <div class="spacer"></div>
           <div class="grade-bar">${gradeBtns(null)}</div>
         </div>`
      : `<div class="answer-foot">
           <button class="btn btn-primary" data-act="reveal">显示答案</button>
           <span class="tip">先完整回忆一遍再看答案，记忆效果更好</span>
         </div>`);

  const verdict = graded ? (() => {
    const v = res.g;
    const cls = v === 2 ? 'is-ok' : v === 1 ? 'is-mid' : 'is-bad';
    const text = res.reviewRequired ? '表述待复核' : res.auto === false ? '人工评价' : '文字覆盖参考';
    const score = res.pct != null ? res.pct : (v === 2 ? 100 : v === 1 ? 60 : 20);
    let note;
    if (res.auto === false) note = res.enginePct != null ? `人工改判 · 引擎原判 ${res.enginePct} 分` : '人工自评，已计入进度';
    else if (res.per) note = `命中 ${res.per.filter(p => p.hit).length}/${res.per.length} 个要点 · 可改判`;
    else note = '自评结果已计入进度';
    return `<div class="verdict ${cls}">
      <div><div class="v-score">${score}<span style="font-size:14px;font-weight:600"> 分</span></div></div>
      <div>
        <div class="v-label">${text}${res.auto === false ? (res.enginePct != null ? ' · 已改判' : ' · 自评') : ''}</div>
        <div class="v-note">${note}</div>
      </div>
      <div class="spacer"></div>
      <div class="grade-bar">
        <span class="g-label">改判</span>
        ${gradeBtns(res.g)}
      </div>
    </div>`;
  })() : '';

  return `
  ${quizTopHTML()}
  <article class="qcard">
    <div class="qcard-head">
      <span class="q-id">${item.id}</span>
      <span class="chip sm chip-brand">${esc(topic)}</span>
      <span class="chip sm ${card.f ? 'chip-warn' : ''}" data-act="flag" role="button" tabindex="0" title="标记待复习">${card.f ? '★ 已标记' : '☆ 标记'}</span>
      <div class="spacer"></div>
      <span class="tiny muted">${card.a ? `练过 ${card.a} 次 · 正确率 ${accOf(card)}%` : '首次练习'}</span>
    </div>
    <div class="qcard-body">
      <h2 class="q-title">${esc(item.title)}</h2>
      <p class="q-stem">${esc(item.question)}</p>
      ${showAnswer ? '' : `<details class="hint-zone" ${ST.showHints ? 'open' : ''}>
        <summary class="h-label" style="cursor:pointer;list-style:none">提示 · 关键词与常见问法</summary>
        <div style="margin-top:9px">
          <div class="chips">${item.keywords.slice(0, 10).map(k => `<span class="chip sm">${esc(k)}</span>`).join('')}</div>
          ${item.phrasings.length ? `<ul style="margin-top:9px">${item.phrasings.slice(0, 5).map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
        </div>
      </details>`}
    </div>
    <div class="answer-zone">
      ${!showAnswer && MODE === 'write' ? `<textarea class="answer" id="answerBox" maxlength="4000" placeholder="用自己的话写出要点：结论 + 条件 + 数字。不确定也先写，判分会告诉你漏了哪几条。">${esc(SES.drafts[id] || '')}</textarea>` : ''}
      ${answerZone}
      ${verdict}
      ${showAnswer ? revealHTML(item, graded ? res : null) : ''}
      ${graded ? learningResultHTML(res) : ''}
    </div>
  </article>

  <div class="prac-foot">
    <button class="btn btn-ghost btn-sm" data-act="prev" ${SES.idx === 0 ? 'disabled' : ''}>← 上一题</button>
    <span class="spacer"></span>
    <button class="btn btn-ghost btn-sm" data-act="end">结束本轮</button>
    <button class="btn btn-primary" data-act="next">${SES.idx === SES.ids.length - 1 ? '完成并查看结果' : '下一题 →'}</button>
  </div>`;
}

function summaryHTML() {
  const ids = SES.ids;
  const results = ids.map(id => ({ id, r: SES.results[id], item: itemById(id) })).filter(x => x.r);
  const right = results.filter(x => x.r.g === 2).length;
  const mid = results.filter(x => x.r.g === 1).length;
  const bad = results.filter(x => x.r.g === 0).length;
  const acc = results.length ? Math.round(right / results.length * 100) : 0;
  const mins = Math.max(1, Math.round((Date.now() - SES.startedAt) / 60000));
  const wrongIds = results.filter(x => x.r.g !== 2).map(x => x.id);

  return `
  <section class="card" style="text-align:center;padding:34px 22px">
    <div class="hero-kicker" style="color:var(--muted)">本轮结束</div>
    <h2 style="font-size:34px;margin-top:8px;letter-spacing:-.03em">${acc}<span style="font-size:18px">%</span></h2>
    <p class="muted" style="margin-top:6px">作答 ${results.length} / ${ids.length} 题 · 用时约 ${mins} 分钟</p>
    <div class="chips" style="justify-content:center;margin-top:16px">
      <span class="chip chip-ok">掌握 ${right}</span>
      <span class="chip chip-warn">模糊 ${mid}</span>
      <span class="chip chip-bad">未掌握 ${bad}</span>
      <span class="chip">标记 ${BANK.items.filter(i => (PH.cards[i.id] || {}).f).length}</span>
    </div>
    <div class="row wrap" style="justify-content:center;margin-top:22px">
      ${wrongIds.length ? `<button class="btn btn-primary" data-act="retryWrong">只刷错题（${wrongIds.length}）</button>` : ''}
      <button class="btn btn-soft" data-act="newSession">再来一轮</button>
      <button class="btn btn-ghost" data-act="gotoHome">返回概览</button>
    </div>
  </section>

  ${wrongIds.length ? `
  <section class="card">
    <div class="sec-head"><h2>需要回看</h2><span class="hint">点击查看完整答案</span></div>
    <div class="lib-list">
      ${wrongIds.map(id => {
    const it = itemById(id); const r = SES.results[id];
    return `<button class="lib-row" data-open="${id}">
          <span class="r-id">${id}</span>
          <span><span class="r-title">${esc(it.title)}</span><span class="r-sub">${esc(topicName(it.topic))} · ${r.per ? `命中 ${r.per.filter(p => p.hit).length}/${r.per.length} 要点` : '自评未掌握'}</span></span>
          <span class="r-right"><span class="dot ${r.g === 0 ? 'bad' : 'warn'}"></span>${r.pct != null ? r.pct + ' 分' : ''}</span>
        </button>`;
  }).join('')}
    </div>
  </section>` : ''}`;
}
