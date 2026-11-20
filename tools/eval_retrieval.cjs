// Compare local builds against the same private case list without sending model requests.
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

async function main() {
  const [casePath, ...htmlPaths] = process.argv.slice(2);
  if (!casePath || !htmlPaths.length) throw new Error('Usage: node tools/eval_retrieval.cjs cases.json baseline.html candidate.html');
  const cases = JSON.parse(fs.readFileSync(casePath, 'utf8'));
  if (!Array.isArray(cases) || !cases.length || cases.some(c =>
    typeof c.question !== 'string' || !c.question.trim() || !Array.isArray(c.expectedItems) ||
    c.expectedItems.some(id => typeof id !== 'string')
    || (c.requiredRefs !== undefined && (!Array.isArray(c.requiredRefs)
      || c.requiredRefs.some(ref => typeof ref !== 'string' || !/^.+\/(?:answer|steps|special):\d+$/u.test(ref))))
    || (c.expectedState !== undefined && !['grounded', 'need', 'none'].includes(c.expectedState)))) {
    throw new Error('Each case needs a question and expectedItems. requiredRefs and expectedState are optional.');
  }
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined, headless: true, args: ['--no-sandbox']
  });
  try {
    for (const path of htmlPaths) {
      const context = await browser.newContext();
      try {
        const html = fs.readFileSync(path, 'utf8');
        const url = 'http://127.0.0.1/qa-eval/index.html';
        await context.route('**/*', route => route.request().url() === url
          ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }) : route.abort());
        const page = await context.newPage();
        await page.goto(url);
        await page.locator('[data-act="gotoPractice"]').first().waitFor();
        const report = await page.evaluate(input => {
          const newCount = () => ({ first: 0, top3: 0 });
          const out = { version: APP_VERSION, items: BANK.items.length, answerable: 0, unanswerable: 0,
            forward: newCount(), reverse: newCount(), qaEvidence: newCount(),
            falseGrounded: 0, wrongTopGrounded: 0, noAnswer: 0, insufficient: 0,
            casesWithExpectedState: 0, expectedStateMatched: 0,
            casesWithRequiredRefs: 0, allRequiredRefsFound: 0, groundedMissingRequiredRefs: 0 };
          for (const c of input) {
            const rawEvidence = qaEvidence(c.question);
            const decision = qaDecide(c.question, rawEvidence);
            if (c.expectedState) {
              out.casesWithExpectedState++;
              if (decision.state === c.expectedState) out.expectedStateMatched++;
            }
            if (!c.expectedItems.length) {
              out.unanswerable++;
              if (decision.state === 'grounded') out.falseGrounded++;
              if (decision.state === 'none') out.noAnswer++;
              if (decision.state === 'need') out.insufficient++;
              continue;
            }
            out.answerable++;
            if (decision.state === 'grounded' && !c.expectedItems.includes(decision.evidence[0]?.itemId)) out.wrongTopGrounded++;
            const top = (key, ids) => {
              const rank = [...new Set(ids)].findIndex(id => c.expectedItems.includes(id));
              if (rank === 0) out[key].first++;
              if (rank >= 0 && rank < 3) out[key].top3++;
            };
            top('forward', searchRun(c.question, 'fwd').map(r => r.item.id));
            top('reverse', searchRun(c.question, 'rev').map(r => r.item.id));
            top('qaEvidence', rawEvidence.map(e => e.itemId));
            if (c.requiredRefs?.length) {
              out.casesWithRequiredRefs++;
              const found = new Set(decision.evidence.map(e => `${e.itemId}/${e.pointId}`));
              if (c.requiredRefs.every(id => found.has(id))) out.allRequiredRefsFound++;
              else if (decision.state === 'grounded') out.groundedMissingRequiredRefs++;
            }
          }
          return out;
        }, cases);
        console.log(JSON.stringify(report));
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}

main().catch(err => { console.error(err.message); process.exitCode = 1; });
