// Compare local builds against the same private case list without sending model requests.
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

async function main() {
  const args = process.argv.slice(2);
  const strict = args.includes('--strict');
  const noRegression = args.includes('--no-regression');
  const [casePath, ...htmlPaths] = args.filter(arg => arg !== '--strict' && arg !== '--no-regression');
  if (!casePath || htmlPaths.length < (noRegression ? 2 : 1)) {
    throw new Error('Usage: node tools/eval_retrieval.cjs [--strict] [--no-regression] cases.json baseline.html candidate.html');
  }
  const validRef = ref => typeof ref === 'string' && /^.+\/(?:answer|steps|special|links):\d+$/u.test(ref);
  const validRefs = refs => Array.isArray(refs) && refs.every(validRef);
  const cases = JSON.parse(fs.readFileSync(casePath, 'utf8'));
  if (!Array.isArray(cases) || !cases.length || cases.some(c =>
    typeof c.question !== 'string' || !c.question.trim() || !Array.isArray(c.expectedItems) ||
    c.expectedItems.some(id => typeof id !== 'string')
    || (c.requiredRefs !== undefined && !validRefs(c.requiredRefs))
    || (c.requiredLocalCitations !== undefined && !validRefs(c.requiredLocalCitations))
    || (c.requireClarification !== undefined && (typeof c.requireClarification !== 'boolean' || c.expectedState !== 'need'))
    || (c.requireNoEvidence !== undefined && (typeof c.requireNoEvidence !== 'boolean' || c.expectedState !== 'need'))
    || (c.requireTop3 !== undefined && (typeof c.requireTop3 !== 'boolean' || !c.expectedItems.length))
    || (c.expectedState !== undefined && !['grounded', 'need', 'none'].includes(c.expectedState)))) {
    throw new Error('Each case needs a question and expectedItems. requiredRefs and expectedState are optional.');
  }
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined, headless: true, args: ['--no-sandbox']
  });
  let baseline;
  try {
    for (const [buildIndex, path] of htmlPaths.entries()) {
      const context = await browser.newContext();
      try {
        const html = fs.readFileSync(path, 'utf8');
        const url = 'http://127.0.0.1/qa-eval/index.html';
        await context.route('**/*', route => route.request().url() === url
          ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }) : route.abort());
        const page = await context.newPage();
        await page.goto(url);
        await page.locator('[data-act="gotoPractice"]').first().waitFor();
        const report = await page.evaluate(({input, gate}) => {
          const newCount = () => ({ first: 0, top3: 0 });
          const out = { version: APP_VERSION, items: BANK.items.length, answerable: 0, unanswerable: 0,
            forward: newCount(), reverse: newCount(), qaEvidence: newCount(),
            falseGrounded: 0, wrongTopGrounded: 0, noAnswer: 0, insufficient: 0,
            casesWithExpectedState: 0, expectedStateMatched: 0,
            casesWithRequiredRefs: 0, allRequiredRefsFound: 0, groundedMissingRequiredRefs: 0 };
          const failures = [];
          for (const [caseIndex, c] of input.entries()) {
            const rawEvidence = qaEvidence(c.question);
            const decision = qaDecide(c.question, rawEvidence);
            const found = new Set(decision.evidence.map(qaEvidenceKey));
            const missing = (c.requiredRefs || []).filter(ref => !found.has(ref));
            if (gate) {
              const issues = [];
              if (c.expectedState && c.expectedState !== decision.state) issues.push('state');
              if (c.requireClarification && (!decision.clarify || decision.answer)) issues.push('requireClarification');
              if (c.requireNoEvidence && decision.evidence.length) issues.push('requireNoEvidence');
              if (decision.state === 'grounded' && !c.expectedItems.includes(decision.evidence[0]?.itemId)) issues.push('lead');
              if (c.requireTop3) {
                const containsExpected = ids => [...new Set(ids)].slice(0, 3).some(id => c.expectedItems.includes(id));
                for (const mode of ['fwd', 'rev']) {
                  if (!containsExpected(searchRun(c.question, mode).map(row => row.item.id))) issues.push(mode);
                }
                if (!containsExpected(rawEvidence.map(p => p.itemId))) issues.push('qaEvidence');
              }
              if (missing.length) issues.push('requiredRefs');
              const missingCitations = (c.requiredLocalCitations || []).filter(ref =>
                !decision.localOnly || !decision.answer || !decision.citations?.includes(ref));
              if (missingCitations.length) issues.push('requiredLocalCitations');
              if (issues.length) failures.push({ case: caseIndex + 1, issues, state: decision.state,
                lead: decision.evidence[0] ? qaEvidenceKey(decision.evidence[0]) : null, missing, missingCitations });
            }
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
              if (!missing.length) out.allRequiredRefsFound++;
              else if (decision.state === 'grounded') out.groundedMissingRequiredRefs++;
            }
          }
          return { out, failures };
        }, { input: cases, gate: strict && buildIndex === htmlPaths.length - 1 });
        console.log(JSON.stringify(report.out));
        if (noRegression && buildIndex === 0) baseline = report.out;
        else if (noRegression && buildIndex === htmlPaths.length - 1) {
          const candidate = report.out;
          const regressions = [];
          for (const group of ['forward', 'reverse', 'qaEvidence']) {
            if (candidate[group].top3 < baseline[group].top3) regressions.push(group + '.top3');
          }
          for (const key of ['allRequiredRefsFound', 'expectedStateMatched']) {
            if (candidate[key] < baseline[key]) regressions.push(key);
          }
          for (const key of ['falseGrounded', 'wrongTopGrounded', 'groundedMissingRequiredRefs']) {
            if (candidate[key] > baseline[key]) regressions.push(key);
          }
          if (regressions.length) {
            console.error(JSON.stringify({ regressions }));
            process.exitCode = 1;
          }
        }
        if (report.failures.length) {
          console.error(JSON.stringify({ blockingCases: report.failures }));
          process.exitCode = 1;
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}

main().catch(err => { console.error(err.message); process.exitCode = 1; });
