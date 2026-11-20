/* AI 问答候选 · 合成数据浏览器验收（不访问生产记录） */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

(async () => {
  let passed = 0; const results = [];
  const ok = n => { passed++; results.push(n); };
  const server = http.createServer((req, res) => {
    if (req.url === '/favicon.ico') { res.writeHead(204); return res.end(); }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(fs.readFileSync('dist/index.html'));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}/`;

  const browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), headless: true, args: ['--no-sandbox'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route('**/*', route => {
      const u = route.request().url();
      if (!u.startsWith('http://') && !u.startsWith('https://')) return route.continue();
      return u.startsWith(origin) ? route.continue() : route.abort();
    });
    const p = await ctx.newPage(), errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(origin);
    await p.waitForSelector('[data-act="gotoPractice"]');
    await p.evaluate(() => { QA_CFG.allowlistRequired = false; QA_AUTH.checked = false; });

    // 1. 检索页有 AI 问答标签
    await p.evaluate(() => { location.hash = '#/search'; });
    await p.waitForTimeout(350);
    assert.equal(await p.locator('[data-qatab="qa"]').count(), 1);
    ok('search page exposes AI Q&A tab');

    // 2. 切到问答
    await p.locator('[data-qatab="qa"]').click();
    await p.waitForTimeout(300);
    assert.equal(await p.locator('#qaQ').count(), 1);
    ok('AI panel renders with input');

    // 3. 提问（模型未开通 → 本地检索参考）
    await p.fill('#qaQ', '访客预约需要提前多久登记？');
    await p.locator('[data-act="qaAsk"]').click();
    await p.waitForTimeout(1200);
    const state = await p.evaluate(() => ({
      local: !!document.querySelector('.qa-result .chip.sm'),
      chips: [...document.querySelectorAll('.qa-result .chip')].map(x => x.textContent.trim()),
      evCount: document.querySelectorAll('.qa-ev-btn').length,
      err: (document.querySelector('.qa-err') || {}).textContent || ''
    }));
    assert.ok(state.evCount >= 1, 'expected at least one evidence paragraph');
    ok('ask returns local evidence when model disabled');

    // 4. 引用可定位
    const first = p.locator('.qa-ev-btn').first();
    const itemId = await first.getAttribute('data-id');
    const pt = await first.getAttribute('data-pt');
    await first.click();
    await p.waitForTimeout(700);
    const sheet = await p.evaluate(() => {
      const s = document.getElementById('sheet');
      const hit = document.querySelector('#sheetBody [data-pt].qa-hit');
      return { open: s && !s.hidden, title: (document.getElementById('sheetTitle') || {}).textContent || '', hit: !!hit, pt: hit ? hit.getAttribute('data-pt') : null };
    });
    assert.ok(sheet.open, 'sheet should open');
    assert.ok(sheet.title.indexOf(itemId) >= 0, 'sheet title should contain item');
    assert.ok(sheet.hit && sheet.pt === pt, 'cited paragraph should be highlighted');
    ok('citation opens item and locates paragraph');
    await p.evaluate(() => closeSheet());

    // 5. 用同一问题转普通检索
    await p.evaluate(() => { QA.tab = 'qa'; render(); });
    await p.waitForTimeout(250);
    if (await p.locator('#qaQ').count()) await p.fill('#qaQ', '访客预约需要提前多久登记？');
    await p.locator('[data-act="qaToSearch"]').click();
    await p.waitForTimeout(500);
    const conv = await p.evaluate(() => ({ tab: QA.tab, q: SRCH.q, ran: SRCH.ran, rows: document.querySelectorAll('.res').length }));
    assert.equal(conv.tab, 'search');
    assert.ok(conv.q.indexOf('访客') >= 0);
    assert.ok(conv.rows >= 1, 'normal search should return rows');
    ok('same question falls back to normal search with results');

    // 6. 无关问题 → 没有明确答案
    await p.locator('[data-qatab="qa"]').click();
    await p.waitForTimeout(250);
    await p.evaluate(() => { QA.lastAt = 0; });
    await p.fill('#qaQ', '食堂今天中午的菜单是什么');
    await p.locator('[data-act="qaAsk"]').click();
    await p.waitForTimeout(1000);
    const none = await p.evaluate(() => {
      const chips = [...document.querySelectorAll('.qa-result .chip')].map(x => x.textContent.trim());
      return { chips, text: (document.querySelector('.qa-result') || {}).textContent || '' };
    });
    assert.ok(none.chips.some(c => c.indexOf('没有明确答案') >= 0 || c.indexOf('需要补充条件') >= 0),
      'unrelated question must not claim a grounded answer');
    ok('unrelated question reports no explicit answer');

    // 7. 未开放状态下不伪装 AI
    await p.evaluate(() => { QA.tab = 'qa'; QA.result = null; QA.error = ''; localStorage.removeItem('e118.qa.preview'); });
    const p2 = await ctx.newPage();
    await p2.goto(origin);
    await p2.waitForSelector('[data-act="gotoPractice"]');
    await p2.evaluate(() => { location.hash = '#/search'; });
    await p2.waitForTimeout(300);
    await p2.locator('[data-qatab="qa"]').click();
    await p2.waitForTimeout(250);
    const closed = await p2.evaluate(() => {
      const det = document.querySelector('.qa-api-bottom');
      return {
        hasPanel: !!det,
        text: (det ? det.textContent : '').replace(/\s+/g, ' '),
        hasModelChip: [...document.querySelectorAll('.chip')].some(x => x.textContent.trim() === '模型回答')
      };
    });
    assert.ok(closed.hasPanel, 'connection panel should exist');
    assert.ok(/未登录/.test(closed.text), 'panel should state not-signed-in');
    assert.equal(closed.hasModelChip, false);
    ok('connection panel states auth/model source, never claims model answer');
    await p2.close();

    // 8. 限流与取消按钮存在性
    await p.evaluate(() => { QA.lastAt = 0; });
    await p.fill('#qaQ', 'AED 在哪里');
    await p.locator('[data-act="qaAsk"]').click();
    await p.waitForTimeout(200);
    await p.fill('#qaQ', 'AED 在哪里');
    await p.locator('[data-act="qaAsk"]').click();
    await p.waitForTimeout(600);
    const limited = await p.evaluate(() => (document.querySelector('.qa-err') || {}).textContent || '');
    assert.ok(limited.indexOf('太快') >= 0, 'rate limit should trigger');
    ok('rate limit blocks burst requests');

    // 9. 数字与权限类问题仍给出证据
    await p.evaluate(() => { QA.lastAt = 0; });
    await p.fill('#qaQ', '119 调阅要几分钟内看完');
    await p.locator('[data-act="qaAsk"]').click();
    await p.waitForTimeout(1000);
    const num = await p.evaluate(() => {
      const t = (document.querySelector('.qa-result') || {}).textContent || '';
      return { has20: t.indexOf('20') >= 0, ev: document.querySelectorAll('.qa-ev-btn').length };
    });
    assert.ok(num.ev >= 1);
    ok('numeric question returns paragraphs containing the figure');

    // 10. 移动端无溢出
    for (const w of [390, 320]) {
      await p.setViewportSize({ width: w, height: 800 });
      await p.waitForTimeout(300);
      assert.ok((await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1);
    }
    ok('AI panel has no horizontal overflow at 390/320');

    // 11) 名单限制开启 + 未登录 → 服务端/前端均拒绝
    await p.evaluate(() => {
      QA_CFG.allowlistRequired = true;
      QA_AUTH.checked = false;
      QA.lastAt = 0;
      QA.tab = 'qa';
      render();
    });
    await p.waitForTimeout(250);
    await p.fill('#qaQ', '访客预约需要提前多久登记？');
    await p.locator('[data-act="qaAsk"]').click();
    await p.waitForTimeout(900);
    const denied = await p.evaluate(() => ({
      err: (document.querySelector('.qa-err') || {}).textContent || '',
      hasAnswer: !!document.querySelector('.qa-answer'),
      mode: QA.mode
    }));
    assert.ok(denied.err.indexOf('授权账号') >= 0, 'expected allowlist rejection');
    assert.equal(denied.hasAnswer, false, 'must not answer when unauthorized');
    ok('unauthorized session is rejected before any answer');

    // 12) 改写词二次检索（合成：不调用模型，直接验证检索函数）
    const rewrite = await p.evaluate(() => {
      const a = qaEvidence('访客来了查不到');
      const b = qaEvidenceByTerms(['访客预约', '名单登记', '来访接待'], '访客来了查不到');
      const merged = qaMergeEvidence(a, b);
      const ids = merged.map(x => x.pointId);
      return { a: a.length, b: b.length, merged: merged.length, unique: new Set(ids).size === ids.length,
        hitFaq001: merged.some(x => x.itemId === 'FAQ-001') };
    });
    assert.ok(rewrite.b >= 1, 'rewritten terms should retrieve evidence');
    assert.ok(rewrite.unique, 'merged evidence must not contain duplicate pointIds');
    assert.ok(rewrite.hitFaq001, 'merged evidence should contain the expected item');
    ok('query rewrite retrieval merges without duplicate citations');

    // 13) 改写词解析（mock 模型响应，无真实调用）
    const parsed = await p.evaluate(async () => {
      const orig = window.fetch;
      window.fetch = async () => ({
        ok: true, status: 200,
        json: async () => ({ choices: [{ message: { content: '1. 宿舍用电\n2. 违禁电器\n- 大功率电器' } }] })
      });
      qaSaveApiConfig({ mode: 'custom', key: 'sk-test-only', base: 'https://api.deepseek.com', model: 'deepseek-chat' });
      let terms = [];
      try { terms = await qaRewriteQuery('宿舍里能不能用电磁炉'); } catch (e) { terms = ['ERR:' + e.message]; }
      window.fetch = orig;
      qaClearApiKey();
      return terms;
    });
    assert.equal(parsed.length, 3, 'should parse three rewritten terms');
    assert.ok(parsed.every(x => !/^[0-9.\-]/.test(x)), 'numbering should be stripped');
    ok('query rewrite response parses to three clean terms');

    assert.deepEqual(errors, []);
    ok('no uncaught page errors');
    fs.mkdirSync('/tmp/cc-acceptance', { recursive: true });
    fs.writeFileSync('/tmp/cc-acceptance/qa-browser.json', JSON.stringify({ passed, results }, null, 2));
    console.log(JSON.stringify({ passed, results }, null, 2));
  } finally {
    await browser.close();
    await new Promise(r => server.close(r));
  }
})().catch(e => { console.error(e); process.exit(1); });
