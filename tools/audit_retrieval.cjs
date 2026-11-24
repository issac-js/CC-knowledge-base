// Audit the same queries against two local artifacts. Output only metrics and item IDs.
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const local = 'http://127.0.0.1/index.html';

async function audit(browser, path, cases) {
  const page = await browser.newPage();
  try {
    const body = fs.readFileSync(path);
    await page.route('**/*', route => route.request().url() === local
      ? route.fulfill({ contentType: 'text/html; charset=utf-8', body }) : route.abort());
    await page.goto(local);
    await page.locator('[data-act="gotoPractice"]').first().waitFor();
    return await page.evaluate(input => {
      const titles = BANK.items.map(item => [item.id, item.title]);
      const aliases = BANK.items.flatMap(item => item.phrasings.map(q => [item.id, q]));
      const rows = input || { titles, aliases };
      const owners = new Map();
      for (const [id, text] of rows.aliases) {
        const key = searchPhraseKey(text);
        if (!owners.has(key)) owners.set(key, new Set());
        owners.get(key).add(id);
      }
      const problems = [];
      const totals = (name, source, mapQuery) => {
        const out = { count: source.length, fwd: 0, rev: 0, qa: 0, wrong: 0, ambiguous: 0, clarified: 0 };
        for (const [n, [id, text]] of source.entries()) {
          const ids = name === 'titles' ? new Set([id]) : owners.get(searchPhraseKey(text));
          const q = mapQuery(text);
          const d = qaDecide(q, qaEvidence(q));
          const fwd = ids.has(searchRun(q, 'fwd')[0]?.item.id);
          const rev = ids.has(searchRun(q, 'rev')[0]?.item.id);
          if (fwd) out.fwd++;
          if (rev) out.rev++;
          if (ids.size > 1) out.ambiguous++;
          if (ids.size > 1 && d.state === 'need' && d.clarify) out.clarified++;
          if (d.state === 'grounded') out[ids.has(d.evidence[0]?.itemId) ? 'qa' : 'wrong']++;
          if (!fwd || !rev || (d.state === 'grounded' && !ids.has(d.evidence[0]?.itemId))) {
            problems.push({ group: name, row: n + 1, id, state: d.state, first: d.evidence[0]?.itemId || null });
          }
        }
        return out;
      };
      return {
        version: APP_VERSION, rows,
        metrics: {
          titles: totals('titles', rows.titles, q => q),
          exact: totals('exact', rows.aliases, q => q),
          polite: totals('polite', rows.aliases, q => '请问，' + q.replace(/[。？！?!]+$/u, '') + '，谢谢'),
        },
        problems
      };
    }, cases);
  } finally {
    await page.close();
  }
}

(async () => {
  const [baselinePath, candidatePath, priorPath] = process.argv.slice(2);
  if (!baselinePath || !candidatePath) throw new Error('Usage: node tools/audit_retrieval.cjs baseline.html candidate.html [prior-phrasing-bank.html]');
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined, headless: true, args: ['--no-sandbox']
  });
  try {
    const baseline = await audit(browser, baselinePath);
    const candidate = await audit(browser, candidatePath, baseline.rows);
    console.log(JSON.stringify({ baseline: baseline.metrics, candidate: candidate.metrics }));
    const regressions = [];
    const compare = (name, before, after) => {
      for (const metric of ['fwd', 'rev', 'qa', 'clarified']) {
        if (after[metric] < before[metric]) regressions.push(name + '.' + metric);
      }
      if (after.wrong > before.wrong) regressions.push(name + '.wrong');
    };
    for (const name of ['titles', 'exact', 'polite']) compare(name, baseline.metrics[name], candidate.metrics[name]);
    if (priorPath) {
      const prior = await audit(browser, priorPath);
      const [before, after] = [await audit(browser, baselinePath, prior.rows), await audit(browser, candidatePath, prior.rows)];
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
