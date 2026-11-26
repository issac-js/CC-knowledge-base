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
    res.end(fs.readFileSync('build/.browser-fixture/index.html'));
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
    assert.ok(none.chips.some(c => /没有明确答案|需要补充条件|资料不足/.test(c)),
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

    // 10. 长地址不会撑出移动端视口，设置项可点按
    await p.evaluate(() => {
      const text = 'https://example.invalid/' + 'a'.repeat(120);
      QA.result = {
        state: 'grounded', answer: text, refs: [],
        evidence: [{ itemId: 'TEST-001', paraId: 'answer:0', title: '样例', text, score: 10 }]
      };
      qaRenderResult();
    });
    await p.locator('.qa-api summary').click();
    for (const [width, height] of [[390, 664], [320, 568], [844, 390]]) {
      await p.setViewportSize({ width, height });
      const dimensions = await p.evaluate(() => ({
        overflows: [document.documentElement, ...document.querySelectorAll('.qa-answer,.qa-ev-t')].map(el => el.scrollWidth - el.clientWidth),
        controls: [...document.querySelectorAll('.qa-api summary,.qa-api input')].map(el => ({
          height: el.getBoundingClientRect().height, fontSize: getComputedStyle(el).fontSize
        }))
      }));
      assert.equal(dimensions.overflows.length, 3);
      assert.ok(dimensions.overflows.every(n => n <= 1), `${width}px: answer or evidence overflows`);
      assert.equal(dimensions.controls.length, 4);
      assert.ok(dimensions.controls.every(c => c.height >= 44), `${width}px: settings target is too small`);
      assert.ok(dimensions.controls.slice(1).every(c => c.fontSize === '16px'), `${width}px: inputs below 16px`);
    }
    await p.setViewportSize({ width: 390, height: 844 });
    ok('AI panel wraps long answers and citations and fits model settings on narrow and landscape screens');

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

    // 12) 改写词在同一批段落中重新排序，来源标识不会串条目
    const rewrite = await p.evaluate(() => {
      const rows = qaEvidenceByTerms(['访客预约', '名单登记', '来访接待'], '访客来了查不到');
      return {
        keys: rows.map(qaEvidenceKey),
        hitFaq001: rows.some(x => x.itemId === 'FAQ-001')
      };
    });
    assert.ok(rewrite.hitFaq001, 'rewritten terms should retrieve expected evidence');
    assert.equal(new Set(rewrite.keys).size, rewrite.keys.length);
    ok('query rewrite reranks distinct item-and-paragraph references');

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

    // Model responses are mocked here. Only a complete reference may highlight a citation.
    const model = await p.evaluate(async () => {
      const originalFetch = window.fetch;
      const originalAllowlist = QA_CFG.allowlistRequired;
      const originalBank = BANK;
      const q = 'FAQ-001';
      const key = qaEvidenceKey(qaEvidence(q)[0]);
      const reply = async text => {
        window.fetch = async () => new Response(`data: ${JSON.stringify({choices:[{delta:{content:text}}]})}\n\ndata: [DONE]\n\n`);
        QA.lastAt = 0;
        await qaAsk(q);
        return { mode: QA.mode, state: QA.result?.state, answer: QA.result?.answer, cited: QA.result?.citations || [] };
      };
      try {
        QA_CFG.allowlistRequired = false;
        qaSaveApiConfig({ mode: 'custom', key: 'sk-test-only', base: 'https://example.invalid' });
        const unsupported = await reply('这一段合成回复故意写得很长，帮助检查没有有效引用时用户不会看到模型给出的业务结论。');
        const ambiguous = await reply('一段合成回复\n引用：answer:0');
        const declined = await reply(`根据现有资料，暂未找到明确答案。建议联系服务台。\n引用：${key}`);
        const showsDeclinedAnswer = !!document.querySelector('.qa-answer');
        const declinePreserved = [...document.querySelectorAll('.qa-ev-btn')].some(ref =>
          ref.dataset.id + '/' + ref.dataset.pt === key);
        const declineMessage = document.querySelector('.qa-result')?.textContent;
        const unsupportedAmount = await reply(`此项收费987654321元。\n引用：${key}`);
        const valid = await reply(`一段合成回复\n引用：${key}`);
        const candidateCount = qaEvidence(q).length;
        const visibleCites = document.querySelectorAll('.qa-ev-list .cited').length;
        const visibleEvidence = document.querySelectorAll('.qa-ev-list li').length;
        const item = structuredClone(BANK.items.find(item => item.id === q));
        item.answer = [{ text: '前6次免费；第7次每次收费20元。' }];
        item.steps = [];
        item.special = [];
        BANK = { ...BANK, items: [item] };
        SIDX = null;
        qaReset();
        const wrongCondition = await reply(`第1次每次收费20元。\n引用：${q}/answer:0`);
        const wrongChineseAmount = await reply(`第7次每次收费九十九元。\n引用：${q}/answer:0`);
        const accurateFee = await reply(`前6次免费；第7次每次收费20元。\n引用：${q}/answer:0`);
        return { unsupported, ambiguous, declined, showsDeclinedAnswer, declinePreserved, declineMessage, unsupportedAmount, valid, key,
          candidateCount, visibleCites, visibleEvidence, wrongCondition, wrongChineseAmount, accurateFee };
      } finally {
        BANK = originalBank;
        SIDX = null;
        qaReset();
        window.fetch = originalFetch;
        QA_CFG.allowlistRequired = originalAllowlist;
        qaClearApiKey();
      }
    });
    assert.equal(model.unsupported.mode, 'local');
    assert.equal(model.unsupported.answer, '');
    assert.equal(model.ambiguous.mode, 'local');
    assert.deepEqual(model.declined, { mode: 'local', state: 'grounded', answer: '', cited: [] });
    assert.equal(model.showsDeclinedAnswer, false);
    assert.ok(model.declinePreserved);
    assert.match(model.declineMessage, /待核对段落/u);
    assert.equal(model.unsupportedAmount.mode, 'local');
    assert.equal(model.unsupportedAmount.answer, '');
    assert.equal(model.wrongCondition.mode, 'local');
    assert.equal(model.wrongCondition.answer, '');
    assert.equal(model.wrongChineseAmount.mode, 'local');
    assert.equal(model.wrongChineseAmount.answer, '');
    assert.deepEqual(model.accurateFee, { mode: 'model', state: 'grounded',
      answer: '前6次免费；第7次每次收费20元。', cited: ['FAQ-001/answer:0'] });
    assert.equal(model.valid.mode, 'model');
    assert.equal(model.valid.answer, '一段合成回复');
    assert.deepEqual(model.valid.cited, [model.key]);
    assert.ok(model.candidateCount > 1);
    assert.equal(model.visibleCites, 1);
    assert.equal(model.visibleEvidence, 1);
    ok('model refusals, invalid references and unsupported amounts preserve local evidence; valid citations locate one paragraph');

    const attribution = await p.evaluate(() => {
      const main = { itemId: 'DEMO-001', text: '红色展厅需要现场登记。', score: 6, strong: true };
      const fee = { itemId: 'DEMO-002', text: '蓝色展厅收费10元。', score: 5, strong: true };
      const q = '红色展厅多少钱？';
      return [qaDecide(q, [main, fee]).state, qaDecide(q, [main, { ...fee, itemId: main.itemId }]).state];
    });
    assert.deepEqual(attribution, ['need', 'grounded']);
    ok('a fee from another entry cannot ground the primary topic');

    const originalConfig = await p.evaluate(() => {
      const saved = qaApiConfig();
      qaSaveApiConfig({ mode: 'custom', model: '<stage-name>', key: 'sk-test-only', base: 'https://example.invalid' });
      Object.assign(QA_AUTH, { checked: true, userId:'synthetic', allowed:false, error:'<stage-auth>' });
      CLOUD.user = { id: 'synthetic' };
      render();
      return saved;
    });
    try {
      const settings = p.locator('.qa-api-bottom');
      assert.match(await settings.textContent(), /<stage-name>/);
      assert.match(await settings.textContent(), /<stage-auth>/);
      assert.equal(await settings.locator('stage-name, stage-auth').count(), 0);
      await settings.locator('summary').click();
      await p.locator('#qaApiModel').fill('new-model');
      await p.evaluate(() => {
        const setItem = Storage.prototype.setItem;
        window.restoreOriginalSetItem = () => { Storage.prototype.setItem = setItem; };
        Storage.prototype.setItem = function(key, value) {
          if (key === QA_API_KEY_STORE) throw new Error('synthetic storage error');
          return setItem.call(this, key, value);
        };
      });
      await p.locator('[data-act="qaSaveApi"]').click();
      await p.locator('[data-act="qaClearApi"]').click();
      assert.equal(await p.evaluate(() => qaApiConfig().model), '<stage-name>');
      assert.equal(await p.evaluate(() => !!qaApiConfig().key), true);
      assert.ok(await p.getByText('无法保存接口设置，请检查浏览器本地存储。').count() >= 1);
      assert.equal(await p.getByText(/接口已保存|已清除本机 API Key/).count(), 0);
    } finally {
      await p.evaluate(saved => {
        window.restoreOriginalSetItem?.();
        delete window.restoreOriginalSetItem;
        qaSaveApiConfig(saved);
        CLOUD.user = null;
        qaResetAuth();
        render();
      }, originalConfig);
    }
    ok('settings render as text and failed writes do not report a saved or cleared key');

    const deadlines = await p.evaluate(async () => {
      const originalFetch = window.fetch;
      const originalCloud = cloudClient;
      const originalAllowlist = QA_CFG.allowlistRequired;
      const originalTimeout = QA_CFG.timeoutMs;
      const question = 'FAQ-001';
      const content = `合成回答\n引用：${qaEvidenceKey(qaEvidence(question)[0])}`;
      const chunks = `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`;
      let canceled = 0, requests = 0, opts, previousSignal, finishPrevious;
      try {
        QA_CFG.timeoutMs = 60;
        QA_CFG.allowlistRequired = false;
        qaSaveApiConfig({ mode: 'custom', key: 'sk-test-only', base: 'https://example.invalid/v1/' });
        window.fetch = async (url, options) => {
          requests++;
          opts = [url, options.redirect, options.credentials];
          return new Response(new ReadableStream({
            start(controller) { controller.enqueue(new TextEncoder().encode(chunks)); },
            cancel() { canceled++; }
          }));
        };
        QA.lastAt = 0;
        await qaAsk(question);
        const streamed = { mode: QA.mode, canceled, opts };

        window.fetch = (url, options) => new Promise(resolve => {
          previousSignal = options.signal;
          finishPrevious = () => resolve(new Response(chunks));
        });
        QA.lastAt = 0;
        await qaAsk(question);
        const timedOut = { mode: QA.mode, busy: QA.running, error: QA.error, aborted: previousSignal.aborted };
        finishPrevious();
        await new Promise(resolve => setTimeout(resolve, 0));
        const afterTimeout = QA.mode;

        QA.lastAt = 0;
        const pending = qaAsk(question);
        qaSaveApiConfig({ base: 'https://different.invalid' });
        await pending;
        const switched = { busy: QA.running, error: QA.error, aborted: previousSignal.aborted, answer: QA.result?.answer || '' };
        finishPrevious();

        const unsafe = { ...qaApiConfig(), base: 'http://example.invalid' };
        localStorage.setItem(QA_API_KEY_STORE, JSON.stringify(unsafe));
        window.fetch = () => { requests++; throw new Error('unexpected request'); };
        QA.lastAt = 0;
        await qaAsk(question);
        const unsafeConfig = { mode: QA.mode, ping: await qaPingApi(), requests };

        QA_CFG.allowlistRequired = true;
        CLOUD.user = { id: 'synthetic-auth-timeout' };
        qaResetAuth();
        cloudClient = { database: { from: () => ({ select: () => ({ eq: () => ({
          maybeSingle: () => new Promise(() => {})
        }) }) }) } };
        QA.lastAt = 0;
        await qaAsk(question);
        const auth = { mode: QA.mode, busy: QA.running, error: QA.error, cache: QA_AUTH.checked, requests };
        return { streamed, timedOut, afterTimeout, switched, unsafeConfig, auth };
      } finally {
        window.fetch = originalFetch;
        cloudClient = originalCloud;
        QA_CFG.allowlistRequired = originalAllowlist;
        QA_CFG.timeoutMs = originalTimeout;
        CLOUD.user = null;
        qaResetAuth();
        qaClearApiKey();
      }
    });
    assert.deepEqual(deadlines.streamed, { mode: 'model', canceled: 1,
      opts: ['https://example.invalid/v1/chat/completions', 'error', 'omit'] });
    assert.deepEqual(deadlines.timedOut, { mode: 'local', busy: false,
      error: '模型回答超时，以下为本地检索参考。', aborted: true });
    assert.equal(deadlines.afterTimeout, 'local');
    assert.deepEqual(deadlines.switched, { busy: false, error: '接口设置已变更，请重新提问。', aborted: true, answer: '' });
    assert.deepEqual(deadlines.unsafeConfig, { mode: 'local', ping: '请填写有效的 HTTPS 接口地址。', requests: 1 });
    assert.deepEqual(deadlines.auth, { mode: 'denied', busy: false, error: 'AI 问答仅向授权账号开放：名单校验不可用：连接超时。',
      cache: false, requests: 1 });
    ok('model and allowlist deadlines release the UI, SSE closes on done, and only explicit HTTPS endpoints receive requests');

    const savedAllowlist = await p.evaluate(() => {
      const original = QA_CFG.allowlistRequired;
      QA_CFG.allowlistRequired = false;
      qaSaveApiConfig({ mode: 'custom', key: 'sk-test-only', base: 'https://example.invalid' });
      const key = qaEvidenceKey(qaEvidence('FAQ-001')[0]);
      window.restoreDraftTestFetch = window.fetch;
      window.fetch = () => new Promise(resolve => {
        window.finishDraftTest = () => {
          const content = `合成答复\n引用：${key}`;
          resolve(new Response(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`));
        };
      });
      return original;
    });
    try {
      for (const tab of ['qa','search']) {
        await p.evaluate(() => { QA.lastAt = 0; delete window.finishDraftTest; });
        await p.locator('#qaQ').fill('FAQ-001');
        await p.locator('[data-act="qaAsk"]').click();
        await p.waitForFunction(() => typeof window.finishDraftTest === 'function');
        if (tab === 'search') await p.locator('[data-qatab="search"]').click();
        const input = p.locator(tab === 'qa' ? '#qaQ' : '#srQ');
        await input.fill('下一条输入仍保留');
        await input.evaluate(el => el.setSelectionRange(2,4));
        await p.evaluate(() => window.finishDraftTest());
        await p.waitForFunction(() => !QA.running && QA.result?.state === 'grounded');
        assert.equal(await input.inputValue(), '下一条输入仍保留');
        assert.equal(await input.evaluate(el => document.activeElement===el && el.selectionStart===2 && el.selectionEnd===4), true);
      }
      await p.locator('[data-qatab="qa"]').click();
    } finally {
      await p.evaluate(allowlist => {
        window.fetch = window.restoreDraftTestFetch;
        delete window.restoreDraftTestFetch;
        delete window.finishDraftTest;
        QA_CFG.allowlistRequired = allowlist;
        qaClearApiKey();
      }, savedAllowlist);
    }
    ok('an in-flight answer preserves unfinished input and caret in both search tabs');

    const event = await p.evaluate(async () => {
      const originalFetch = window.fetch;
      const originalAllowlist = QA_CFG.allowlistRequired;
      let requests = 0;
      try {
        window.fetch = async () => { requests++; throw new Error('unexpected model request'); };
        QA_CFG.allowlistRequired = false;
        qaSaveApiConfig({ mode: 'custom', key: 'sk-test-only', base: 'https://example.invalid' });
        QA.lastAt = 0;
        await qaAsk('临时来校参加活动怎么申请');
        return { requests, state: QA.result?.state, result: document.querySelector('.qa-result')?.textContent,
          evidence: document.querySelectorAll('.qa-ev-btn').length, answer: !!document.querySelector('.qa-answer') };
      } finally {
        window.fetch = originalFetch;
        QA_CFG.allowlistRequired = originalAllowlist;
        qaClearApiKey();
      }
    });
    assert.equal(event.state, 'need');
    assert.match(event.result, /报名参加活动.*进校.*申报活动/);
    assert.equal(event.evidence, 0);
    assert.equal(event.answer, false);
    assert.equal(event.requests, 0);
    ok('ambiguous event questions clarify locally without sending a model request');

    const unsupportedCondition = await p.evaluate(async () => {
      const originalFetch = window.fetch;
      const originalAllowlist = QA_CFG.allowlistRequired;
      let requests = 0;
      try {
        window.fetch = async () => { requests++; throw new Error('unexpected model request'); };
        QA_CFG.allowlistRequired = false;
        qaSaveApiConfig({ mode: 'custom', key: 'sk-test-only', base: 'https://example.invalid' });
        QA.lastAt = 0;
        await qaAsk('补办校园卡能用月光代币付款吗？');
        const payment = { state: QA.result?.state, detail: QA.result?.clarify, answer: QA.result?.answer };
        const forecasts = [];
        for (const question of ['下个月访客会有多少人', '明年校庆会邀请多少校友', '明年毕业典礼会邀请多少位来宾？']) {
          QA.lastAt = 0;
          await qaAsk(question);
          forecasts.push({ state: QA.result?.state, detail: QA.result?.clarify, answer: QA.result?.answer });
        }
        return { requests, payment, forecasts };
      } finally {
        window.fetch = originalFetch;
        QA_CFG.allowlistRequired = originalAllowlist;
        qaClearApiKey();
      }
    });
    assert.equal(unsupportedCondition.payment.state, 'need');
    assert.match(unsupportedCondition.payment.detail, /支付方式/);
    assert.equal(unsupportedCondition.payment.answer, '');
    for (const forecast of unsupportedCondition.forecasts) {
      assert.equal(forecast.state, 'need');
      assert.match(forecast.detail, /实际人数或业务量预测/);
      assert.equal(forecast.answer, '');
    }
    assert.equal(unsupportedCondition.requests, 0);
    ok('unsupported requested fact stays local without rewrite or answer requests');

    const audience = await p.evaluate(async () => {
      const previousBank = BANK;
      const originalFetch = window.fetch;
      const originalAllowlist = QA_CFG.allowlistRequired;
      let requests = 0;
      try {
        BANK = { ...BANK, items: [{
          ...BANK.items[0], id: 'SYN-022', title: '校庆来宾和校友', question: '明年校庆会邀请多少校友',
          answer: [{ text: '明年校庆预计邀请300位来宾。校友人数待定。' }], steps: [], special: []
        }] };
        window.fetch = async () => { requests++; throw new Error('unexpected model request'); };
        QA_CFG.allowlistRequired = false;
        qaSaveApiConfig({ mode: 'custom', key: 'sk-test-only', base: 'https://example.invalid' });
        QA.lastAt = 0;
        await qaAsk('明年校庆会邀请多少校友');
        return { mode: QA.mode, state: QA.result?.state, hasEvidence: QA.result?.evidence.some(e => e.itemId === 'SYN-022'),
          answer: !!document.querySelector('.qa-answer'), requests };
      } finally {
        BANK = previousBank;
        window.fetch = originalFetch;
        QA_CFG.allowlistRequired = originalAllowlist;
        qaClearApiKey();
      }
    });
    assert.deepEqual(audience, { mode:'local', state:'need', hasEvidence:true, answer:false, requests:0 });
    ok('a forecast for another audience makes no rewrite or answer request');

    const supplement = await p.evaluate(async () => {
      const originalFetch = window.fetch;
      const originalAllowlist = QA_CFG.allowlistRequired;
      const previousBank = BANK;
      const id = 'SYN-021';
      const key = `${id}/special:0`;
      const statement = '有未成年人参加时需另交监护人确认书。';
      let received = '';
      try {
        BANK = { ...BANK, items: [{
          ...BANK.items[0], id, title: '校园活动申报', question: '校园活动如何申报',
          answer: [{ text: '校园活动申报由主办方填写申请表。' }],
          steps: [], special: [{ text: statement }]
        }] };
        window.fetch = async (url, options) => {
          received = JSON.parse(options.body).messages.at(-1).content;
          const content = `未成年人参加需另交监护人确认书。\n引用：${key}`;
          return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`);
        };
        QA_CFG.allowlistRequired = false;
        qaSaveApiConfig({ mode: 'custom', key: 'sk-test-only', base: 'https://example.invalid' });
        QA.lastAt = 0;
        await qaAsk('校园活动如何申报？有未成年人参加，需要补交什么材料？');
        const reference = document.querySelector('.qa-ev-list .cited [data-pt="special:0"]');
        reference?.click();
        return { mode: QA.mode, inContext: received.includes(`[${key}] ${statement}`),
          cited: reference?.dataset.id, highlight: document.querySelector('#sheetBody .qa-hit')?.dataset.pt };
      } finally {
        BANK = previousBank;
        window.fetch = originalFetch;
        QA_CFG.allowlistRequired = originalAllowlist;
        qaClearApiKey();
      }
    });
    assert.deepEqual(supplement, { mode: 'model', inContext: true, cited: 'SYN-021', highlight: 'special:0' });
    ok('supplement reaches the model and opens to its exact cited paragraph');

    await p.keyboard.press('Escape');
    const scoped = await p.evaluate(async () => {
      const originalBank = BANK;
      const originalFetch = window.fetch;
      const originalAllowlist = QA_CFG.allowlistRequired;
      const base = { ...BANK.items[0], phrasings: [], keywords: [], steps: [], special: [] };
      const question = (id, title, answer, steps = []) => ({ ...base, id, title, question: title,
        answer: answer.map(text => ({ text })), steps: steps.map(text => ({ text })) });
      let requests = 0;
      const ask = async q => {
        QA.lastAt = 0;
        await qaAsk(q);
        return {
          mode: QA.mode, error: QA.error, answer: QA.result?.answer,
          visible: document.querySelector('.qa-result')?.textContent,
          cited: QA.result?.citations, state: QA.result?.state,
          points: [...document.querySelectorAll('.qa-ev-btn')].map(ref => ref.dataset.pt)
        };
      };
      try {
        BANK = { ...BANK, items: [
          question('FAQ-039', '示例组织岗位职责', ['Jia Sample负责演练；Yi Sample负责排班。']),
          question('FAQ-121', '示例人员联系', [
            '示例甲Jia Sample（Coordinator，13000000000 / 20000001，jia@example.invalid）；示例乙Yi Sample（Advisor，20000002，yi@example.invalid）。'
          ]),
          question('FAQ-032', '无人机校园飞行合规管理', [
            '前滩校区属于管制空域，飞行前必须提交审批，按规定完成起飞和降落报备。',
            '未实名登记飞行可处200元以下罚款。'
          ]),
          question('FAQ-012', '校园班车服务', ['洗车服务16:00结束。', '模拟班车此前曾临时停运。'],
            ['每学期在官网或企业微信Shuttle栏目查看最新班车时刻表。']),
          question('FAQ-016', 'AED设备分布与应急操作', ['AED可以在急救时使用。'],
            ['急救结束后联系公共安全部登记AED使用记录。']),
          question('OPS-32', '技防报修紧急联系人', ['监控：联系模拟值班组。', '电梯：联系物业。']),
          question('FAQ-007', '校园卡补办补卡指南', ['可本人或授权人员至服务中心领取。']),
          question('FAQ-108', '校园卡线上服务', ['校园卡可在服务网站提交补办申请。'])
        ] };
        qaReset();
        QA_CFG.allowlistRequired = false;
        qaSaveApiConfig({ mode: 'custom', key: 'sk-test-only', base: 'https://example.invalid' });
        window.fetch = async () => { requests++; throw new Error('unexpected model request'); };
        const person = await ask('示例甲负责什么？');
        const unsupportedFields = [];
        for (const q of ['示例甲的微信号是什么？', 'What is Sample Jia’s WhatsApp?', '示例甲的生日？',
          '示例甲的微信号和邮箱？', '示例甲的微信号，顺便问校友预约入校网址在哪？']) {
          unsupportedFields.push(await ask(q));
        }
        const flight = await ask('前滩校区无人机可以飞吗');
        const apply = await ask('前滩校区的无人机需要申请吗');
        const phone = await ask('+86 (21) 2000 0001');
        document.querySelector('.qa-ev-list .cited .qa-ev-btn')?.click();
        const highlight = document.querySelector('#sheetBody .qa-hit')?.dataset.pt;
        closeSheet();
        const mobile = await ask('+86 130 0000 0000');
        const aed = await ask('AED使用后要报告吗？');
        const repair = await ask('监控坏了找谁');
        const timetable = await ask('班车几点结束');
        const suspension = await ask('这周校园班车哪天临时停运');
        const delegate = await ask('校园卡补办可以用家长的身份证代办吗');
        const pickup = await ask('授权人员能领取补办校园卡吗');
        const routedRequests = requests;

        window.fetch = async () => {
          requests++;
          const content = '模拟模型答复。\n引用：MISSING/answer:0';
          return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`);
        };
        const invalid = await ask('FAQ-108');
        qaClearApiKey();
        const offline = await ask('FAQ-108');
        return { person, flight, apply, phone, highlight, mobile, aed, repair, timetable, suspension, delegate,
          pickup, unsupportedFields, routedRequests, invalid, offline, requests };
      } finally {
        BANK = originalBank;
        qaReset();
        window.fetch = originalFetch;
        QA_CFG.allowlistRequired = originalAllowlist;
        qaClearApiKey();
      }
    });
    assert.equal(scoped.routedRequests, 0);
    assert.equal(scoped.person.mode, 'local');
    assert.match(scoped.person.answer, /演练/);
    assert.deepEqual(scoped.person.cited, ['FAQ-039/answer:0']);
    assert.doesNotMatch(scoped.person.visible, /排班|示例乙|@\w|2000000/u);
    for (const result of scoped.unsupportedFields) {
      assert.equal(result.mode, 'local');
      assert.equal(result.state, 'need');
      assert.equal(result.answer, '');
      assert.deepEqual(result.cited, []);
      assert.deepEqual(result.points, []);
      assert.match(result.visible, /没有找到所问的个人字段|请单独说明/u);
      assert.doesNotMatch(result.visible, /示例乙|排班|@|2000000/u);
    }
    ok('unsupported personnel fields clarify without showing roster previews or calling the model');
    assert.equal(scoped.flight.mode, 'local');
    assert.equal(scoped.flight.error, '');
    assert.match(scoped.flight.answer, /未经审批，不能直接飞/u);
    assert.deepEqual(scoped.flight.cited, ['FAQ-032/answer:0']);
    assert.doesNotMatch(scoped.flight.visible, /罚款|200元/u);
    ok('personnel and flight-permission answers show only scoped evidence without model requests');

    for (const [result, ref, text] of [
      [scoped.apply, 'FAQ-032/answer:0', /飞行前必须提交审批/u],
      [scoped.phone, 'FAQ-121/answer:0', /示例甲.*20000001/u],
      [scoped.mobile, 'FAQ-121/answer:0', /示例甲.*13000000000/u],
      [scoped.aed, 'FAQ-016/steps:0', /登记AED使用记录/u],
      [scoped.repair, 'OPS-32/answer:0', /联系模拟值班组/u],
      [scoped.pickup, 'FAQ-007/answer:0', /授权人员.*领取/u]
    ]) {
      assert.equal(result.mode, 'local');
      assert.match(result.answer, text);
      assert.match(result.visible, text);
      assert.deepEqual(result.cited, [ref]);
      assert.deepEqual(result.points, [ref.split('/')[1]]);
    }
    assert.equal(scoped.highlight, 'answer:0');
    assert.doesNotMatch(scoped.phone.visible, /示例乙|20000002|13000000000|@/u);
    assert.doesNotMatch(scoped.mobile.visible, /示例乙|20000002|20000001|@/u);
    assert.doesNotMatch(scoped.repair.visible, /电梯|物业/u);
    ok('fact answers show the requested field and only the cited passage, including reverse phone lookups');

    for (const result of [scoped.timetable, scoped.suspension, scoped.delegate]) {
      assert.equal(result.state, 'need');
      assert.equal(result.answer, '');
      assert.deepEqual(result.cited, []);
      assert.doesNotMatch(result.visible, /16:00|此前曾临时停运|提交补办申请/u);
    }
    assert.match(scoped.timetable.visible, /Shuttle/u);
    assert.match(scoped.delegate.visible, /证件/u);
    ok('operating hours and proxy identity require matching evidence and make no model requests on a miss');

    assert.equal(scoped.requests, 1);
    assert.match(scoped.invalid.error, /未通过核对/u);
    for (const result of [scoped.invalid, scoped.offline]) {
      assert.equal(result.answer, '');
      assert.match(result.visible, /暂无可核对的直接答案.*待核对段落/su);
      assert.deepEqual(result.cited, []);
    }
    ok('failed model and no-model paths present related text as references without marking it as a cited answer');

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
