// Check local HTML without calling the model or sending bank content over the network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

async function main() {
  const paths = process.argv.slice(2);
  if (!paths.length) throw new Error('Usage: node tools/audit_citation_text.cjs [baseline.html] dist/index.html');
  const url = 'http://127.0.0.1/citation-audit/index.html';
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox']
  });
  let metrics;
  try {
    for (const path of paths) {
      const page = await browser.newPage();
      const body = fs.readFileSync(path);
      await page.route('**/*', route => route.request().url() === url
        ? route.fulfill({body, contentType: 'text/html;charset=utf-8'}) : route.abort());
      await page.goto(url);
      await page.waitForSelector('[data-act="gotoPractice"]');
      metrics = await page.evaluate(() => {
        const template = document.createElement('template');
        const comparable = text => text.normalize('NFKC').replace(/\s+/gu, '');
        const result = { paragraphs: 0, mismatches: [] };
        for (const item of BANK.items) {
          template.innerHTML = revealHTML(item, null);
          for (const field of ['answer', 'steps', 'special']) {
            item[field].forEach((paragraph, index) => {
              const key = field + ':' + index;
              const rendered = template.content.querySelector('[data-pt="' + key + '"]');
              rendered?.querySelector('.idx')?.remove();
              result.paragraphs++;
              if (!rendered || comparable(rendered.textContent) !== comparable(paragraph.text)) {
                result.mismatches.push(item.id + '/' + key);
              }
            });
          }
        }
        return result;
      });
      console.log(JSON.stringify(metrics));
      await page.close();
    }
    assert.equal(metrics.mismatches.length, 0, 'The candidate displays paragraphs that differ from the cited text');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
