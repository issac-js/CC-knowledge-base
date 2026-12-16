// Evaluate local answer completeness and latency on a fixed intent-review set.
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

async function main() {
  const [casesFile, ...paths] = process.argv.slice(2);
  if (!casesFile || !paths.length) throw new Error('Usage: node tools/eval_qa_intent_pilot.cjs cases.json baseline.html candidate.html');
  const cases = JSON.parse(fs.readFileSync(casesFile, 'utf8'));
  const url = 'http://127.0.0.1/intent-pilot/index.html';
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined, headless: true, args: ['--no-sandbox']
  });
  try {
    for (const path of paths) {
      const html = fs.readFileSync(path);
      const page = await browser.newPage();
      try {
        await page.route('**/*', route => route.request().url() === url
          ? route.fulfill({body: html, contentType: 'text/html;charset=utf-8'}) : route.abort());
        await page.goto(url);
        await page.waitForSelector('[data-act="gotoPractice"]');
        const report = await page.evaluate(input => {
          const normalize = text => text.normalize('NFKC').replace(/\s+/gu, '');
          const run = question => {
            const evidence = qaEvidence(question);
            return {evidence, result: qaLocalResult(qaDecide(question, evidence))};
          };
          // Warm both the bank index and browser code. Measure only local QA computation.
          for (const row of input) run(row.question);
          const outcomes = input.map(c => {
            const {evidence, result} = run(c.question);
            const supported = Boolean(c.expectedItems.length);
            const cited = result.citations ?? [];
            return {
              id: c.caseId, intent: c.intentId, split: c.split, supported,
              top3: supported && evidence.slice(0, 3).some(p => c.requiredRefs.includes(qaEvidenceKey(p))),
              forwardTop3: supported && searchRun(c.question, 'fwd').slice(0, 3).some(r => c.expectedItems.includes(r.item.id)),
              reverseTop3: supported && searchRun(c.question, 'rev').slice(0, 3).some(r => c.expectedItems.includes(r.item.id)),
              full: supported && Boolean(result.answer) && result.state === 'grounded'
                && c.requiredRefs.every(ref => cited.includes(ref))
                && c.requiredVisible.every(token => normalize(result.answer).includes(normalize(token))),
              falseGrounded: !supported && result.state === 'grounded',
              localClarification: !supported && result.state === 'need' && Boolean(result.clarify),
              state: result.state
            };
          });
          const samples = [];
          for (let round = 0; round < 7; round++) {
            for (let i = 0; i < input.length; i++) {
              const row = input[(i + round * 7) % input.length];
              const start = performance.now();
              run(row.question);
              samples.push(performance.now() - start);
            }
          }
          samples.sort((a, b) => a - b);
          const count = (rows, key) => rows.filter(row => row[key]).length;
          const summary = {};
          for (const label of ['all', 'fixed', 'holdout']) {
            const rows = label === 'all' ? outcomes : outcomes.filter(row => row.split === label);
            summary[label] = Object.fromEntries(['supported','top3','forwardTop3','reverseTop3','full','falseGrounded','localClarification']
              .map(key => [key, count(rows, key)]));
            summary[label].unsupported = rows.length - summary[label].supported;
          }
          return {version: APP_VERSION, summary, latency: {samples: samples.length,
            p50Ms: samples[Math.floor((samples.length - 1) * 0.50)],
            p95Ms: samples[Math.floor((samples.length - 1) * 0.95)]}, cases: outcomes};
        }, cases);
        console.log(JSON.stringify(report));
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
