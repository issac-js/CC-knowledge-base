// Audit the same queries against two local artifacts. Output only metrics and item IDs.
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const corrections = require('../src/reviewed-phrase-owners.json');
const local = 'http://127.0.0.1/index.html';

async function audit(browser, path, cases, scopeQuestions) {
  const page = await browser.newPage();
  try {
    const body = fs.readFileSync(path);
    await page.route('**/*', route => route.request().url() === local
      ? route.fulfill({ contentType: 'text/html; charset=utf-8', body }) : route.abort());
    await page.goto(local);
    await page.locator('[data-act="gotoPractice"]').first().waitFor();
    return await page.evaluate(({ input, corrections, scopeQuestions }) => {
      const titles = BANK.items.map(item => [item.id, item.title]);
      const itemIds = new Set(BANK.items.map(item => item.id));
      const aliases = BANK.items.flatMap(item => item.phrasings.map(q => {
        const updated = corrections.find(rule => rule.from === item.id && itemIds.has(rule.to)
          && searchPhraseKey(rule.phrase) === searchPhraseKey(q));
        return [updated?.to || item.id, q];
      }));
      const rows = input || { titles, aliases };
      const owners = new Map();
      for (const [id, text] of rows.aliases) {
        const key = searchPhraseKey(text);
        if (!owners.has(key)) owners.set(key, new Set());
        owners.get(key).add(id);
      }
      const problems = [];
      const rendered = document.createElement('template');
      const needsScope = new Set(scopeQuestions.map(searchPhraseKey));
      const totals = (name, source, mapQuery, byTitle = false) => {
        const out = { count: source.length, fwd: 0, rev: 0, qa: 0, wrong: 0, ambiguous: 0, clarified: 0, localAnswers: 0,
          scopeCases: 0, scopeClarified: 0 };
        for (const [n, [id, text]] of source.entries()) {
          const ids = byTitle ? new Set([id]) : owners.get(searchPhraseKey(text));
          const q = mapQuery(text);
          const d = qaDecide(q, qaEvidence(q));
          if (!byTitle && needsScope.has(searchPhraseKey(text))) {
            out.scopeCases++;
            if (d.state === 'need' && d.clarify && !d.answer) out.scopeClarified++;
            else problems.push({ group: name, row: n + 1, id, state: d.state, expected: 'scope clarification' });
            continue;
          }
          const fwd = ids.has(searchRun(q, 'fwd')[0]?.item.id);
          const rev = ids.has(searchRun(q, 'rev')[0]?.item.id);
          if (fwd) out.fwd++;
          if (rev) out.rev++;
          if (ids.size > 1) out.ambiguous++;
          if (ids.size > 1 && d.state === 'need' && d.clarify) out.clarified++;
          const lead = ids.has(d.evidence[0]?.itemId);
          if (d.state === 'grounded') out[lead ? 'qa' : 'wrong']++;
          const local = typeof qaLocalResult === 'function' ? qaLocalResult(d) : { ...d, local: true };
          rendered.innerHTML = qaResultHTML(local);
          const answered = d.state === 'grounded' && lead && Boolean(rendered.content.querySelector('.qa-answer'));
          if (answered) out.localAnswers++;
          if (!fwd || !rev || (d.state === 'grounded' && !lead) || (byTitle && !answered)) {
            problems.push({ group: name, row: n + 1, id, state: d.state, first: d.evidence[0]?.itemId || null });
          }
        }
        return out;
      };
      return {
        version: APP_VERSION, rows,
        metrics: {
          titles: totals('titles', rows.titles, q => q, true),
          topicIntro: totals('topicIntro', rows.titles, q => '我想了解' + q, true),
          exact: totals('exact', rows.aliases, q => q),
          polite: totals('polite', rows.aliases, q => '请问，' + q.replace(/[。？！?!]+$/u, '') + '，谢谢'),
        },
        problems
      };
    }, { input: cases, corrections, scopeQuestions });
  } finally {
    await page.close();
  }
}

(async () => {
  const args = process.argv.slice(2);
  const flag = args.indexOf('--scope-gate');
  const gate = flag < 0 ? null : args.splice(flag, 2)[1];
  const [baselinePath, candidatePath, priorPath] = args;
  if (!baselinePath || !candidatePath || (flag >= 0 && !gate)) {
    throw new Error('Usage: node tools/audit_retrieval.cjs baseline.html candidate.html [prior-phrasing-bank.html] [--scope-gate gate.json]');
  }
  const scopeQuestions = gate ? JSON.parse(fs.readFileSync(gate, 'utf8'))
    .filter(c => c.auditClarification && c.expectedState === 'need' && c.requireClarification)
    .map(c => c.question) : [];
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined, headless: true, args: ['--no-sandbox']
  });
  try {
    const baseline = await audit(browser, baselinePath, null, scopeQuestions);
    const candidate = await audit(browser, candidatePath, baseline.rows, scopeQuestions);
    console.log(JSON.stringify({ baseline: baseline.metrics, candidate: candidate.metrics }));
    const regressions = [];
    const compare = (name, before, after) => {
      for (const metric of ['fwd', 'rev', 'qa', 'clarified', 'localAnswers']) {
        if (after[metric] < before[metric]) regressions.push(name + '.' + metric);
      }
      if (after.wrong > before.wrong) regressions.push(name + '.wrong');
      if (after.scopeCases !== after.scopeClarified) regressions.push(name + '.scopeClarified');
    };
    for (const name of ['titles', 'topicIntro', 'exact', 'polite']) compare(name, baseline.metrics[name], candidate.metrics[name]);
    for (const name of ['titles', 'topicIntro']) {
      const { count, fwd, rev, localAnswers } = candidate.metrics[name];
      if (fwd !== count || rev !== count || localAnswers !== count) regressions.push(name + '.coverage');
    }
    if (priorPath) {
      const prior = await audit(browser, priorPath, null, scopeQuestions);
      const [before, after] = [await audit(browser, baselinePath, prior.rows, scopeQuestions),
        await audit(browser, candidatePath, prior.rows, scopeQuestions)];
      console.log(JSON.stringify({ prior: prior.version, baseline: before.metrics.exact, candidate: after.metrics.exact }));
      compare('prior', before.metrics.exact, after.metrics.exact);
    }
    if (regressions.length) {
      console.error(JSON.stringify({ regressions, cases: candidate.problems }));
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
