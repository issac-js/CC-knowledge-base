// Browser acceptance on a local build. Only a mock model endpoint is configured.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

async function main() {
  const [gatePath, htmlPath] = process.argv.slice(2);
  if (!gatePath || !htmlPath) {
    throw new Error('Usage: node tools/check_qa_release_ui.cjs gate.json dist/index.html');
  }
  const cases = JSON.parse(fs.readFileSync(gatePath, 'utf8'));
  const html = fs.readFileSync(htmlPath);
  const url = 'http://127.0.0.1/qa-release/index.html';
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined, headless: true, args: ['--no-sandbox']
  });
  let checked = 0;
  let clicks = 0;
  let requests = 0;
  let sourceTextChecks = 0;
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true });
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
      if (!qaCustomReady()) throw new Error('Mock transport is required to verify zero requests');
    });
    for (const [index, c] of cases.entries()) {
      if (!c.requiredLocalCitations?.length && !c.requireClarification) continue;
      const label = `case ${index + 1}`;
      await page.evaluate(() => { QA.lastAt = 0; });
      await page.locator('#qaQ').fill(c.question);
      await page.locator('[data-act="qaAsk"]').click();
      await page.waitForFunction(() => !QA.running && QA.result);
      const result = await page.evaluate(() => ({
        state: QA.result.state, mode: QA.mode, error: QA.error, clarify: QA.result.clarify,
        answer: document.querySelector('.qa-answer')?.textContent || '',
        text: document.querySelector('.qa-result')?.textContent || '',
        refs: [...document.querySelectorAll('.qa-ev-btn')].map(e => e.dataset.id + '/' + e.dataset.pt)
      }));
      assert.equal(result.state, c.expectedState, label);
      assert.equal(result.mode, 'local', label);
      assert.equal(result.error, '', label);
      for (const text of c.requiredVisible || []) assert.ok(result.text.includes(text), label);
      for (const text of c.forbiddenVisible || []) assert.ok(!result.text.includes(text), label);
      if (c.requireClarification) {
        assert.ok(result.clarify && !result.answer, label);
        if (c.requireNoEvidence) assert.deepEqual(result.refs, [], label);
      } else {
        assert.ok(result.answer, label);
        assert.deepEqual(result.refs.slice().sort(), c.requiredLocalCitations.slice().sort(), label);
        for (const reference of c.requiredLocalCitations) {
          const [id, point] = reference.split('/');
          const cited = page.locator('.cited .qa-ev-btn').and(page.locator(`[data-id=${JSON.stringify(id)}][data-pt=${JSON.stringify(point)}]`));
          await cited.click();
          const located = page.locator(`#sheetBody .qa-hit[data-pt=${JSON.stringify(point)}]`);
          await located.waitFor();
          if (c.verifyDrawerText) {
            const sameText = await located.evaluate((node, { id, point }) => {
              const source = qaParagraphs().find(passage => passage.itemId === id && passage.pointId === point);
              if (!source) return false;
              const copy = node.cloneNode(true);
              copy.querySelector('.idx')?.remove();
              const normalize = text => text.normalize('NFKC').replace(/\s+/gu, '');
              return normalize(copy.textContent) === normalize(source.text);
            }, { id, point });
            assert.ok(sameText, `${label}: drawer text differs from the cited source at ${reference}`);
            sourceTextChecks++;
          }
          await page.keyboard.press('Escape');
          clicks++;
        }
      }
      checked++;
    }
    assert.equal(requests, 0, 'Verified local answers and clarification paths must make no model requests');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ checked, clicks, sourceTextChecks, modelRequests: requests }));
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
