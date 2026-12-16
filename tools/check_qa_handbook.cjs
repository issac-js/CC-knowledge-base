// Browser gate for the handbook supplement. All model calls are blocked and counted.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

async function main() {
  const [htmlPath, casesPath, heldOutPath] = process.argv.slice(2);
  const html = fs.readFileSync(htmlPath);
  const groups = [casesPath, heldOutPath].map(path => JSON.parse(fs.readFileSync(path, 'utf8')));
  const url = 'http://127.0.0.1/handbook/index.html';
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined, headless: true, args: ['--no-sandbox']
  });
  let count = 0, grounds = 0, clarifications = 0, clicks = 0, requests = 0;
  const checked = [];
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const address = route.request().url();
      if (address === url) return route.fulfill({ body: html, contentType: 'text/html; charset=utf-8' });
      if (address.startsWith('https://mock.invalid/')) requests++;
      return route.abort();
    });
    await page.goto(url + '#/search');
    await page.locator('[data-qatab="qa"]').click();
    await page.evaluate(() => {
      QA_CFG.allowlistRequired = false;
      qaSaveApiConfig({ mode: 'custom', base: 'https://mock.invalid', key: 'synthetic-release-test' });
      if (!qaCustomReady()) throw new Error('Mock transport unavailable');
    });
    const before = await page.evaluate(() => JSON.stringify({ practice: PH, bank: BANK.items.length }));

    for (const cases of groups) {
      for (const c of cases) {
        const label = `case ${count + 1}: ${c.question}`;
        const routes = await page.evaluate(({ question, required }) => ({
          ids: ['fwd', 'rev'].map(mode => searchRun(question, mode)[0]?.item.id || null),
          required: required.map(ref => [...QA_HANDBOOK_PASSAGES.values()].find(p => p.id === ref)?.ref || ref),
        }), c);
        assert.deepEqual(routes.ids, [c.entry || null, c.entry || null], label + ' ordinary search');
        await page.evaluate(() => { QA.lastAt = 0; });
        await page.locator('#qaQ').fill(c.question);
        await page.locator('[data-act="qaAsk"]').click();
        await page.waitForFunction(() => !QA.running && !!QA.result);
        const result = await page.evaluate(() => ({
          state: QA.result.state, mode: QA.mode, error: QA.error, notice: QA.result.clarify,
          answer: document.querySelector('.qa-answer')?.textContent || '',
          citations: [...document.querySelectorAll('.cited .qa-ev-btn')].map(e => e.dataset.id + '/' + e.dataset.pt),
          evidence: [...document.querySelectorAll('.qa-ev-btn')].map(e => e.dataset.id + '/' + e.dataset.pt),
          handbook: QA.result.handbook,
        }));
        assert.equal(result.state, c.state, label);
        assert.equal(result.mode, 'local', label);
        assert.equal(result.error, '', label);
        assert.equal(result.handbook, true, label);
        for (const expected of c.visible) {
          assert.ok((result.answer || result.notice || '').includes(expected), label + ' must show ' + expected);
        }
        assert.deepEqual(result.evidence, routes.required, label + ' evidence order');
        if (c.state === 'need') {
          assert.ok(result.notice && !result.answer, label);
          assert.deepEqual(result.citations, [], label + ' must not approve');
          clarifications++;
        } else {
          assert.ok(result.answer && result.answer.includes('2026 秋季手册'), label);
          assert.deepEqual(result.citations, routes.required, label + ' citations');
          grounds++;
        }
        for (const reference of routes.required) {
          const [id, point] = reference.split('/');
          const opener = page.locator(`.qa-ev-btn[data-id=${JSON.stringify(id)}][data-pt=${JSON.stringify(point)}]`);
          await opener.click();
          const located = page.locator(`#sheetBody .qa-hit[data-pt=${JSON.stringify(point)}]`);
          await located.waitFor();
          const original = await located.evaluate((node, { id, ref }) => {
            const copy = node.cloneNode(true);
            copy.querySelector('.idx')?.remove();
            const text = (qaHandbookEvidence(ref) || qaParagraphs().find(p => qaEvidenceKey(p) === ref))?.text;
            const normalized = t => t.normalize('NFKC').replace(/\s+/gu, '');
            const expectedTitle = document.querySelector('#sheetTitle').textContent.startsWith(id + ' · ');
            return text && expectedTitle && normalized(copy.textContent) === normalized(text);
          }, { id, ref: reference });
          assert.ok(original, label + ' quote differs at ' + reference);
          await page.keyboard.press('Escape');
          assert.equal(await opener.evaluate(node => document.activeElement === node), true, label + ' focus return');
          clicks++;
        }
        checked.push({ question: c.question, verdict: result.state, refs: routes.required });
        count++;
      }
    }

    await page.evaluate(() => { QA.lastAt = 0; });
    await page.locator('#qaQ').fill('宿舍访客最晚几点离场？');
    await page.locator('[data-act="qaAsk"]').click();
    await page.locator('.qa-dorm-scope').waitFor();
    assert.ok((await page.locator('.qa-dorm-scope').textContent()).includes('岗亭登记访客'));
    assert.ok((await page.locator('.qa-answer').textContent()).includes('23:00'));
    await page.locator('[data-qatab="search"]').click();
    await page.locator('summary', { hasText: '学生行为准则（2026 秋）' }).click();
    const cards = page.locator('details[open] button[data-open^="HB-"]');
    const catalogue = await cards.count();
    assert.equal(catalogue, 14, 'catalogue');
    let displayed = 0;
    for (let i = 0; i < catalogue; i++) {
      await cards.nth(i).click();
      assert.equal(await page.locator('#sheetFoot').evaluate(node => node.hidden), true);
      displayed += await page.locator('#sheetBody [data-pt]').count();
      await page.keyboard.press('Escape');
    }
    assert.equal(displayed, 29, 'every handbook excerpt is available from the catalogue');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    assert.equal(await page.evaluate(() => JSON.stringify({ practice: PH, bank: BANK.items.length })), before);
    assert.equal(requests, 0);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ checked: count, grounds, clarifications, clicks, modelRequests: requests, catalogue, displayed }));
    if (process.env.HANDBOOK_RESULT_PATH) fs.writeFileSync(process.env.HANDBOOK_RESULT_PATH, JSON.stringify(checked, null, 2) + '\n');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error.stack); process.exitCode = 1; });
