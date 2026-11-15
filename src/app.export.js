/* ============================================================
   导出层：Markdown / Word(docx) / PDF(打印) / PNG(画布)
   ============================================================ */

function fileStamp() {
  const d = new Date();
  return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes());
}
function pickItems(range) {
  if (range === 'wrong') {
    return BANK.items.filter(i => { const c = PH.cards[i.id]; return c && c.a > 0 && c.c / c.a < 0.7; });
  }
  return BANK.items.slice();
}
function exportMeta(range) {
  const items = pickItems(range);
  return {
    items,
    title: range === 'wrong' ? '指挥中心业务 · 错题与薄弱条目' : '指挥中心业务复习手册',
    subtitle: `${BANK.source.code || 'NYUSH-SAFETY-201'} · ${items.length} 条 · 导出于 ${new Date().toLocaleString('zh-CN')}`
  };
}

/* ---------------- Markdown ---------------- */
function itemToMD(it) {
  const L = [];
  L.push(`## ${it.id} ${it.title}`, `<!-- topic:${it.topic} -->`, '');
  L.push('### 问题', '', it.question, '');
  if (it.phrasings.length) { L.push('### 用户可能这样问', ''); it.phrasings.forEach(p => L.push('- ' + p)); L.push(''); }
  if (it.keywords.length) { L.push('### 关键词', '', it.keywords.join('、'), ''); }
  L.push('### 标准答案', '');
  it.answer.forEach((b, i) => L.push(`${i + 1}. ${b.text}`));
  L.push('');
  if (it.steps.length) { L.push('### 操作步骤', ''); it.steps.forEach((s, i) => L.push(`${i + 1}. ${s.text}`)); L.push(''); }
  if (it.special.length) { L.push('### 特殊情况', ''); it.special.forEach((s, i) => L.push(`${i + 1}. ${s.text}`)); L.push(''); }
  if (it.related.length) { L.push('### 关联FAQ', '', it.related.join('、'), ''); }
  if (it.links.length) {
    L.push('### 相关链接', '');
    it.links.forEach((l, i) => L.push(`${i + 1}. ${l.t ? `[${l.t}](${l.u})` : l.u}`));
    L.push('');
  }
  return L.join('\n');
}
function toMarkdown(range) {
  const m = exportMeta(range);
  const head = [`# ${m.title}`, '', `> ${m.subtitle}`, '', `> 主题：${BANK.topics.map(t => t.name).join(' / ')}`, ''];
  return head.join('\n') + '\n' + m.items.map(itemToMD).join('\n');
}
function exportMD(range) {
  const md = range === 'progress' ? progressMD() : toMarkdown(range);
  download(new Blob([md], { type: 'text/markdown;charset=utf-8' }), `E118知识库-${range}-${fileStamp()}.md`);
  toast('已导出 Markdown');
}

/* ---------------- 进度报告 ---------------- */
function progressReport() {
  const rows = BANK.topics.map(t => {
    const its = BANK.items.filter(i => i.topic === t.id);
    const done = its.filter(i => itemStatus(i.id) === 'ok').length;
    let a = 0, c = 0;
    its.forEach(i => { const x = PH.cards[i.id]; if (x) { a += x.a; c += x.c; } });
    return { name: t.name, n: its.length, done, a, c };
  });
  const weak = BANK.items.map(i => ({ i, c: PH.cards[i.id] }))
    .filter(x => x.c && x.c.a > 0 && x.c.c / x.c.a < 0.7)
    .sort((x, y) => x.c.c / x.c.a - y.c.c / y.c.a);
  return { rows, weak, acc: overallAcc() };
}
function progressMD() {
  const r = progressReport();
  const L = ['# E118 指挥中心业务 · 学习进度报告', '', `> 导出于 ${new Date().toLocaleString('zh-CN')} · 总正确率 ${r.acc === null ? '—' : r.acc + '%'}`, '',
    '| 主题 | 条目 | 已掌握 | 作答 | 正确率 |', '| --- | --- | --- | --- | --- |'];
  r.rows.forEach(x => L.push(`| ${x.name} | ${x.n} | ${x.done} | ${x.a} | ${x.a ? Math.round(x.c / x.a * 100) + '%' : '—'} |`));
  L.push('', '## 薄弱条目', '');
  if (!r.weak.length) L.push('暂无，继续保持。');
  r.weak.forEach(x => L.push(`- ${x.i.id} ${x.i.title} — 作答 ${x.c.a} 次，正确率 ${Math.round(x.c.c / x.c.a * 100)}%`));
  return L.join('\n');
}

/* ---------------- Word (.docx) ---------------- */
let CRC_TABLE = null;
function crc32(u8) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < u8.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ u8[i]) & 0xFF];
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function zipStore(files) {
  const enc = new TextEncoder();
  const now = new Date();
  const time = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
  const date = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
  const chunks = [], central = [];
  let offset = 0;
  files.forEach(f => {
    const name = enc.encode(f.name);
    const data = f.data instanceof Uint8Array ? f.data : enc.encode(String(f.data));
    const crc = crc32(data);
    const lh = new Uint8Array(30 + name.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true); lv.setUint16(10, time, true); lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true); lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true); lv.setUint16(28, 0, true);
    lh.set(name, 30);
    chunks.push(lh, data);

    const ch = new Uint8Array(46 + name.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true); cv.setUint16(12, time, true);
    cv.setUint16(14, date, true); cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true); cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    ch.set(name, 46);
    central.push(ch);
    offset += lh.length + data.length;
  });
  const cdStart = offset;
  let cdSize = 0;
  central.forEach(c => { cdSize += c.length; });
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdStart, true);
  return new Blob(chunks.concat(central, [eocd]), { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
function xmlEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]))
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}
function docxPara(text, style, opts) {
  opts = opts || {};
  const pPr = [];
  if (style) pPr.push(`<w:pStyle w:val="${style}"/>`);
  if (opts.indent) pPr.push('<w:ind w:left="360" w:hanging="180"/>');
  if (opts.spaceAfter != null) pPr.push(`<w:spacing w:after="${opts.spaceAfter}"/>`);
  const runs = [];
  const boldHead = opts.label ? `<w:r><w:rPr><w:b/><w:color w:val="57068C"/></w:rPr><w:t xml:space="preserve">${xmlEsc(opts.label)}</w:t></w:r>` : '';
  runs.push(boldHead);
  runs.push(`<w:r><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r>`);
  return `<w:p><w:pPr>${pPr.join('')}</w:pPr>${runs.join('')}</w:p>`;
}
function docxBody(range) {
  const m = exportMeta(range);
  const P = [];
  if (range === 'progress') {
    const r = progressReport();
    P.push(docxPara('E118 指挥中心业务 · 学习进度报告', 'Title'));
    P.push(docxPara(`导出于 ${new Date().toLocaleString('zh-CN')} · 总正确率 ${r.acc === null ? '—' : r.acc + '%'}`, null, { spaceAfter: 200 }));
    P.push(docxPara('主题进度', 'Heading2'));
    r.rows.forEach(x => P.push(docxPara(`${x.name}：已掌握 ${x.done}/${x.n}，作答 ${x.a} 次，正确率 ${x.a ? Math.round(x.c / x.a * 100) + '%' : '—'}`, null, { indent: true })));
    P.push(docxPara('薄弱条目', 'Heading2'));
    if (!r.weak.length) P.push(docxPara('暂无，继续保持。', null, { indent: true }));
    r.weak.forEach(x => P.push(docxPara(`${x.i.id} ${x.i.title} — 作答 ${x.c.a} 次，正确率 ${Math.round(x.c.c / x.c.a * 100)}%`, null, { indent: true })));
    return P.join('');
  }
  P.push(docxPara(m.title, 'Title'));
  P.push(docxPara(m.subtitle, null, { spaceAfter: 240 }));
  P.push(docxPara(`主题：${BANK.topics.map(t => t.name).join(' · ')}`, null, { spaceAfter: 240 }));
  m.items.forEach(it => {
    P.push(docxPara(`${it.id} ${it.title}`, 'Heading2'));
    P.push(docxPara('问题', 'Heading3'));
    P.push(docxPara(it.question));
    if (it.phrasings.length) {
      P.push(docxPara('用户可能这样问', 'Heading3'));
      it.phrasings.forEach(p => P.push(docxPara('• ' + p, null, { indent: true })));
    }
    if (it.keywords.length) {
      P.push(docxPara('关键词', 'Heading3'));
      P.push(docxPara(it.keywords.join('、')));
    }
    P.push(docxPara('标准答案', 'Heading3'));
    it.answer.forEach((b, i) => P.push(docxPara(b.text, null, { indent: true, label: `${i + 1}. ` })));
    if (it.steps.length) {
      P.push(docxPara('操作步骤', 'Heading3'));
      it.steps.forEach((s, i) => P.push(docxPara(s.text, null, { indent: true, label: `${i + 1}. ` })));
    }
    if (it.special.length) {
      P.push(docxPara('特殊情况', 'Heading3'));
      it.special.forEach((s, i) => P.push(docxPara(s.text, null, { indent: true, label: `${i + 1}. ` })));
    }
    if (it.related.length) {
      P.push(docxPara('关联FAQ', 'Heading3'));
      P.push(docxPara(it.related.join('、')));
    }
    if (it.links.length) {
      P.push(docxPara('相关链接', 'Heading3'));
      it.links.forEach((l, i) => P.push(docxPara(l.t ? `${l.t}：${l.u}` : l.u, null, { indent: true, label: `${i + 1}. ` })));
    }
  });
  return P.join('');
}
const DOCX_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft YaHei"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="44"/><w:color w:val="57068C"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/><w:color w:val="57068C"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="320" w:after="100"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/><w:color w:val="3F1263"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="60"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="23"/><w:color w:val="6D6784"/></w:rPr></w:style>
</w:styles>`;
function exportDOCX(range) {
  const body = docxBody(range);
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1247" w:right="1247" w:bottom="1247" w:left="1247" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const files = [
    {
      name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`
    },
    {
      name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`
    },
    {
      name: 'word/_rels/document.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`
    },
    { name: 'word/document.xml', data: doc },
    { name: 'word/styles.xml', data: DOCX_STYLES }
  ];
  download(zipStore(files), `E118知识库-${range}-${fileStamp()}.docx`);
  toast('已导出 Word');
}

/* ---------------- PDF（打印排版） ---------------- */
function printHTML(range) {
  const m = exportMeta(range);
  const isProgress = range === 'progress';
  const r = isProgress ? progressReport() : null;
  const body = isProgress
    ? `<h1>学习进度报告</h1><p class="sub">${m.subtitle}</p>
       <table><thead><tr><th>主题</th><th>条目</th><th>已掌握</th><th>作答</th><th>正确率</th></tr></thead><tbody>
       ${r.rows.map(x => `<tr><td>${esc(x.name)}</td><td>${x.n}</td><td>${x.done}</td><td>${x.a}</td><td>${x.a ? Math.round(x.c / x.a * 100) + '%' : '—'}</td></tr>`).join('')}
       </tbody></table>
       <h2>薄弱条目</h2><ul>${r.weak.map(x => `<li>${esc(x.i.id)} ${esc(x.i.title)} — 作答 ${x.c.a} 次，正确率 ${Math.round(x.c.c / x.c.a * 100)}%</li>`).join('') || '<li>暂无</li>'}</ul>`
    : m.items.map(it => `
      <section class="entry">
        <h2>${esc(it.id)} ${esc(it.title)}</h2>
        <h3>问题</h3><p>${esc(it.question)}</p>
        ${it.keywords.length ? `<p class="kw">关键词：${esc(it.keywords.join('、'))}</p>` : ''}
        <h3>标准答案</h3><ol>${it.answer.map(b => `<li>${b.label ? `<b>${esc(b.label)}</b>：` : ''}${esc(b.body || b.text)}</li>`).join('')}</ol>
        ${it.steps.length ? `<h3>操作步骤</h3><ol>${it.steps.map(s => `<li>${esc(s.text)}</li>`).join('')}</ol>` : ''}
        ${it.special.length ? `<h3>特殊情况</h3><ol>${it.special.map(s => `<li>${esc(s.text)}</li>`).join('')}</ol>` : ''}
        ${it.related.length ? `<p class="kw">关联：${esc(it.related.join('、'))}</p>` : ''}
        ${it.links.length ? `<h3>相关链接</h3><ul class="links">${it.links.map(l => `<li>${esc(l.t ? l.t + '：' : '')}<span class="url">${esc(l.u)}</span></li>`).join('')}</ul>` : ''}
      </section>`).join('');

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(m.title)}</title>
  <style>
    @page{size:A4;margin:16mm 14mm}
    body{font-family:"PingFang SC","Microsoft YaHei",sans-serif;color:#1b1826;line-height:1.75;font-size:10.5pt;margin:0}
    h1{font-size:20pt;color:#57068c;margin:0 0 4px;letter-spacing:-.02em}
    h2{font-size:13pt;color:#3f1263;margin:0 0 6px;padding-bottom:5px;border-bottom:1px solid #ddd6ea}
    h3{font-size:9.5pt;color:#57068c;margin:10px 0 4px;letter-spacing:.06em;font-weight:700}
    ul.links{margin:0;padding-left:16px;font-size:8.5pt;color:#4a4560;word-break:break-all}
    ul.links .url{color:#6d6784}
    .sub{color:#6d6784;font-size:9pt;margin:0 0 16px}
    .entry{page-break-inside:avoid;margin-bottom:18px;padding-bottom:6px}
    p{margin:0 0 6px}
    ol{margin:0 0 6px;padding-left:18px}
    li{margin:2px 0}
    b{color:#57068c}
    .kw{color:#6d6784;font-size:9pt}
    table{border-collapse:collapse;width:100%;margin:8px 0 16px}
    th,td{border:1px solid #ddd6ea;padding:6px 8px;font-size:9.5pt;text-align:left}
    th{background:#f4eafb;color:#3f1263}
    footer{margin-top:20px;color:#8b85a1;font-size:8pt;text-align:center}
  </style></head><body>
  <h1>${esc(m.title)}</h1><p class="sub">${esc(m.subtitle)}</p>
  ${body}
  <footer>数据来源：《指挥中心业务复习手册 V6》（NYUSH-SAFETY-201）· E118 指挥中心业务知识库</footer>
  </body></html>`;
}
function exportPDF(range) {
  const html = printHTML(range);
  if (typeof isIOS === 'function' && isIOS()) {
    const w = window.open('', '_blank');
    if (w) {
      w.document.open(); w.document.write(html); w.document.close();
      toast('已在新标签打开，点「分享 → 打印」即可存为 PDF', 5200);
      return;
    }
  }
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0';
  document.body.appendChild(iframe);
  iframe.onload = () => {
    try {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
      toast('已打开打印面板，选择「另存为 PDF」即可');
    } catch (e) { toast('打印面板打开失败，请用浏览器打印（Ctrl/⌘+P）'); }
    setTimeout(() => iframe.remove(), 60000);
  };
  iframe.srcdoc = html;
}

/* ---------------- PNG（画布绘制） ---------------- */
function pngName(prefix) { return `${prefix}-${fileStamp()}.png`; }
function wrapLines(ctx, text, maxWidth) {
  const lines = []; let cur = '';
  for (const ch of text) {
    if (ch === '\n') { lines.push(cur); cur = ''; continue; }
    const test = cur + ch;
    if (ctx.measureText(test).width > maxWidth && cur) { lines.push(cur); cur = ch; }
    else cur = test;
  }
  if (cur) lines.push(cur);
  return lines;
}
function styleMap(text, item) {
  const arr = new Array(text.length).fill(0);
  const re = hlRegex(item);
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(text))) {
    const s = m.index, e = s + m[0].length;
    const cls = m[1] ? 1 : m[2] ? 2 : m[3] ? 3 : 4;
    for (let i = s; i < e; i++) arr[i] = cls;
    if (m.index === re.lastIndex) re.lastIndex++;
  }
  return arr;
}
const PNG_STYLES = {
  0: { font: '400 21px "PingFang SC","Microsoft YaHei",sans-serif', color: '#2b2740' },
  1: { font: '700 21px "PingFang SC","Microsoft YaHei",sans-serif', color: '#57068C' },
  2: { font: '700 21px "PingFang SC","Microsoft YaHei",sans-serif', color: '#b45309' },
  3: { font: '700 21px "PingFang SC","Microsoft YaHei",sans-serif', color: '#0e7490' },
  4: { font: '700 21px "PingFang SC","Microsoft YaHei",sans-serif', color: '#b02a1f' }
};
function layoutRich(ctx, text, x, y, maxWidth, lineHeight, item, draw) {
  const styles = styleMap(text, item);
  let cx = x, cy = y, curFont = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\n') { cx = x; cy += lineHeight; continue; }
    const st = PNG_STYLES[styles[i]] || PNG_STYLES[0];
    if (st.font !== curFont) { ctx.font = st.font; curFont = st.font; }
    const w = ctx.measureText(ch).width;
    if (cx + w > x + maxWidth && cx > x) { cx = x; cy += lineHeight; }
    if (draw) { ctx.fillStyle = st.color; ctx.fillText(ch, cx, cy); }
    cx += w;
  }
  return cy + lineHeight;
}
function renderPNG(item) {
  const W = 1080, PAD = 68, M = W - PAD * 2;
  const probe = document.createElement('canvas').getContext('2d');

  // 测量
  let y = 78;
  y += 46;
  probe.font = '700 34px "PingFang SC","Microsoft YaHei",sans-serif';
  y += wrapLines(probe, item ? item.title : '题库概览', M).length * 46;
  y += 14 + 40;
  if (item) {
    y += 30;
    probe.font = '400 21px "PingFang SC","Microsoft YaHei",sans-serif';
    y += wrapLines(probe, item.question, M).length * 37;
    y += 30 + 32;
    item.answer.forEach((b, i) => {
      const text = (b.label ? b.label + '：' : '') + (b.body || b.text);
      y = layoutRich(probe, text, PAD + 34, y, M - 34, 35, item, false) + 14;
    });
  } else {
    y += 46 + BANK.topics.length * 34;
  }
  const H = Math.max(y + 150, 700);

  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, '#3d1263'); grad.addColorStop(.5, '#57068c'); grad.addColorStop(1, '#7b2fb0');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, 10);
  ctx.fillStyle = 'rgba(87,6,140,.05)';
  ctx.beginPath(); ctx.arc(W - 30, 30, 200, 0, Math.PI * 2); ctx.fill();

  let cy = 78;
  ctx.fillStyle = '#57068C'; ctx.font = '700 17px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.fillText('E118 · 指挥中心业务知识库', PAD, cy);
  const right = item ? item.id + ' · ' + topicName(item.topic) : (BANK.source.code || 'NYUSH-SAFETY-201');
  ctx.fillStyle = '#8b85a1'; ctx.font = '400 16px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.fillText(right, W - PAD - ctx.measureText(right).width, cy);

  cy += 46;
  ctx.fillStyle = '#191624'; ctx.font = '700 34px "PingFang SC","Microsoft YaHei",sans-serif';
  wrapLines(ctx, item ? item.title : '题库概览', M).forEach(l => { ctx.fillText(l, PAD, cy); cy += 46; });

  cy += 14;
  ctx.strokeStyle = '#e4e0ee'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(PAD, cy); ctx.lineTo(W - PAD, cy); ctx.stroke();
  cy += 40;

  if (item) {
    ctx.fillStyle = '#6d6784'; ctx.font = '700 15px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillText('问题', PAD, cy); cy += 30;
    ctx.font = '400 21px "PingFang SC","Microsoft YaHei",sans-serif'; ctx.fillStyle = '#2b2740';
    wrapLines(ctx, item.question, M).forEach(l => { ctx.fillText(l, PAD, cy); cy += 37; });
    cy += 30;
    ctx.fillStyle = '#6d6784'; ctx.font = '700 15px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillText('标准答案', PAD, cy); cy += 32;

    item.answer.forEach((b, i) => {
      const text = (b.label ? b.label + '：' : '') + (b.body || b.text);
      ctx.fillStyle = '#57068C'; ctx.font = '700 19px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(String(i + 1), PAD, cy);
      const end = layoutRich(ctx, text, PAD + 34, cy, M - 34, 35, item, true);
      cy = end + 14;
    });
  } else {
    const m = masteredCount(), acc = overallAcc();
    ctx.fillStyle = '#2b2740'; ctx.font = '400 21px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillText(`共 ${BANK.items.length} 条 · ${BANK.topics.length} 个主题 · 已掌握 ${m} 条 · 总正确率 ${acc === null ? '—' : acc + '%'}`, PAD, cy);
    cy += 46;
    BANK.topics.forEach(t => {
      const its = BANK.items.filter(i => i.topic === t.id);
      const done = its.filter(i => itemStatus(i.id) === 'ok').length;
      ctx.fillStyle = '#6d6784'; ctx.font = '400 19px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(t.name, PAD, cy);
      const label = `${done}/${its.length}`;
      ctx.fillStyle = '#57068C'; ctx.font = '700 19px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(label, W - PAD - ctx.measureText(label).width, cy);
      cy += 34;
    });
  }

  ctx.strokeStyle = '#e4e0ee'; ctx.beginPath(); ctx.moveTo(PAD, H - 74); ctx.lineTo(W - PAD, H - 74); ctx.stroke();
  ctx.fillStyle = '#8b85a1'; ctx.font = '400 15px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.fillText('来源：指挥中心业务复习手册 V6 · NYUSH-SAFETY-201', PAD, H - 40);
  const stamp = new Date().toLocaleDateString('zh-CN');
  ctx.fillText(stamp, W - PAD - ctx.measureText(stamp).width, H - 40);

  cv.toBlob(blob => {
    download(blob, pngName(item ? item.id : 'E118题库概览'));
    toast('已导出 PNG');
  }, 'image/png');
}
