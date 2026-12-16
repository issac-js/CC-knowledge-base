// Compare the reported UI behavior against the exact online snapshot and candidate.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const mock = 'https://fee-followups-model.invalid/';
const app = 'http://127.0.0.1/fee-followups';
const screenshot = '宿舍未带卡登记的收费规则？';
const charges = ['FAQ-008/answer:0', 'FAQ-008/answer:1'];
const split = '宿舍未带卡的收费规则？';
const replacement = '补办校园卡要几天？';
const exit = '宿舍访客最晚几点离场？';
const cancelled = '已挂失还计入次数吗？';

async function verify(browser, baseline, candidate) {
  const counts = { views: 0, feeQuestions: 0, unsupported: 0, followups: 0, sourceClicks: 0, baselineFailures: 0, modelRequests: 0 };
  for (const [html, width, height, dark, old] of [
    [baseline, 390, 844, true, true],
    [candidate, 320, 740, false, false],
    [candidate, 390, 844, true, false],
    [candidate, 844, 390, true, false]
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, colorScheme: dark ? 'dark' : 'light', hasTouch: true, isMobile: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = route.request().url();
      if (url === app) return route.fulfill({ body: html, contentType: 'text/html; charset=utf-8' });
      if (url.startsWith(mock)) counts.modelRequests++;
      return route.abort();
    });
    await page.goto(app + '#/search');
    await page.locator('[data-qatab="qa"]').click();
    await page.evaluate(base => {
      QA_CFG.allowlistRequired = false;
      qaSaveApiConfig({mode: 'custom', base, key: 'local-test-only'});
      if (!qaCustomReady()) throw new Error('Missing mock channel');
    }, mock);
    const field = page.locator('#qaQ');
    const followups = page.locator('.qa-followups [data-question]');
    const citations = () => page.evaluate(() => QA.result.citations || []);
    const ask = async query => {
      await page.evaluate(() => { QA.lastAt = 0; });
      await field.fill(query);
      await page.locator('[data-act="qaAsk"]').click();
      await page.waitForFunction(() => QA.result && !QA.running);
      return page.evaluate(() => ({ state: QA.result.state, answer: QA.result.answer, mode: QA.mode, error: QA.error }));
    };
    const check = async (query, refs, pattern) => {
      const result = await ask(query);
      assert.equal(result.state, 'grounded', query);
      assert.equal(result.mode, 'local', query);
      assert.equal(result.error, '', query);
      assert.match(result.answer, pattern, query);
      assert.deepEqual(await citations(), refs, query);
    };
    if (old) {
      const failure = await ask(screenshot);
      assert.equal(failure.state, 'need');
      assert.equal(await followups.count(), 0);
      const terse = '宿舍未带卡登记收费规则？';
      await check(terse, charges, /第 10 次起/u);
      assert.equal(await followups.count(), 0);
      counts.baselineFailures += 2;
      assert.deepEqual(errors, []);
      await page.close();
      continue;
    }
    counts.views++;
    for (const query of [screenshot, '宿舍未带卡登记收费规则？', '寝室未带卡登记的扣费标准是什么？', split]) {
      await check(query, query === split ? ['FAQ-008/answer:1'] : charges,
        /前 6 次免费[\s\S]*第 7 至 9 次每次 20 元[\s\S]*第 10 次起每次 50 元/u);
      counts.feeQuestions++;
    }
    for (const [n, pattern] of [[6, /第 6 次免费/u], [9, /第 9 次收费 20 元/u], [10, /第 10 次收费 50 元/u]]) {
      await check('宿舍没带卡第' + n + '次要收费吗？', charges, pattern);
      counts.feeQuestions++;
    }
    await check(screenshot, charges, /下发警告信/u);
    assert.equal(await page.getByText('你可能还会问', {exact: true}).count(), 1);
    assert.deepEqual(await followups.allTextContents(), [cancelled, replacement]);
    assert.ok((await page.locator('.qa-answer .qa-num').count()) >= 5);
    assert.ok((await followups.evaluateAll(nodes => nodes.every(n => {
      const { width, height } = n.getBoundingClientRect();
      return width >= 44 && height >= 44;
    }))));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    for (const ref of charges) {
      const [id, point] = ref.split('/');
      await page.locator(`.qa-ev-btn[data-id="${id}"][data-pt="${point}"]`).click();
      await page.locator(`#sheetBody [data-pt="${point}"].qa-hit`).waitFor();
      await page.keyboard.press('Escape');
      counts.sourceClicks++;
    }

    for (const [label, refs, includes] of [
      [cancelled, ['FAQ-008/special:0'], /不计入/u], [replacement, ['FAQ-007/answer:1'], /2\s*个工作日/u]
    ]) {
      await check(screenshot, charges, /下发警告信/u);
      const previousAnswer = await page.locator('.qa-answer').textContent();
      const suggestion = followups.getByText(label, {exact: true});
      const query = await suggestion.getAttribute('data-question');
      await suggestion.focus();
      await page.keyboard.press('Enter');
      assert.equal(await field.inputValue(), query);
      assert.equal(await page.locator('.qa-answer').textContent(), previousAnswer);
      assert.equal(await page.evaluate(() => QA.q), screenshot);
      await check(query, refs, includes);
      counts.followups++;
    }

    for (const query of [
      '宿舍未带卡登记的收费规则，扣费后能退款吗？',
      '宿舍未带卡登记的收费规则，可以用公交卡抵扣吗？',
      '教学楼学生没有带卡，登记的收费规则是什么？',
      '宿舍未带卡第9次收费可以报销吗？'
    ]) {
      const result = await ask(query);
      assert.equal(result.state, 'need', query);
      assert.equal(result.mode, 'local', query);
      assert.ok(!result.answer && !(await citations()).length, query);
      assert.ok(!(await followups.allTextContents()).some(label => /退款|抵扣|报销/.test(label)), query);
      counts.unsupported++;
    }
    await ask('宿舍未带卡登记的收费规则，扣费后能退款吗？');
    assert.deepEqual(await followups.allTextContents(), ['只问' + split]);
    await followups.first().click();
    assert.equal(await field.inputValue(), split);
    await check(split, ['FAQ-008/answer:1'], /每学期独立统计/u);
    counts.followups++;

    await check(exit, ['FAQ-002/answer:3'], /23:00/u);
    assert.deepEqual(await followups.allTextContents(), ['宿舍访客怎么登记？', '宿舍访客需要住户陪同吗？']);
    await page.evaluate(() => {
      BANK = { ...BANK, items: BANK.items.map(entry => entry.id === 'FAQ-008'
        ? { ...entry, special: [] } : entry) };
    });
    await check(screenshot, charges, /下发警告信/u);
    assert.ok(!(await followups.allTextContents()).includes(cancelled), 'A missing source suppresses its recommendation');
    assert.deepEqual(errors, []);
    await page.close();
  }
  assert.equal(counts.modelRequests, 0);
  console.log(JSON.stringify(counts));
}

(async () => {
  const [baseline, candidate] = process.argv.slice(2).map(path => fs.readFileSync(path));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
    headless: true, args: ['--no-sandbox'] });
  try { await verify(browser, baseline, candidate); } finally { await browser.close(); }
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
