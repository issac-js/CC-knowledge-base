/* ============================================================
   E118 指挥中心业务知识库 · 核心层
   数据：指挥中心业务复习手册 V6（NYUSH-SAFETY-201）
   ============================================================ */

let DEFAULT_BANK = null;
const __bankEl = document.getElementById('bank-data');
const BANK_ENCODING = (__bankEl && __bankEl.dataset && __bankEl.dataset.encoding) || 'json';
if (BANK_ENCODING === 'json') DEFAULT_BANK = JSON.parse(__bankEl.textContent);

/* 默认JSON；--compress启用gzip+base64。兼容构建省略--compress即可。 */
async function decodeBankPayload() {
  const el = document.getElementById('bank-data');
  const raw = (el.textContent || '').trim();
  if (!raw) throw new Error('题库为空');
  if (((el.dataset && el.dataset.encoding) || 'json') !== 'gzip-base64') return JSON.parse(raw);
  if (typeof DecompressionStream === 'undefined') throw new Error('当前浏览器不支持解压题库，请升级系统或使用 Chrome/Edge');
  const bytes = Uint8Array.from(atob(raw), c => c.charCodeAt(0));
  const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  return JSON.parse(text);
}

async function initBank() {
  if (!DEFAULT_BANK) DEFAULT_BANK = await decodeBankPayload();
  BANK = loadJSON(LS.bank, null);
  if (!BANK || !Array.isArray(BANK.items) || !BANK.items.length) BANK = DEFAULT_BANK;
  Object.keys(TOPIC_MAP).forEach(k => delete TOPIC_MAP[k]);
  (BANK.topics || []).forEach(t => { TOPIC_MAP[t.id] = t; });
}
const LS = {
  progress: 'e118.progress.v1',
  settings: 'e118.settings.v1',
  bank: 'e118.bank.v1',
  session: 'e118.session.v1',
  arena: 'e118.arena.v1',
  quickHistory: 'e118.quick-history.v1',
  cloudOwner: 'e118.sync-owner.v2'
};

let storageBlocked = false;
/* ---------- 通用工具 ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function pad(n) { return n < 10 ? '0' + n : '' + n; }
function todayKey(d = new Date()) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function loadJSON(key, fallback) {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch (e) { if(Object.values(LS).includes(key))storageBlocked=true;return fallback; }
}
let __storeWarned = false;
function saveJSON(key, val) {
  if(storageBlocked){toast('本机原记录需要修复，已暂停写入；请先在数据页导出原始备份',4200);return false;}
  try {
    localStorage.setItem(key, JSON.stringify(val));
    return true;
  } catch (e) {
    if (!__storeWarned) {
      __storeWarned = true;
      const why = e && (e.name === 'QuotaExceededError' || /quota/i.test(e.message || '')) ? '本地存储空间不足' : (e && e.message) || '未知错误';
      toast('进度未能保存：' + why + '。请到「数据」导出备份后清理空间', 4200);
    }
    return false;
  }
}
function toast(msg, ms = 2200) {
  const wrap = $('#toast');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; setTimeout(() => el.remove(), 260); }, ms);
}
function isIOS() {
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && 'ontouchend' in document);
}

async function download(blob, filename) {
  // iOS Safari：优先系统分享面板（可「存储到文件」），失败再退回 a[download]
  if (isIOS() && navigator.canShare) {
    try {
      const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
      if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: filename }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  if (isIOS()) toast('已生成文件；若未弹出保存，请在分享面板选「存储到文件」', 4200);
}
function tsLabel(ts) {
  if (!ts) return '—';
  const d = new Date(ts), now = new Date();
  const diff = (now - d) / 1000;
  if (diff < 60) return '刚刚';
  if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前';
  if (diff < 86400) return Math.floor(diff / 3600) + ' 小时前';
  if (diff < 86400 * 7) return Math.floor(diff / 86400) + ' 天前';
  return (d.getMonth() + 1) + '月' + d.getDate() + '日';
}

/* ---------- 状态 ---------- */
let BANK = loadJSON(LS.bank, null);
if (DEFAULT_BANK && (!BANK || !Array.isArray(BANK.items) || !BANK.items.length)) BANK = DEFAULT_BANK;
let PH = loadJSON(LS.progress, null) || { v: 1, cards: {}, days: {}, total: { a: 0, c: 0 } };
if (!PH.cards) PH.cards = {};
if (!PH.days) PH.days = {};
if (!PH.total) PH.total = { a: 0, c: 0 };

let ST = Object.assign({
  theme: 'auto', mode: 'write', order: 'seq', size: 20, range: 'all',
  fontSize: 100, showHints: false, autoNext: false
}, loadJSON(LS.settings, {}));

let SES = loadJSON(LS.session, null);
if (SES && (!SES.ids || !SES.ids.length)) SES = null;

const TOPIC_MAP = Object.create(null);
(BANK && BANK.topics ? BANK.topics : []).forEach(t => { TOPIC_MAP[t.id] = t; });

function itemById(id) { return BANK.items.find(i => i.id === id); }
function topicName(id) { return (TOPIC_MAP[id] || {}).name || id || '未分类'; }
function itemStatus(id) {
  const c = PH.cards[id];
  const review = learningState().schedule[scheduleKey(id)];
  if (review && review.reps >= 2 && review.stability >= 7 && Date.parse(review.due) > Date.now()) return 'ok';
  if (!c || !c.a) return 'new';
  // Historical lexical scores alone are not mastery evidence.
  if (c.g === 0) return 'bad';
  return 'mid';
}
function accOf(card) { return card && card.a ? Math.round(card.c / card.a * 100) : null; }
function masteredCount() { return BANK.items.filter(i => itemStatus(i.id) === 'ok').length; }
function learningCount() { return BANK.items.filter(i => ['mid', 'bad'].includes(itemStatus(i.id))).length; }
function overallAcc() {
  let a = 0, c = 0;
  Object.values(PH.cards).forEach(x => { a += x.a || 0; c += x.c || 0; });
  return a ? Math.round(c / a * 100) : null;
}
function todayStat() {
  const d = PH.days[todayKey()];
  return d || { a: 0, c: 0 };
}
function streakDays() {
  let n = 0; const d = new Date();
  for (; ;) {
    const k = todayKey(d);
    const s = PH.days[k];
    if (s && s.a > 0) { n++; d.setDate(d.getDate() - 1); }
    else if (k === todayKey()) { d.setDate(d.getDate() - 1); if (n === 0) continue; else break; }
    else break;
  }
  return n;
}
function saveProgress() { return saveJSON(LS.progress, PH); }
function saveSettings() { return saveJSON(LS.settings, ST); }
function saveSession() { if(SES)return saveJSON(LS.session,SES);if(storageBlocked)return false;try{localStorage.removeItem(LS.session);return true;}catch(e){toast('会话未能保存，请先导出备份');return false;} }

/* ---------- 高亮渲染（重点加粗上色）---------- */
const NUM_PAT = '\\d{1,2}:\\d{2}|\\d{3,4}-\\d{7,8}|\\d+(?:\\.\\d+)?\\s*(?:单|名|人|天|小时|分钟|分|秒|点|层|元|米|号|台|个|张|次|行|楼|周|月|年|岁|间|倍|码|公里|处|盏|套|份|批|项|条|家|所|辆|平方米)';
const LAT_PAT = '[A-Za-z][A-Za-z0-9\\-\\._/]{1,}';

const hlCache = new WeakMap();
function hlRegex(item) {
  if (hlCache.has(item)) return hlCache.get(item);
  const escapeRe=s=>s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const words=(item.keywords||[]).filter(k=>typeof k==='string'&&k.length>=3&&k.length<=22).sort((a,b)=>b.length-a.length).slice(0,40).map(escapeRe);
  const boundaries='(?:未经[^，。；！？\\n]{0,12}(?:不得|不能)|(?:必须|严禁|禁止|不得|仅限|只有|除非|无需|不必)[^，。；！？\\n]{0,20})';
  const parts=['(?<boundary>'+boundaries+')','(?<number>'+NUM_PAT+')'];
  if(words.length)parts.push('(?<keyword>'+words.join('|')+')');
  parts.push('(?<latin>'+LAT_PAT+')');
  const re=new RegExp(parts.join('|'),'g');hlCache.set(item,re);return re;
}
function rich(text,item) {
  const raw=String(text==null?'':text);if(!item)return esc(raw);
  const re=hlRegex(item);re.lastIndex=0;
  let result='',offset=0,count=0;
  // Escape each source span before markup; never match inside escaped HTML entities.
  for(const match of raw.matchAll(re)){
    result+=esc(raw.slice(offset,match.index));
    const group=match.groups,cls=group.boundary?'hl-emph':group.number?'hl-num':group.keyword?'hl':'hl-lat';
    result+=count++<6?'<b class="'+cls+'">'+esc(match[0])+'</b>':esc(match[0]);
    offset=match.index+match[0].length;
  }
  return result+esc(raw.slice(offset));
}

function stripMd(s) { return String(s || '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'); }

/* ---------- 判分引擎（规则型，非 AI）---------- */
const PUNC_RE = /[\s，。；：、！？,.;:!?（）()「」“”"'\-—…·/\\\[\]{}<>《》|]/g;
function norm(s) { return String(s || '').toLowerCase().replace(PUNC_RE, ''); }
function scoreItem(item, answerText) {
  const u = norm(answerText);
  const ub = new Set();
  for (let i = 0; i < u.length - 1; i++) ub.add(u.slice(i, i + 2));
  const per = item.answer.map(b => {
    const t = norm(b.text);
    if (!t.length) return { score: 0, hit: false };
    if (t.length === 1) {
      const hit = u === t;
      return { score: Number(hit), hit };
    }
    const cov = new Uint8Array(t.length);
    for (let i = 0; i < t.length - 1; i++) {
      if (ub.has(t.slice(i, i + 2))) { cov[i] = 1; cov[i + 1] = 1; }
    }
    let filled = 0; for (let i = 0; i < cov.length; i++) filled += cov[i];
    let base = filled / t.length;
    const nums = (b.text.match(/\d+(?:\.\d+)?/g) || []).filter(n => n.length >= 2 && !/^0\d+$/.test(n));
    const miss = nums.filter(n => u.indexOf(n) < 0);
    if (nums.length && miss.length === nums.length) base = Math.min(base, 0.15);
    else if (miss.length) base *= 0.75;
    return { score: base, hit: base >= 0.4, missing: miss };
  });
  const total = per.length ? per.reduce((s, x) => s + x.score, 0) / per.length : 0;
  const pct = clamp(Math.round(total / 0.55 * 100), 0, 100);
  const reference = item.answer.map(b => b.text).join('；');
  const reasons = [];
  // Conservative cue, not a semantic classifier: uncertainty is shown explicitly.
  if (/(必须|不得|禁止|严禁|授权|核验|无需|不必)/.test(reference) && /(不必|不用|无需|可以|直接|不得|禁止)/.test(answerText) && norm(reference) !== u) reasons.push('核对否定、授权与行动条件');
  const expected = reference.match(/\d+(?:\.\d+)?/g) || [];
  const given = answerText.match(/\d+(?:\.\d+)?/g) || [];
  if (expected.length && (expected.some(n=>!given.includes(n)) || given.some(n=>!expected.includes(n)))) reasons.push('核对关键数字及单位');
  const reviewRequired = reasons.length > 0;
  const grade = reviewRequired ? 0 : pct >= 75 ? 2 : pct >= 45 ? 1 : 0;
  return { pct, grade, per, total, reviewRequired, reasons };
}

/* ---------- 进度写入 ---------- */
function recordAnswer(id, grade, pct) {
  const c = PH.cards[id] || { a: 0, c: 0, g: null, t: 0, f: false, best: 0 };
  const it = itemById(id);
  if (it) c.title = it.title;
  c.a += 1;
  if (grade === 2) c.c += 1;
  c.g = grade; c.t = Date.now();
  c.best = Math.max(c.best || 0, pct || 0);
  PH.cards[id] = c;
  const k = todayKey();
  const d = PH.days[k] || { a: 0, c: 0 };
  d.a += 1; if (grade === 2) d.c += 1;
  PH.days[k] = d;
  PH.total.a += 1; if (grade === 2) PH.total.c += 1;
  if (typeof cloudTouch === 'function') cloudTouch();
}
function toggleFlag(id) {
  const previous=PH.cards[id]?{...PH.cards[id]}:null;
  const c = PH.cards[id] || { a: 0, c: 0, g: null, t: 0, best: 0 };
  c.f = !c.f; c.flagAt = Date.now();
  PH.cards[id] = c;
  if(!saveProgress()){if(previous)PH.cards[id]=previous;else delete PH.cards[id];return previous?previous.f:false;}
  if (typeof cloudTouch === 'function') cloudTouch();
  return c.f;
}
