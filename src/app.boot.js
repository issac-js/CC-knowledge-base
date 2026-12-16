/* ============================================================
   控制层：路由 / 事件 / 导入导出入口 / 初始化
   ============================================================ */

function applyTheme() {
  document.documentElement.setAttribute('data-theme', ST.theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', ST.theme === 'dark' ? '#12101a' : '#57068C');
}
function cycleTheme() {
  ST.theme = ST.theme === 'auto' ? 'light' : ST.theme === 'light' ? 'dark' : 'auto';
  saveSettings(); applyTheme();
  toast({ auto: '外观：跟随系统', light: '外观：浅色', dark: '外观：深色' }[ST.theme]);
}

let lastView = null;
function render() {
  const v = currentView();
  const focused = document.activeElement;
  const inputId = v === 'search' ? (QA.tab === 'qa' ? 'qaQ' : 'srQ') : v === 'library' ? 'libQ' : null;
  const selection = inputId && focused?.id === inputId
    ? [focused.selectionStart, focused.selectionEnd, focused.selectionDirection] : null;
  renderNav();
  const host = $('#view');
  let html = '';
  if (v === 'arena') html = viewArena();
  else if (v === 'scenario') html = viewScenario();
  else if (v === 'home') html = viewHome();
  else if (v === 'practice') html = viewPractice();
  else if (v === 'library') html = viewLibrary();
  else if (v === 'search') html = viewSearch();
  else html = viewData();

  host.innerHTML = html;
  if (selection) {
    const input = document.getElementById(inputId);
    input?.focus({ preventScroll: true });
    input?.setSelectionRange(...selection);
  }

  if (v === 'search') {
    const q = $('#srQ');
    if (q && !q.value) setTimeout(() => {
      if (q.isConnected && document.activeElement === document.body) q.focus({ preventScroll: true });
    }, 60);
  }
  if (v === 'data') { renderImgList(); if (typeof renderCloudBits === 'function') renderCloudBits(); }
  if (lastView !== v) window.scrollTo({ top: 0, behavior: 'auto' });
  lastView = v;
}

/* ---------------- 刷题动作 ---------------- */
function amendGrade(id, oldG, newG, dayKey) {
  if (oldG === newG) return;
  const c = PH.cards[id];
  if (!c) return;
  const delta = (newG === 2 ? 1 : 0) - (oldG === 2 ? 1 : 0);
  if(SES && c.t>=SES.startedAt)c.g=newG;
  c.c = clamp((c.c || 0) + delta, 0, c.a || 0);
  PH.total.c = Math.max(0, (PH.total.c || 0) + delta);
  const d = PH.days[dayKey || todayKey()];
  if (d) d.c = Math.max(0, Math.min(d.a || 0, (d.c || 0) + delta));
}
function setGrade(g) { progressAction(()=>setGradeInner(g)); }
function setGradeInner(g) {
  if (!SES || !itemById(SES.ids[SES.idx])) return;
  const id = SES.ids[SES.idx];
  const prev = SES.results[id];
  if (!prev && !(SES.revealed && SES.revealed[id])) return;
  const pct = g === 2 ? 100 : g === 1 ? 60 : 20;
  if (prev) {
    if (prev.enginePct == null && prev.auto !== false) prev.enginePct = prev.pct;
    amendGrade(id, prev.g, g, prev.day);
    prev.g = g; prev.auto = false; prev.pct = pct; prev.per = null;
    if (!prev.day) prev.day = todayKey();
    if (typeof cloudTouch === 'function') cloudTouch();
  } else {
    const attempt=addAttempt(id,'recall','',{g,pct},(!!(SES.assisted||{})[id]||ST.showHints));
    SES.results[id] = { g, pct, per: null, auto: false, day: todayKey(),attemptId:attempt.id };
    recordAnswer(id, g, pct);
  }
}
function submitAnswer() { progressAction(submitAnswerInner); }
function submitAnswerInner() {
  if (!SES) return;
  const id = SES.ids[SES.idx];
  const item = itemById(id);
  if (!item || SES.results[id]) return;
  const box = $('#answerBox');
  const txt = box ? box.value : '';
  if (!txt.trim()) { toast('先写下你的答案，或用「不会，直接看答案」'); if (box) box.focus(); return; }
  const r = scoreItem(item, txt);
  let attempt;
  try { attempt=addAttempt(id,'recall',txt,{g:r.grade,pct:r.pct,reviewRequired:r.reviewRequired},(!!(SES.assisted||{})[id]||ST.showHints)); } catch(e){toast(e.message);return;}
  SES.results[id] = { g: r.grade, pct: r.pct, per: r.per, auto: true, text: txt, day: todayKey(), attemptId:attempt.id, reviewRequired:r.reviewRequired };
  recordAnswer(id, r.grade, r.pct);
}
function revealAnswer() {
  if (!SES) return;
  SES.revealed = SES.revealed || {};
  SES.revealed[SES.ids[SES.idx]] = true;
  saveSession(); render();
}
function moveQ(delta) {
  if (!SES) return;
  const next = SES.idx + delta;
  if (next < 0) return;
  SES.idx = Math.min(next, SES.ids.length);
  saveSession(); render();
}
function startSession(idsOverride) {
  const ids = idsOverride || buildIds();
  if (!ids.length) { toast('该范围没有可练的题目，换个范围试试'); return; }
  SES = {
    ids, idx: 0, results: {}, drafts: {}, revealed: {}, startedAt: Date.now(), assisted:{}, correctionDrafts:{},
    mode: ST.mode, order: ST.order, range: ST.range, topic: ST.topic || ''
  };
  saveSession();
  go('#/practice');
}

/* ---------------- 文件处理 ---------------- */
let pendingPdfText = '';
function setImportStatus(html, kind) {
  const el = $('#importStatus');
  if (!el) return;
  el.innerHTML = html;
  el.style.color = kind === 'bad' ? 'var(--bad)' : kind === 'ok' ? 'var(--ok)' : '';
}
async function handleFile(file) {
  if (!file) return;
  const name = file.name || 'file';
  const ext = (name.split('.').pop() || '').toLowerCase();
  try {
    if (ext === 'json' && file.size > BACKUP_MAX_BYTES) throw new Error('JSON 文件超过 16 MB，已拒绝');
    if (ext !== 'json' && file.size > 8*1024*1024) throw new Error('文件超过 8 MB，请拆分后导入');
    if (ext === 'md' || ext === 'markdown' || ext === 'txt') {
      const raw = await file.text();
      setImportStatus('正在解析 ' + esc(name) + ' …');
      window.__lastParseFallback = false;
      const n = await importText(raw, name);
      setImportStatus(window.__lastParseFallback
        ? `未识别编号结构，已按标题切分为 ${n} 条（${esc(name)}）。可用标准格式的 Markdown 导入完整字段。`
        : `已导入 ${n} 条，来自 ${esc(name)}。`, 'ok');
      toast(`导入成功：${n} 条`);
      go('#/library'); render();
      return;
    }
    if (ext === 'json') {
      const j = JSON.parse(await file.text());
      if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('无法识别的 JSON 结构');
      if (j.bank && j.progress) {
        if (confirm('恢复这份完整备份？将先保存当前记录供回滚。')) applyBackupFromFile(j);
      } else if (j.items && j.topics) {
        const n = applyBank(j, name);
        setImportStatus(`已恢复题库 ${n} 条。`, 'ok');
        toast('题库已恢复');
        go('#/library'); render();
      } else if (j.cards) {
        const next = sanitizeProgress(j);
        const cnt = Object.keys(next.cards).length;
        if (!cnt) throw new Error('文件里没有有效的学习记录');
        commitStorage({[LS.progress]:next,[LS.session]:null,[LS.cloudOwner]:false},'导入进度');PH=next;SES=null;
        setImportStatus(`已恢复 ${cnt} 条学习记录。`, 'ok');
        toast('进度已恢复');
        render();
      } else {
        throw new Error('无法识别的 JSON 结构');
      }
      return;
    }
    if (ext === 'docx') {
      setImportStatus('正在读取 Word 文件…');
      const buf = await file.arrayBuffer();
      const text = await docxToText(buf);
      if (!text.trim()) throw new Error('Word 中没有可读文本');
      const n = await importText(text, name);
      setImportStatus(`已从 Word 导入 ${n} 条。`, 'ok');
      toast(`导入成功：${n} 条`);
      go('#/library'); render();
      return;
    }
    if (ext === 'pdf') {
      setImportStatus('正在提取 PDF 文本层…（扫描件无法识别）');
      const buf = await file.arrayBuffer();
      const text = await pdfToText(buf);
      const cjk = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
      if (cjk < 40) throw new Error('未提取到有效中文文本：该 PDF 可能是扫描件或使用了不支持的字体编码，请改用 MD / DOCX');
      pendingPdfText = text;
      const parsed = pdfToHandbook(text, name);
      if (!parsed || !parsed.length) throw new Error('提取到文本但未识别出 FAQ 结构，请改用 MD / DOCX');
      const n = applyBank(normalizeImported(parsed, name), name);
      setImportStatus(`已从 PDF 文本层提取 ${cjk} 个汉字，识别 ${n} 条${n < 75 ? '（有少量条目因字体编码缺失未识别）' : ''}。PDF 为版式重建，可能有个别字符偏差，关键条款请以 MD / DOCX 核对。`, 'ok');
      toast(`导入成功：${n} 条`);
      go('#/library'); render();
      return;
    }
    if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
      const id = 'img-' + Date.now();
      await imgPut({ id, name, blob: file, ts: Date.now() });
      setImportStatus(`已归档图片 ${esc(name)}（不参与题目解析）。`, 'ok');
      toast('图片已归档');
      render();
      return;
    }
    throw new Error('不支持的文件类型：.' + ext);
  } catch (e) {
    setImportStatus('导入失败：' + esc(e.message || String(e)), 'bad');
    toast('导入失败：' + (e.message || e).toString().slice(0, 60), 3200);
  }
}

/* ---------------- 全局事件 ---------------- */
function bindGlobal() {
  document.addEventListener('click', async (e) => {
    if (e.target.closest('.skip')) {
      e.preventDefault();
      $('#main').focus();
      return;
    }
    const segBtn = e.target.closest('[data-seg] button');
    if (segBtn) {
      const seg = segBtn.closest('[data-seg]').dataset.seg;
      const val = segBtn.dataset.v;
      if (seg === 'range') ST.range = val;
      if (seg === 'order') ST.order = val;
      if (seg === 'size') ST.size = val === 'all' ? 'all' : parseInt(val, 10);
      if (seg === 'mode') ST.mode = val;
      saveSettings(); render(); return;
    }

    const nav = e.target.closest('[data-nav]');
    if (nav) { go('#/' + nav.dataset.nav); return; }

    const grade = e.target.closest('[data-grade]');
    if (grade) { setGrade(parseInt(grade.dataset.grade, 10)); return; }

    const open = e.target.closest('[data-open]');
    if (open) { openSheet(open.dataset.open, open); return; }
    if (e.target.closest('#sheetClose') || e.target.id === 'scrim') { closeSheet(); return; }

    const topicRow = e.target.closest('[data-topic]');
    if (topicRow) { LIB.topic = topicRow.dataset.topic; LIB.q = ''; go('#/library'); return; }

    const libTopic = e.target.closest('[data-libtopic]');
    if (libTopic) { LIB.topic = libTopic.dataset.libtopic; render(); return; }

    const qatab = e.target.closest('[data-qatab]');
    if (qatab) { QA.tab = qatab.dataset.qatab === 'qa' ? 'qa' : 'search'; render(); return; }

    const srmode = e.target.closest('[data-srmode]');
    if (srmode) { SRCH.mode = srmode.dataset.srmode; SRCH.ran = !!SRCH.q; render(); return; }

    const hot = e.target.closest('[data-hot]');
    if (hot) { SRCH.q = hot.dataset.hot; SRCH.draft = null; SRCH.ran = true; render(); return; }

    const exp = e.target.closest('[data-exp]');
    if (exp) {
      const range = ($('#expRange') || {}).value || 'all';
      const fmt = exp.dataset.exp;
      if (fmt === 'md') exportMD(range);
      if (fmt === 'docx') exportDOCX(range);
      if (fmt === 'pdf') exportPDF(range);
      if (fmt === 'png') renderPNG(sheetState.id ? itemById(sheetState.id) : null);
      return;
    }

    const img = e.target.closest('[data-img]');
    if (img) {
      const list = await imgAll();
      const rec = list.find(r => r.id === img.dataset.img);
      if (rec) {
        const url = URL.createObjectURL(rec.blob);
        $('#sheetTitle').textContent = rec.name;
        $('#sheetBody').innerHTML = `<img src="${url}" alt="${esc(rec.name)}" style="width:100%;border-radius:12px;border:1px solid var(--line)">
          <div class="row wrap" style="margin-top:14px">
            <a class="btn btn-soft btn-sm" href="${url}" download="${esc(rec.name)}">下载原图</a>
            <button class="btn btn-danger btn-sm" data-act="delImg" data-id="${rec.id}">删除</button>
          </div>`;
        sheetState.id = null;
        $('#sheetFoot').hidden = true;
        showSheet(img);
      }
      return;
    }

    const act = e.target.closest('[data-act]');
    if (!act) {
      const drop = e.target.closest('#drop');
      if (drop) $('#fileInput').click();
      return;
    }
    const a = act.dataset.act;
    if (updateDraftAction(act)) return;
    if (arenaAction(act)) return;
    if (quickAction(act)) return;
    if (learningAction(act)) return;
    switch (a) {
      case 'gotoPractice': go('#/practice'); break;
      case 'gotoLibrary': go('#/library'); break;
      case 'gotoHome': go('#/home'); break;
      case 'resume': go('#/practice'); break;
      case 'newSession': SES = null; saveSession(); go('#/practice'); render(); break;
      case 'start': startSession(); break;
      case 'quick': {
        ST.range = act.dataset.range; ST.order = act.dataset.range === 'all' ? 'rand' : 'seq';
        ST.size = act.dataset.range === 'all' ? 20 : 'all';
        saveSettings();
        const ids = buildIds();
        if (!ids.length) { toast('这个范围暂时没有题目'); break; }
        startSession(ids);
        break;
      }
      case 'submit': submitAnswer(); break;
      case 'practiceOne': {
        const id = act.dataset.id;
        closeSheet();
        startSession([id]);
        break;
      }
      case 'flagItem': {
        const id = act.dataset.id;
        const f = toggleFlag(id);
        toast(f ? '已加入待复习' : '已取消标记');
        openSheet(id);
        break;
      }
      case 'pngItem': {
        const it = itemById(act.dataset.id);
        if (it) renderPNG(it);
        break;
      }
      case 'giveup': giveUpAnswer(); break;
      case 'reveal': revealAnswer(); break;
      case 'flag': {
        if (!SES) break;
        const id = SES.ids[SES.idx];
        const f = toggleFlag(id);
        toast(f ? '已加入待复习' : '已取消标记');
        render(); break;
      }
      case 'next': moveQ(1); break;
      case 'prev': moveQ(-1); break;
      case 'end': if (SES) { SES.idx = SES.ids.length; saveSession(); render(); } break;
      case 'exitSession': go('#/home'); render(); toast('已保存本轮进度'); break;
      case 'retryWrong': {
        const wrong = SES.ids.filter(id => SES.results[id] && SES.results[id].g !== 2);
        if (!wrong.length) { toast('本轮没有错题'); break; }
        startSession(wrong);
        break;
      }
      case 'qaSaveApi': {
        const base = (document.getElementById('qaApiBase') || {}).value || '';
        const model = (document.getElementById('qaApiModel') || {}).value || '';
        const key = (document.getElementById('qaApiKey') || {}).value || '';
        if (!qaSaveApiConfig({ mode: key.trim() ? 'custom' : 'platform', base: base.trim(), model: model.trim(), key: key.trim() })) break;
        toast(key.trim() ? '接口已保存（仅本机）' : '已保存，未填写 Key');
        render();
        break;
      }
      case 'qaTestApi': {
        const base = (document.getElementById('qaApiBase') || {}).value || '';
        const model = (document.getElementById('qaApiModel') || {}).value || '';
        const key = (document.getElementById('qaApiKey') || {}).value || '';
        if (!qaSaveApiConfig({ mode: key.trim() ? 'custom' : 'platform', base: base.trim(), model: model.trim(), key: key.trim() })) break;
        toast('正在测试…');
        qaPingApi().then(msg => toast(msg)).catch(e => toast('测试失败：' + String(e && e.message || e).slice(0, 60)));
        break;
      }
      case 'qaClearApi': {
        if (!qaClearApiKey()) break;
        toast('已清除本机 API Key');
        render();
        break;
      }
      case 'qaAsk': {
        const box = document.getElementById('qaQ');
        void qaAsk(box ? box.value : '');
        break;
      }
      case 'qaFillFollowup': { qaFillFollowup(act.dataset.question); break; }
      case 'qaCancel': { qaCancel(); break; }
      case 'qaToSearch': {
        const box2 = document.getElementById('qaQ');
        SRCH.q = (box2 ? box2.value : QA.q) || QA.q;
        SRCH.draft = null;
        SRCH.mode = 'fwd'; SRCH.ran = !!SRCH.q; QA.tab = 'search'; render();
        break;
      }
      case 'qaOpenRef': {
        qaOpenRef(act.dataset.id, act.dataset.pt, act);
        break;
      }
      case 'doSearch': {
        const el = $('#srQ');
        SRCH.q = el ? el.value.trim() : '';
        SRCH.draft = null;
        SRCH.ran = !!SRCH.q;
        render();
        if (SRCH.q && !searchRun(SRCH.q, SRCH.mode).length) toast('没有命中，试试更短的关键词');
        break;
      }
      case 'clearSearch': SRCH.q = ''; SRCH.draft = null; SRCH.ran = false; render(); break;
      case 'backup': {
        const data = storageBlocked ? {repairSnapshot:storageSnapshot(),exportedAt:new Date().toISOString()} : fullBackup();
        download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `E118备份-${fileStamp()}.json`);
        toast('备份已导出');
        break;
      }
      case 'restore': {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = '.json';
        inp.onchange = () => { if (inp.files[0]) handleRestore(inp.files[0]); };
        inp.click();
        break;
      }
      case 'resetBank': {
        if (!confirm('恢复内置题库？导入的题库会被移除，学习进度按编号保留。')) break;
        try {applyBank(DEFAULT_BANK,'恢复内置题库');}catch(e){toast(e.message);break;}
        go('#/library'); render();
        toast('已恢复内置题库');
        break;
      }
      case 'resetProgress': {
        if (!confirm('清空全部学习进度？此操作不可撤销，建议先导出备份。')) break;
        const prevPH = PH;
        PH = { v: 1, cards: {}, days: {}, total: { a: 0, c: 0 } };
        PH.learning=emptyLearning();
        try {commitStorage({[LS.progress]:PH,[LS.session]:null,[LS.arena]:emptyArena(),[LS.quickHistory]:null},'清空进度');} catch(e){PH=prevPH;toast('清空失败，原记录保留');break;}
        SES = null; saveSession(); render();
        quickInvalidate();quickHistoryCache=null;quickRotationNotice='';arenaInvalidate();const draftCleared=clearUpdateDraftCopy();render();toast(draftCleared?'进度已清空':'进度已清空，但草稿副本未能清除，请在数据页重试');
        break;
      }
      case 'openAccount': openCloudSheet(act); break;
      case 'cloudLoginWechat': {
        const r = await cloudLogin('wechat');
        if (r.error) toast('登录失败：' + r.error.message, 3400);
        break;
      }
      case 'cloudOpenLogin': openCloudSheet(act); break;
      case 'cloudSendCode': {
        const phone = (($('#cloudPhone') || {}).value || '').trim();
        const r = await cloudSendCode(phone);
        const msg = $('#cloudMsg');
        if (r.error) { if (msg) msg.textContent = r.error.message; else toast(r.error.message, 3000); }
        else { if (msg) msg.textContent = '验证码已发送，请查看短信'; const c = $('#cloudCode'); if (c) c.focus(); }
        break;
      }
      case 'cloudVerifyCode': {
        const phone = (($('#cloudPhone') || {}).value || '').trim();
        const code = (($('#cloudCode') || {}).value || '').trim();
        const r = await cloudVerifyCode(phone, code);
        if (r.error) { const msg = $('#cloudMsg'); if (msg) msg.textContent = r.error.message; else toast(r.error.message, 3000); }
        else { closeSheet(); toast('已登录，请查看同步状态'); render(); }
        break;
      }
      case 'cloudLearning': {
        if(!CLOUD.user)break;
        const meta=cloudMeta(),enable=!meta.includeLearning;
        if(enable&&!confirm('开启后，首次答案、订正与复习排程会上传到此账号的云端。请只同步脱敏学习内容。继续？'))break;
        if(saveJSON(cloudMetaKey(),{includeLearning:enable})){toast(enable?'已开启，请手动同步核对两份记录':'已关闭；云端已有内容不会自动删除');render();}
        break;
      }
      case 'cloudUseLocal': case 'cloudUseRemote': {
        const useLocal = a === 'cloudUseLocal';
        if (!confirm(useLocal
          ? '把本机学习记录发送到当前账号，并替换该账号的云端记录？请先导出完整备份。'
          : '采用当前账号的云端记录？此账号没有云端记录时，将从空白进度开始。会先保存本机回滚副本。')) break;
        await cloudSync(useLocal ? 'local' : 'remote');
        if (!$('#sheet').hidden && $('#sheet').contains(act)) openCloudSheet();
        render();break;
      }
      case 'cloudSyncNow': {
        toast('正在同步…', 1200);
        const ok = await cloudSync();
        toast(ok ? '同步完成' : ('同步失败：' + (CLOUD.error || '网络异常')), 3000);
        if (!$('#sheet').hidden && $('#sheet').contains(act)) {
          if (CLOUD.user) openCloudSheet();
          else closeSheet();
        }
        break;
      }
      case 'cloudLogout': {
        if (!confirm('退出登录？本机进度会保留，只是不再与云端合并。')) break;
        await cloudLogout();
        closeSheet(); toast('已退出登录'); render();
        break;
      }
      case 'delImg': {
        await imgDel(act.dataset.id);
        closeSheet(); render();
        toast('已删除图片');
        break;
      }
      case 'clearImgs': {
        if (!confirm('清空全部图片资料？')) break;
        const list = await imgAll();
        for (const r of list) await imgDel(r.id);
        render(); toast('图片已清空');
        break;
      }
      default: break;
    }
  });

  document.addEventListener('input', (e) => {
    if(arenaInput(e))return;
    if(e.target.id==='qaQ')QA.draft=e.target.value;
    if(e.target.id==='srQ')SRCH.draft=e.target.value;
    if (e.target.id === 'libQ') {
      LIB.q = e.target.value;
      clearTimeout(window.__libT);
      window.__libT = setTimeout(() => {
        if (currentView() === 'library') render();
      }, 220);
    }
    if (e.target.id === 'scenarioAnswer' && scenarioState) {scenarioState.draft=e.target.value;saveScenario();}
    if (e.target.id === 'scenarioRetryBox' && scenarioState) {scenarioState.retry=e.target.value;saveScenario();}
    if (e.target.id === 'correctionBox' && SES) { SES.correctionDrafts||={};const r=SES.results[SES.ids[SES.idx]];if(r)SES.correctionDrafts[r.attemptId]=e.target.value;saveSession(); }
    if (e.target.id === 'answerBox' && SES) {
      SES.drafts[SES.ids[SES.idx]] = e.target.value;
      clearTimeout(window.__draftT);
      window.__draftT = setTimeout(saveSession, 500);
    }
  });

  document.addEventListener('change', (e) => {
    if(arenaChange(e))return;
    if(quickChange(e))return;
    if (e.target.id === 'libSort') { LIB.sort = e.target.value; render(); }
    if (e.target.id === 'setupTopic') { ST.topic = e.target.value; saveSettings(); render(); }
  });

  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
    if(document.getElementById('quickDialog').open){if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();quickAction({dataset:{act:'quizSubmit'}});}return;}
    if (sheetKeydown(e)) return;
    const tag = (e.target.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
    if (e.key === 'Escape') {
      if (typing) e.target.blur();
      return;
    }
    if (e.key === '/' && !typing) { e.preventDefault(); go('#/search'); setTimeout(() => { const q = $('#srQ'); if (q) q.focus(); }, 80); return; }
    if (e.key === 'Enter' && e.target.id === 'srQ') {
      e.preventDefault();
      const btn = document.querySelector('[data-act="doSearch"]');
      if (btn) btn.click();
      return;
    }
    if (currentView()==='arena'&&(e.ctrlKey||e.metaKey)&&e.key==='Enter'&&e.target.id==='arenaAnswer'){e.preventDefault();arenaAction({dataset:{act:'arenaSubmit'}});return;}
    if (typing) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && e.target.id === 'answerBox') { e.preventDefault(); submitAnswer(); }
      return;
    }
    if (currentView() !== 'practice' || !SES || e.target.closest('button, a, summary, [contenteditable]')) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); moveQ(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); moveQ(-1); }
    if (e.key === ' ' && (SES.mode||ST.mode) === 'recall') { e.preventDefault(); revealAnswer(); }
    if (['1', '2', '3'].includes(e.key)) {
      const g = { 1: 0, 2: 1, 3: 2 }[e.key];
      setGrade(g);
    }
  });

  $('#btnTheme').addEventListener('click', cycleTheme);
  $('#btnAccount').addEventListener('click', e => openCloudSheet(e.currentTarget));
  $('#btnSearchJump').addEventListener('click', () => go('#/search'));
  $('#fileInput').addEventListener('change', (e) => {
    if (e.target.files[0]) handleFile(e.target.files[0]);
    e.target.value = '';
  });
  document.addEventListener('dragover', (e) => {
    const dz = e.target.closest('#drop');
    if (dz) { e.preventDefault(); dz.classList.add('over'); }
  });
  document.addEventListener('dragleave', (e) => {
    const dz = e.target.closest('#drop');
    if (dz) dz.classList.remove('over');
  });
  document.addEventListener('drop', (e) => {
    const dz = e.target.closest('#drop');
    if (!dz) return;
    e.preventDefault(); dz.classList.remove('over');
    if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
  });

  document.addEventListener('toggle',e=>{if(e.target.isConnected && e.target.matches('.hint-zone') && e.target.open && SES){SES.assisted||={};SES.assisted[SES.ids[SES.idx]]=true;saveSession();}},true);
  window.addEventListener('pagehide',()=>{if(SES)saveSession();});
  window.addEventListener('hashchange', render);
}

function sanitizeSettings(raw) {
  const s = (raw && typeof raw === 'object') ? raw : {};
  return {
    theme: ['auto', 'light', 'dark'].indexOf(s.theme) >= 0 ? s.theme : 'auto',
    mode: ['write', 'recall'].indexOf(s.mode) >= 0 ? s.mode : 'write',
    order: ['seq', 'rand'].indexOf(s.order) >= 0 ? s.order : 'seq',
    size: s.size === 'all' ? 'all' : ([10, 20, 50].indexOf(+s.size) >= 0 ? +s.size : 20),
    range: ['all', 'unmastered', 'wrong', 'flagged','due','retest'].indexOf(s.range) >= 0 ? s.range : 'all',
    topic: typeof s.topic === 'string' && s.topic.length < 40 ? s.topic : '',
    showHints: !!s.showHints
  };
}

async function handleRestore(file) {
  try {
    if (file.size > BACKUP_MAX_BYTES) throw new Error('备份文件超过 16 MB，已拒绝');
    const txt = await file.text();
    const j = JSON.parse(txt);
    applyBackupFromFile(j);
  } catch (e) {
    toast('恢复失败：' + ((e && e.message) || '文件格式不正确'), 3600);
  }
}

function applyBackupFromFile(backup) {
  restoreBackup(backup);
  applyTheme();
  toast('备份已恢复，上次记录可在数据页回滚');
  render();
}

/* ---------------- 启动 ---------------- */
(async function boot() {
  try {
    await initBank();
  } catch (e) {
    const v = document.getElementById('view');
    if (v) v.innerHTML = `<section class="card"><h2>题库加载失败</h2><p class="small">${esc((e && e.message) || '未知错误')}</p><p class="tiny muted">本机学习记录仍保存在浏览器中；请升级浏览器后重试，或联系维护者获取兼容构建。</p></section>`;
    return;
  }
  try { recoverTransaction(); BANK=loadJSON(LS.bank,null)||DEFAULT_BANK;BANK=validateBank(BANK,'本机题库');PH=sanitizeProgress(loadJSON(LS.progress,null)||{});ST=Object.assign(ST,sanitizeSettings(loadJSON(LS.settings,{})));SES=loadJSON(LS.session,null);if(SES&&(!Array.isArray(SES.ids)||!SES.results))SES=null;Object.keys(TOPIC_MAP).forEach(k=>delete TOPIC_MAP[k]);BANK.topics.forEach(t=>{TOPIC_MAP[t.id]=t;}); } catch(e){storageBlocked=true;BANK=DEFAULT_BANK;PH={v:2,cards:{},days:{},total:{a:0,c:0},learning:emptyLearning()};SES=null;toast('本机记录需要修复，已暂停写入；请先导出原始备份：'+e.message,6000);}
  scenarioState=loadScenario();quickState=quickRestore();
  applyTheme();
  bindGlobal();bindQuickDialog();
  render();
  if (!location.hash) location.replace('#/home');
  if (typeof cloudBoot === 'function') cloudBoot();
})();
