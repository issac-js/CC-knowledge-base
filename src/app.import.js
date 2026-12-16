/* ============================================================
   导入层：MD / TXT / DOCX / PDF / JSON / PNG
   ============================================================ */

function decodeXml(s) {
  return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
}
function unescapeMD(t) {
  return String(t || '').replace(/\\([\\`*_{}[\]()#+\-.!|:])/g, '$1');
}
function cleanInline(t) {
  return unescapeMD(t).replace(/[ \t]+/g, ' ').replace(/^[\s|]+|[\s|]+$/g, '');
}
function splitLinks(t) {
  const links = [];
  const seen = new Set();
  let plain = String(t).replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, (m, txt, url) => {
    const u = url.trim();
    if (!seen.has(u)) { seen.add(u); links.push({ t: /^https?:\/\//.test(txt) ? '' : cleanInline(txt), u }); }
    return txt;
  });
  const bare = plain.match(/https?:\/\/[^\s)，、；]+/g) || [];
  bare.forEach(u => { if (!seen.has(u)) { seen.add(u); links.push({ t: '', u }); } });
  plain = plain.replace(/https?:\/\/[^\s)，、；]+/g, '');
  return { plain: cleanInline(plain), links };
}
function parseListJS(txt) {
  const out = [];
  let cur = null;
  String(txt || '').split('\n').forEach(line => {
    const s = line.trim();
    if (!s) return;
    const m = s.match(/^(?:\d+[.)、]|[-*·•])\s*(.+)$/);
    if (m) { if (cur !== null) out.push(cur); cur = m[1]; }
    else if (cur !== null) cur += ' ' + s;
    else cur = s;
  });
  if (cur !== null) out.push(cur);
  return out.map(it => {
    const r = splitLinks(it);
    return { text: r.plain.replace(/\s{2,}/g, ' '), links: r.links };
  }).filter(x => x.text || x.links.length);
}
function parsePlainJS(txt) {
  const parts = String(txt || '').split('\n').map(s => s.trim()).filter(Boolean);
  const out = [];
  parts.forEach(p => {
    const isItem = /^(?:\d+[.)、]|[-*·•])\s/.test(p);
    if (out.length && !isItem && !/[。；.!?！？]$/.test(out[out.length - 1])) out[out.length - 1] += p;
    else out.push(p);
  });
  return out.map(p => splitLinks(p.replace(/^(?:\d+[.)、]|[-*·•])\s*/, '')).plain.replace(/\s{2,}/g, ' ')).filter(Boolean);
}
function splitLabel(t) {
  const m = /^([^：:，。；、]{2,16})[：:]\s*(.+)$/.exec(t);
  if (m) return { label: m[1].trim(), body: m[2].trim() };
  return { label: '', body: t };
}

/* ---------------- Markdown / 纯文本 ---------------- */
function handbookId(raw) {
  const id = raw.normalize('NFKC').replace(/[ \t]+/g, '');
  const faq = id.match(/^FAQ-?(\d+)$/i);
  return faq ? 'FAQ-' + faq[1].padStart(3, '0') : id.replace(/^ops-/i, 'OPS-');
}

function handbookRelated(raw) {
  const ids = raw.replace(/\bFAQ[ \t]*[-－]?[ \t]*(\d+)(?![A-Za-z0-9_-])/gi, (_, n) => 'FAQ-' + n.padStart(3, '0'))
    .normalize('NFKC').match(/[A-Za-z0-9_-]+/g) || [];
  return [...new Set(ids.filter(id => validId(id) && /[\d_-]/.test(id)).map(handbookId))];
}

function parseHandbook(raw, fallbackName) {
  const text = String(raw).replace(/\r\n?/g, '\n');
  const items = [];
  const headings = [...text.matchAll(/^[ \t]{0,3}##[ \t]*([^#\s][^\n]*)$/gm)];
  const heads = headings.flatMap((m, index) => {
    const body = text.slice(m.index + m[0].length, headings[index + 1]?.index ?? text.length);
    const heading = m[1].trim();
    const numbered = /^(FAQ[ \t]*[-－]?[ \t]*\d+|OPS[-－]\d+[a-z]?)(?:[ \t]+(.*)|$)/i.exec(heading);
    const other = /^([A-Za-z0-9_-]{1,32})[ \t]+(.+)$/.exec(heading);
    const exported = /<!--\s*topic:[a-z0-9_-]+\s*-->/i.test(body)
      || (/^###\s*问题\s*$/m.test(body) && /^###\s*标准答案\s*$/m.test(body) && /[\d_-]/.test(other?.[1] || ''));
    const parsed = numbered || (exported && other);
    if (!parsed || !validId(handbookId(parsed[1]))) return [];
    return [{ id: handbookId(parsed[1]), title: cleanInline(parsed[2] || ''), body }];
  });

  const sectionsOf = (body) => {
    const secs = {};
    let cur = null;
    body.split('\n').forEach(line => {
      const hm = /^\s{0,4}#{3,4}\s*(.+?)\s*$/.exec(line);
      if (hm) { cur = hm[1].trim(); secs[cur] = []; return; }
      if (cur) secs[cur].push(line);
    });
    const out = {};
    Object.keys(secs).forEach(k => { out[k] = secs[k].join('\n'); });
    return out;
  };

  if (heads.length) {
    heads.forEach(h => {
      const body = h.body;
      const secs = sectionsOf(body);
      const pick = (...names) => {
        for (const n of names) {
          const k = Object.keys(secs).find(x => x.replace(/\s/g, '') === n);
          if (k) return secs[k];
        }
        return '';
      };
      const q = pick('问题');
      const topicTag = /<!--\s*topic:([a-z0-9_-]+)\s*-->/.exec(body);
      const item = {
        id: h.id, title: h.title,
        question: parsePlainJS(q).join(' '),
        phrasings: parsePlainJS(pick('用户可能这样问')),
        keywords: cleanInline(pick('关键词')).split(/[、,，]/).map(s => s.trim()).filter(Boolean),
        answer: parseListJS(pick('标准答案')),
        steps: parseListJS(pick('操作步骤')),
        special: parseListJS(pick('特殊情况')),
        related: handbookRelated(pick('关联FAQ')),
        links: parseListJS(pick('相关链接')).reduce((acc, b) => acc.concat(b.links), []),
        _topic: topicTag ? topicTag[1] : ''
      };
      if (!item.question && body.trim()) item.question = body.trim().split('\n')[0];
      if (item.answer.length || item.question) items.push(item);
    });
  } else {
    // 没有编号结构：按一/二级标题切成条目（兼容旧版操作手册）
    const hp = /^[ \t]{0,3}(#{1,2})[ \t]+(.+)$/gm;
    const all = [];
    let h;
    while ((h = hp.exec(text))) all.push({ lvl: h[1].length, title: cleanInline(h[2]), start: h.index, end: h.index + h[0].length });
    const lvl1 = all.filter(x => x.lvl === 1);
    const lvl2 = all.filter(x => x.lvl === 2);
    // 选择标题更多的一层；数量接近时优先二级标题
    const heads2 = (lvl2.length >= 3 && lvl2.length >= lvl1.length * 0.6) ? lvl2 : (lvl1.length ? lvl1 : lvl2);
    window.__lastParseFallback = true;

    const cleanTitle = (t) => t.replace(/\*\*/g, '').replace(/[`*_]/g, '').replace(/\s+/g, ' ').trim();

    heads2.forEach((hh, idx) => {
      const body = text.slice(hh.end, idx + 1 < heads2.length ? heads2[idx + 1].start : text.length).trim();
      if (!body) return;
      const title = cleanTitle(hh.title);
      if (!title) return;
      // 列表项优先，其次按段落/句号切
      const lines = body.split('\n').map(x => x.trim()).filter(Boolean);
      const listy = lines.filter(x => /^(?:\d+[.)、]|[-*·•])\s+/.test(x)).map(x => x.replace(/^(?:\d+[.)、]|[-*·•])\s+/, ''));
      let items2 = listy.filter(x => x.length > 4).slice(0, 10);
      if (items2.length < 2) {
        items2 = body.replace(/[#*`>]/g, ' ')
          .split(/[\n。]/).map(x => x.trim()).filter(x => x.length > 8).slice(0, 8);
      }
      const ans = items2.map(t2 => {
        const r2 = splitLinks(t2);
        return { text: r2.plain, links: r2.links };
      }).filter(x => x.text);
      if (!ans.length) return;
      items.push({
        id: 'FAQ-' + String(items.length + 1).padStart(3, '0'),
        title: title.slice(0, 40),
        question: title.replace(/^\d+[-.\s]*/, '') + ' —— 要点是什么？',
        phrasings: [], keywords: [], answer: ans, steps: [], special: [],
        related: [], links: [], _topic: ''
      });
    });
  }
  return items;
}

function normalizeImported(items, fileName) {
  const topics = BANK.topics.slice();
  if (!topics.some(t => t.id === 'general')) topics.push({ id: 'general', name: '未分类', desc: '导入条目' });
  const byId = {};
  BANK.items.forEach(i => { byId[i.id] = i; });

  const out = items.map((it, idx) => {
    const no = parseInt((it.id.match(/\d+/) || [String(idx + 1)])[0], 10);
    let topic = it._topic;
    if (!topic || !topics.some(t => t.id === topic)) {
      const same = byId[it.id];
      topic = same && same.title === it.title ? same.topic : 'general';
    }
    const answer = it.answer.map(b => {
      const l = splitLabel(b.text);
      return { text: b.text, links: b.links || [], label: l.label, body: l.body, keys: [] };
    });
    const steps = it.steps.map(b => { const l = splitLabel(b.text); return { text: b.text, links: b.links || [], label: l.label, body: l.body, keys: [] }; });
    const special = it.special.map(b => { const l = splitLabel(b.text); return { text: b.text, links: b.links || [], label: l.label, body: l.body, keys: [] }; });
    const anchors = [];
    answer.forEach(b => {
      (b.text.match(/\d{1,2}:\d{2}|\d{3,4}-\d{7,8}|\d+(?:\.\d+)?\s*(?:单|名|人|天|小时|分钟|分|秒|点|层|元|米|号|台|个|张|次|行|楼|周|月|年|岁|间|倍|码|公里|处|盏|套|份|批|项|条|家|所|辆|平方米)/g) || []).forEach(v => {
        if (!anchors.some(a => a.v === v)) anchors.push({ v, ctx: b.text.slice(0, 40) });
      });
    });
    return {
      id: it.id, no: isNaN(no) ? idx + 1 : no, title: it.title, topic,
      question: it.question, phrasings: it.phrasings, keywords: it.keywords,
      answer, steps, special, related: it.related || [], links: it.links || [],
      anchors: anchors.slice(0, 8), labels: answer.map(a => a.label).filter(Boolean)
    };
  }).filter(it => it.answer.length || it.question);

  return {
    source: { file: fileName, code: 'IMPORTED', count: out.length },
    topics: topics.filter(t => out.some(i => i.topic === t.id)),
    items: out
  };
}

async function importText(raw, fileName) {
  let items;
  if (/^\s*[\{\[]/.test(raw.slice(0, 200))) {
    try {
      const j = JSON.parse(raw);
      if (j.items) return applyBank(j, fileName);
    } catch (e) { /* 当文本处理 */ }
  }
  items = parseHandbook(raw, fileName);
  if (!items.length) throw new Error('未识别出条目：请确认文件包含「## FAQ-001 标题」「## OPS-01 标题」或二级标题结构');
  return applyBank(normalizeImported(items, fileName), fileName);
}

function asArray(x) { return Array.isArray(x) ? x : []; }
function normBullet(b) {
  if (typeof b === 'string') return { text: b.slice(0, 4000), links: [], label: '', body: b.slice(0, 4000), keys: [] };
  if (!b || typeof b !== 'object') return null;
  const text = String(b.text || b.body || '').slice(0, 4000).trim();
  if (!text) return null;
  const parsed = splitLabel(text);
  const label = typeof b.label === 'string' && b.label ? b.label.slice(0, 24) : parsed.label;
  const body = typeof b.body === 'string' && b.body ? b.body : parsed.body;
  const displayed = label ? label + '：' + body : body;
  const comparable = value => value.replace(/：/gu, ':').replace(/\s/gu, '');
  // Formatted fields may come from an older copy of the paragraph.
  const presentation = b.text && comparable(displayed) !== comparable(text) ? parsed : {label, body};
  return {
    text,
    links: asArray(b.links).filter(x => x && typeof x.u === 'string' && /^https?:\/\//.test(x.u)).slice(0, 12).map(x => ({ t: String(x.t || '').slice(0, 120), u: x.u })),
    ...presentation,
    keys: []
  };
}
function validateBank(raw, fileName) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('题库格式不正确：根节点必须是对象');
  const items = asArray(raw.items);
  if (!items.length) throw new Error('题库中没有条目');
  if (items.length > 5000) throw new Error('条目过多（' + items.length + ' 条，上限 5000），请拆分后导入');

  let topics = asArray(raw.topics)
    .filter(t => t && validId(t.id) && typeof t.name === 'string' && t.name)
    .map(t => ({ id: t.id.slice(0, 32), name: t.name.slice(0, 40), desc: String(t.desc || '').slice(0, 80) }));
  if (!topics.length) topics = [{ id: 'general', name: '未分类', desc: '导入条目' }];
  const topicIds = new Set(topics.map(t => t.id));

  const seen = new Set();
  const out = [];
  let dropped = 0;
  items.forEach((r, idx) => {
    if (!r || typeof r !== 'object') { dropped++; return; }
    const answer = asArray(r.answer).map(normBullet).filter(Boolean);
    const question = String(r.question || '').slice(0, 4000).trim();
    if (!answer.length && !question) { dropped++; return; }
    let id = String(r.id || '').trim();
    if (!validId(id) || seen.has(id)) { let n=out.length+1; do { id='IMP-'+String(n++).padStart(3,'0'); } while(seen.has(id)); }
    seen.add(id);
    const topic = topicIds.has(r.topic) ? r.topic : topics[0].id;
    const steps = asArray(r.steps).map(normBullet).filter(Boolean);
    const special = asArray(r.special).map(normBullet).filter(Boolean);
    const keywords = asArray(r.keywords).map(k => String(k || '').trim()).filter(k => k && k.length <= 40).slice(0, 40);
    const anchors = asArray(r.anchors).filter(a => a && typeof a.v === 'string').slice(0, 12)
      .map(a => ({ v: a.v.slice(0, 20), ctx: String(a.ctx || '').slice(0, 60) }));
    const cleanItem={
      id, no: Number.isFinite(+r.no) ? +r.no : out.length + 1,
      title: String(r.title || '未命名条目').slice(0, 60),
      knowledge: Object.fromEntries(['conditions','rationale','authority','exceptions','sourceVersion','reviewedAt','contrast'].map(k=>[k, String((r.knowledge || {})[k] || '').slice(0,2000)])),
      topic, question, phrasings: asArray(r.phrasings).map(x => String(x || '').slice(0, 200)).filter(Boolean).slice(0, 20),
      keywords, answer, steps, special,
      related: asArray(r.related).map(x => String(x || '')).filter(x => /^[A-Za-z0-9_-]{1,32}$/.test(x)).slice(0, 12),
      links: asArray(r.links).filter(l => l && typeof l.u === 'string' && /^https?:\/\//.test(l.u)).slice(0, 12).map(l => ({ t: String(l.t || '').slice(0, 120), u: l.u })),
      anchors,
      labels: (typeof r.labels !== 'undefined' && asArray(r.labels).length) ? asArray(r.labels).map(x => String(x || '')).filter(Boolean) : answer.map(a => a.label).filter(Boolean),
      note: typeof r.note === 'string' ? r.note.slice(0, 300) : ''
    };
    cleanItem.plainGuide=validatePlainGuide(r.plainGuide,cleanItem);
    cleanItem.quickQuiz=validateItemQuick(r.quickQuiz,cleanItem);
    out.push(cleanItem);
  });
  if (!out.length) throw new Error('没有可用条目（字段缺失或被过滤），请检查内容格式');
  for (const item of out) item.related = item.related.filter(id => seen.has(id));

  const source = Object.fromEntries(['file','code','supplement','version','reviewedAt'].map(k=>[k,String((raw.source || {})[k] || (k==='file' ? fileName || '导入题库' : k==='code' ? 'IMPORTED' : '')).slice(0,200)]));
  source.count = out.length;
  if (dropped) source.dropped = dropped;
  return { source, topics: topics.filter(t => out.some(i => i.topic === t.id)), items: out };
}

function sanitizeProgress(raw) {
  if(raw && raw.v && ![1,2].includes(raw.v))throw new Error('此版本无法读取更新版本的进度，请先升级应用');
  const out = { v: 2, cards: {}, days: {}, total: { a: 0, c: 0 }, learning: sanitizeLearning(raw && raw.learning) };
  const cards = raw && typeof raw === 'object' ? raw.cards : null;
  if (cards && typeof cards === 'object' && !Array.isArray(cards)) {
    Object.keys(cards).slice(0, 5000).forEach(id => {
      if (!validId(id)) return;
      const c = cards[id];
      if (!c || typeof c !== 'object') return;
      const a = finiteCount(c.a);
      if (!a && !c.f && !c.flagAt) return;
      const cc = clamp(finiteCount(c.c), 0, a);
      out.cards[id] = {
        a, c: cc,
        g: [0, 1, 2].indexOf(c.g) >= 0 ? c.g : null,
        t: Math.max(0, +c.t || 0),
        f: !!c.f, flagAt: finiteCount(0) + (Number.isFinite(c.flagAt) ? c.flagAt : 0),
        best: clamp(Math.floor(+c.best || 0), 0, 100),
        title: typeof c.title === 'string' ? c.title.slice(0, 80) : ''
      };
      out.total.a += a; out.total.c += cc;
    });
  }
  const days = raw && typeof raw === 'object' ? raw.days : null;
  if (days && typeof days === 'object' && !Array.isArray(days)) {
    Object.keys(days).slice(0, 4000).forEach(k => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) return;
      const d = days[k];
      if (!d || typeof d !== 'object') return;
      const a = finiteCount(d.a);
      out.days[k] = { a, c: clamp(finiteCount(d.c), 0, a) };
    });
  }
  return out;
}

function bankStorageValue(bank, clean) {
  if (bank === DEFAULT_BANK) return null;
  if (bank.items?.length === DEFAULT_BANK?.items.length) {
    const bundled = validateBank(DEFAULT_BANK, '内置题库');
    if (JSON.stringify(clean) === JSON.stringify(bundled)) return null;
  }
  return clean;
}

function applyBank(bank, fileName) {
  const clean = validateBank(bank, fileName);

  // Stable IDs survive title/content revisions; removed records remain archived.
  commitStorage({[LS.bank]: bankStorageValue(bank, clean),[LS.session]:null}, '换题库');
  BANK = clean;
  Object.keys(TOPIC_MAP).forEach(k=>delete TOPIC_MAP[k]);
  BANK.topics.forEach(t=>{TOPIC_MAP[t.id]=t;});
  SES=null; SIDX = null;quickInvalidate();arenaInvalidate();qaReset();
  return clean.items.length;
}

/* ---------------- DOCX ---------------- */
const IMPORT_MAX_DECODED_BYTES = 64 * 1024 * 1024;
class ImportSizeError extends Error {
  constructor() { super('文档解压后的内容太大，请拆分后导入'); }
}

async function unzipEntries(buf) {
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的 ZIP/DOCX 文件');
  const count = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  const entries = Object.create(null);
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(off, true) !== 0x02014b50) break;
    const method = dv.getUint16(off + 10, true);
    const compSize = dv.getUint32(off + 20, true);
    const nameLen = dv.getUint16(off + 28, true);
    const extraLen = dv.getUint16(off + 30, true);
    const commentLen = dv.getUint16(off + 32, true);
    const localOff = dv.getUint32(off + 42, true);
    const name = new TextDecoder('utf-8').decode(new Uint8Array(buf, off + 46, nameLen));
    const lnameLen = dv.getUint16(localOff + 26, true);
    const lextraLen = dv.getUint16(localOff + 28, true);
    const dataStart = localOff + 30 + lnameLen + lextraLen;
    entries[name] = { method, data: new Uint8Array(buf, dataStart, compSize) };
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}
async function inflateImport(u8, format, maxBytes = IMPORT_MAX_DECODED_BYTES) {
  if (typeof DecompressionStream === 'undefined') throw new Error(typeof isIOS === 'function' && isIOS() ? 'iOS 16.4 以下不支持解压 Word/PDF，请改用 MD/TXT 导入或升级系统' : '当前浏览器不支持解压，请改用 Chrome / Edge');
  const reader = new Blob([u8]).stream().pipeThrough(new DecompressionStream(format)).getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ImportSizeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}
async function docxToText(buf) {
  const entries = await unzipEntries(buf);
  const doc = entries['word/document.xml'];
  if (!doc) throw new Error('DOCX 中缺少 document.xml');
  if (doc.method !== 0 && doc.method !== 8) throw new Error('此 Word 文件的压缩格式暂不支持');
  const bytes = doc.method === 0 ? doc.data : await inflateImport(doc.data, 'deflate-raw');
  const xml = new TextDecoder('utf-8').decode(bytes);
  const paras = xml.match(/<w:p\b[\s\S]*?<\/w:p>/g) || [];
  const lines = [];
  paras.forEach(p => {
    const style = (p.match(/<w:pStyle w:val="([^"]+)"/) || [])[1] || '';
    const texts = [];
    const re = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
    let m;
    while ((m = re.exec(p))) texts.push(decodeXml(m[1]));
    const t = texts.join('').trim();
    if (!t) { lines.push(''); return; }
    if (/Title/i.test(style)) lines.push('# ' + t);
    else {
      const h = /Heading\s*([1-6])/i.exec(style) || /标题\s*([1-6])/.exec(style);
      if (h) lines.push('#'.repeat(Math.min(+h[1], 6)) + ' ' + t);
      else lines.push(t);
    }
  });
  return lines.join('\n');
}

/* ---------------- PDF（文本层提取） ---------------- */
function latin1(bytes) {
  let out = '';
  const CH = 8192;
  for (let i = 0; i < bytes.length; i += CH) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  }
  return out;
}
function pdfDecodeLiteral(s) {
  const out = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== '\\') { out.push(c.charCodeAt(0) & 0xFF); continue; }
    const n = s[++i];
    if (n === undefined) break;
    if (n === 'n') out.push(10);
    else if (n === 'r') out.push(13);
    else if (n === 't') out.push(9);
    else if (n === 'b') out.push(8);
    else if (n === 'f') out.push(12);
    else if (n >= '0' && n <= '7') {
      let oct = n;
      for (let k = 0; k < 2 && s[i + 1] >= '0' && s[i + 1] <= '7'; k++) oct += s[++i];
      out.push(parseInt(oct, 8) & 0xFF);
    } else if (n === '\n') { /* line continuation */ }
    else out.push(n.charCodeAt(0) & 0xFF);
  }
  return out;
}
function parseToUnicode(str, map, budget = {left: 0x100000}) {
  const spend = count => {
    budget.left -= count;
    if (budget.left < 0) throw new Error('PDF 字符映射过多，请拆分文件或改用 Word / Markdown');
  };
  const chRe = /beginbfchar([\s\S]*?)endbfchar/g;
  let m;
  while ((m = chRe.exec(str))) {
    const re = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let p;
    while ((p = re.exec(m[1]))) {
      const code = parseInt(p[1], 16);
      const dst = p[2];
      if (code > 0xffff || dst.length > 1024) continue;
      spend(1);
      let s = '';
      for (let i = 0; i < dst.length; i += 4) s += String.fromCharCode(parseInt(dst.substr(i, 4), 16));
      if (!map.has(code)) map.set(code, s);
    }
  }
  const rangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = rangeRe.exec(str))) {
    const re = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([\s\S]*?)\])/g;
    let p;
    while ((p = re.exec(m[1]))) {
      const a = parseInt(p[1], 16), b = parseInt(p[2], 16);
      // The text decoder reads two-byte source codes only.
      if (a > b || a > 0xffff || b > 0xffff) continue;
      if (p[3]) {
        const base = parseInt(p[3], 16);
        spend(b-a+1);
        for (let c = a; c <= b; c++) {
          if (!map.has(c)) map.set(c, String.fromCharCode(base + (c - a)));
        }
      } else if (p[4]) {
        const hexes = (p[4].match(/<([0-9A-Fa-f]+)>/g) || []).slice(0,b-a+1);
        spend(hexes.length);
        hexes.forEach((hx, i) => {
          const code = parseInt(hx.slice(1, -1), 16);
          if (!map.has(a + i)) map.set(a + i, String.fromCharCode(code));
        });
      }
    }
  }
}
function isCJK(ch) { return /[\u3000-\u9fff\uff00-\uffef]/.test(ch); }
function extractGlyphs(content, cmap) {
  const out = [];
  const RE = /([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+Tm|([-\d.]+)\s+([-\d.]+)\s+(?:Td|TD)|(\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]+>)\s*(?:Tj|'|")|\[((?:\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]+>|[-\d.\s])*)\]\s*TJ|\/([A-Za-z0-9]+)\s+([\d.]+)\s+Tf/g;
  let m, bx = 0, by = 0, tx = 0, ty = 0, size = 12;

  const emit = (tok) => {
    let codes = [];
    if (tok[0] === '<') {
      const hex = tok.slice(1, -1).replace(/\s+/g, '');
      for (let i = 0; i + 1 < hex.length; i += 2) codes.push(parseInt(hex.substr(i, 2), 16));
    } else {
      codes = pdfDecodeLiteral(tok.slice(1, -1));
    }
    let chars = '';
    if (cmap.size) {
      for (let i = 0; i + 1 < codes.length; i += 2) {
        const code = (codes[i] << 8) | codes[i + 1];
        if (cmap.has(code)) chars += cmap.get(code);
      }
    } else {
      codes.forEach(c => { if (c >= 32) chars += String.fromCharCode(c); });
    }
    for (const ch of chars) {
      out.push({ ch, x: tx, y: ty, size });
      tx += isCJK(ch) ? size : size * 0.52;
    }
  };

  while ((m = RE.exec(content))) {
    if (m[1] !== undefined) {
      bx = parseFloat(m[5]); by = parseFloat(m[6]);
      tx = bx; ty = by;
    } else if (m[7] !== undefined) {
      tx = bx + parseFloat(m[7]); ty = by + parseFloat(m[8]);
    } else if (m[11] !== undefined) {
      size = parseFloat(m[12]) || size;
    } else if (m[9] !== undefined) {
      emit(m[9]);
    } else if (m[10] !== undefined) {
      // TJ 数组：字符串按字形推进，数字为千分之一字号的字距（正值左移）
      const parts = m[10].match(/\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]+>|-?[\d.]+/g) || [];
      parts.forEach(p => {
        if (/^-?[\d.]+$/.test(p.trim())) {
          const n = parseFloat(p);
          if (isFinite(n)) tx -= (n / 1000) * size;
          return;
        }
        emit(p);
      });
    }
  }
  return out;
}
function glyphsToText(glyphs) {
  let text = '', endX = null, prevX = null, size = 12;
  glyphs.forEach(g => {
    // 单列文档：x 回退到行首即视为换行（y 会因字体基线不同而抖动，不可靠）
    if (prevX !== null && g.x < prevX - Math.max(4, size * 2.2)) {
      text += '\n';
      endX = null;
    } else if (endX !== null) {
      const gap = g.x - endX;
      if (gap > Math.max(2.6, size * 0.42)) text += ' ';
    }
    if (g.ch !== ' ') text += g.ch;
    else if (!text.endsWith(' ')) text += ' ';
    prevX = g.x;
    endX = g.x + (isCJK(g.ch) ? g.size : g.size * 0.52);
    size = g.size;
  });
  return text;
}
async function pdfToText(buf) {
  const bytes = new Uint8Array(buf);
  const bin = latin1(bytes);
  const rawStreams = [];
  const re = /stream\r?\n/g;
  let m;
  while ((m = re.exec(bin))) {
    if (bin.slice(Math.max(0, m.index - 3), m.index) === 'end') { re.lastIndex = m.index + 7; continue; }
    const start = m.index + m[0].length;
    const end = bin.indexOf('endstream', start);
    if (end < 0) break;
    // 去掉 stream 末尾可能残留的换行/空白，否则严格解压器会报 junk
    rawStreams.push(bin.slice(start, end).replace(/[\r\n\s]+$/, ''));
    re.lastIndex = end + 9;
  }
  const decoded = [];
  let remainingBytes = IMPORT_MAX_DECODED_BYTES;
  for (const s of rawStreams) {
    let text = s;
    try {
      const u8 = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i) & 0xFF;
      let out;
      try { out = await inflateImport(u8, 'deflate', remainingBytes); }
      catch (e) {
        if (e instanceof ImportSizeError) throw e;
        out = await inflateImport(u8, 'deflate-raw', remainingBytes);
      }
      text = latin1(out);
    } catch (e) {
      if (e instanceof ImportSizeError) throw e;
    }
    remainingBytes -= text.length;
    if (remainingBytes < 0) throw new ImportSizeError();
    if (/beginbfchar|beginbfrange|Tj|TJ/.test(text)) decoded.push(text);
  }
  const cmap = new Map(), budget = {left: 0x100000};
  decoded.forEach(s => { if (s.indexOf('beginbfchar') >= 0 || s.indexOf('beginbfrange') >= 0) parseToUnicode(s, cmap, budget); });

  const pages = [];
  decoded.forEach(s => {
    if (!/Tj|TJ/.test(s)) return;
    const glyphs = extractGlyphs(s, cmap);
    if (glyphs.length) pages.push(glyphsToText(glyphs));
  });
  return pages.join('\n\n').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

/* ---------------- 图片资料（IndexedDB） ---------------- */
function idbOpen() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('e118img', 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('img')) r.result.createObjectStore('img', { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function imgPut(rec) {
  const db = await idbOpen();
  return new Promise((res, rej) => {
    const tx = db.transaction('img', 'readwrite');
    tx.objectStore('img').put(rec);
    tx.oncomplete = () => res(rec); tx.onerror = () => rej(tx.error);
  });
}
async function imgAll() {
  const db = await idbOpen();
  return new Promise((res, rej) => {
    const tx = db.transaction('img', 'readonly');
    const rq = tx.objectStore('img').getAll();
    rq.onsuccess = () => res(rq.result || []); rq.onerror = () => rej(rq.error);
  });
}
async function imgDel(id) {
  const db = await idbOpen();
  return new Promise((res, rej) => {
    const tx = db.transaction('img', 'readwrite');
    tx.objectStore('img').delete(id);
    tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
  });
}
async function renderImgList() {
  const host = $('#imgList');
  if (!host) return;
  try {
    const list = await imgAll();
    if (!list.length) { host.innerHTML = '<span class="muted small">还没有导入图片。把纸质手册、白板或截屏存成 PNG 后可在知识库内归档查看。</span>'; return; }
    host.innerHTML = list.map(r => `<button class="chip chip-btn" data-img="${r.id}">${esc(r.name)}</button>`).join('') +
      `<button class="chip chip-btn" data-act="clearImgs">清空图片</button>`;
  } catch (e) {
    host.innerHTML = '<span class="muted small">当前浏览器不支持本地图片存储（IndexedDB 不可用）。</span>';
  }
}


/* PDF 文本 → FAQ 结构（顺序定位章节标签，容错性优先） */
const PDF_LABELS = ['用户可能这样问', '标准答案', '操作步骤', '特殊情况', '关联FAQ', '相关链接', '关键词', '问题'];
function splitNumberedPDF(block) {
  const out = [];
  const re = /(?:^|\s)(\d{1,2})\.\s/g;
  const marks = [];
  let m;
  while ((m = re.exec(block))) marks.push({ at: m.index, start: m.index + m[0].length });
  if (!marks.length) {
    const t = block.trim();
    return t ? [{ text: t, links: [] }] : [];
  }
  marks.forEach((mk, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].at : block.length;
    const t = block.slice(mk.start, end).trim();
    if (t) out.push({ text: t, links: [] });
  });
  return out;
}
function splitDashPDF(block) {
  return block.split(/\s+-\s+|\s*-\s(?=[^\d])/).map(x => x.trim()).filter(x => x.length > 1)
    .map(t => ({ text: t.replace(/^-\s*/, ''), links: [] }));
}
function pdfToHandbook(text, fileName) {
  let flat = String(text).replace(/\s+/g, ' ');
  for (let k = 0; k < 3; k++) flat = flat.replace(/(\d)\s+(\d)/g, '$1$2');
  flat = flat.replace(/F\s*A\s*Q/gi, 'FAQ').replace(/O\s*P\s*S(?=\s*[-－])/gi, 'OPS')
    .replace(/\b(FAQ|OPS)\s*[-－]\s*/gi, (_, type) => type.toUpperCase() + '-');
  const headRe = /(FAQ[-－]?\s?\d{3}|OPS[-－]\s?\d{2,3}[a-z]?)\s+/gi;
  const heads = [];
  const used = new Set();
  let m;
  while ((m = headRe.exec(flat))) {
    const id = handbookId(m[1]);
    if (used.has(id)) continue;
    const after = flat.slice(m.index + m[0].length, m.index + m[0].length + 80);
    const before = flat.slice(Math.max(0, m.index - 8), m.index);
    const qi = after.indexOf('问题');
    // 真标题：ID 之后紧跟「标题 + 问题」；关联FAQ 里的引用会被排除
    if (qi < 2 || qi > 46) continue;
    const seg = after.slice(0, qi);
    if (/[、。，]/.test(seg)) continue;
    if (/[见联]/.test(before)) continue;
    used.add(id);
    heads.push({ id, at: m.index, end: m.index + m[0].length });
  }
  if (!heads.length) return null;

  // 补齐：部分条目的标题首次出现在别处的「关联FAQ」里，这里按「标题+问题」再捞一遍
  const maxNo = heads.reduce((mx, h) => h.id.startsWith('FAQ-') ? Math.max(mx, Number(h.id.slice(4))) : mx, 0);
  for (let n = 1; n <= Math.min(maxNo, 300); n++) {
    const no = String(n).padStart(3, '0');
    const id = 'FAQ-' + no;
    if (used.has(id)) continue;
    const re2 = new RegExp('FAQ-?' + no, 'g');
    let mm;
    while ((mm = re2.exec(flat))) {
      const rest = flat.slice(mm.index, mm.index + 72);
      const q = rest.indexOf('问题');
      if (q > 2 && q <= 46 && !/[、。]/.test(rest.slice(0, q))) {
        heads.push({ id, at: mm.index, end: mm.index + mm[0].length });
        break;
      }
    }
  }
  heads.sort((a, b) => a.at - b.at);
  const items = [];
  heads.forEach((h, i) => {
    const block = flat.slice(h.end, i + 1 < heads.length ? heads[i + 1].at : flat.length);
    // 标题：到第一个章节标签之前
    const firstLabelAt = Math.min(...PDF_LABELS.map(l => { const k = block.indexOf(l); return k < 0 ? 9999 : k; }));
    const title = block.slice(0, Math.min(firstLabelAt, 40)).trim().replace(/^[\s:：·-]+/, '');
    // 按文档实际顺序定位章节（反复取游标之后最早出现的标签）
    const pos = [];
    let cursor = 0;
    const taken = new Set();
    for (; ;) {
      let best = null;
      PDF_LABELS.forEach(lab => {
        if (taken.has(lab)) return;
        const k = block.indexOf(lab, cursor);
        if (k >= 0 && (!best || k < best.k)) best = { lab, k };
      });
      if (!best) break;
      taken.add(best.lab);
      pos.push(best);
      cursor = best.k + best.lab.length;
    }
    const sec = {};
    pos.forEach((p, idx) => {
      const end = idx + 1 < pos.length ? pos[idx + 1].k : block.length;
      sec[p.lab] = block.slice(p.k + p.lab.length, end).trim();
    });
    const answer = splitNumberedPDF(sec['标准答案'] || '');
    const steps = splitNumberedPDF(sec['操作步骤'] || '');
    const special = splitNumberedPDF(sec['特殊情况'] || '');
    const phrasings = sec['用户可能这样问'] ? splitDashPDF(sec['用户可能这样问']).map(x => x.text) : [];
    const keywords = (sec['关键词'] || '').split(/[、,，]/).map(x => x.trim()).filter(Boolean);
    const related = handbookRelated(sec['关联FAQ'] || '');
    const links = [];
    (sec['相关链接'] || '').replace(/https?:\/\/[^\s，、；]+/g, u => { links.push({ t: '', u }); return ''; });
    items.push({
      id: h.id, title: title || ('条目 ' + h.id),
      question: (sec['问题'] || '').replace(/\s+([？。，、；：！])/g, '$1').trim(),
      phrasings, keywords,
      answer: (answer.length ? answer : [{ text: sec['标准答案'] || '', links: [] }]).map(b => ({ text: b.text.replace(/\s+([？。，、；：！])/g, '$1'), links: b.links })),
      steps, special, related, links, _topic: ''
    });
  });
  return items;
}
