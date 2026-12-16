const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const origin = 'https://e118-followups.invalid/';
const model = 'https://followup-model.invalid/';
const html = fs.readFileSync(process.argv[2] || 'build/.browser-fixture/index.html', 'utf8');
const departure = '宿舍访客最晚几点离场？';
const registration = '宿舍访客怎么登记？';
const accompany = '宿舍访客需要住户陪同吗？';
const permit = '居住证过期后怎么办？';

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  try {
    for (const [width, height, colorScheme] of [[320, 740, 'light'], [390, 844, 'dark'], [844, 390, 'dark'], [1100, 850, 'light']]) {
      const page = await browser.newPage({ viewport: {width, height}, colorScheme, hasTouch: width < 1000 });
      const errors = [];
      let requests = 0;
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', route => {
        const url = route.request().url();
        if (url === origin) return route.fulfill({ body: html, contentType: 'text/html;charset=utf-8' });
        if (url.startsWith(model)) requests++;
        return route.abort();
      });
      await page.goto(origin + '#/search');
      await page.locator('[data-qatab="qa"]').click();
      await page.evaluate(base => {
        const template = BANK.items[0];
        const item = (id, title, answer, special = []) => ({
          ...template, id, title, question: title, keywords: [], phrasings: [], links: [],
          answer: answer.map(text => ({ text })), steps: [], special: special.map(text => ({ text })),
        });
        BANK = { ...BANK, items: [
          item('FAQ-002', '宿舍访客管理', [
            '预约前提：被访人为在册住宿学生，须有住宿权限。', '预约渠道：访客可线上预约，也可到岗现场登记。',
            '陪同要求：住户必须全程现场陪同。', '离场时限：访客须在23:00前离开。',
          ]),
          item('FAQ-019', '居住证办理流程', ['证件有效期1年，到期前完成线上续证更新。'],
            ['模拟材料。', '居住证过期未及时更新会失效，需重新走完整登记流程。']),
        ] };
        qaReset();
        QA_CFG.allowlistRequired = false;
        qaSaveApiConfig({mode: 'custom', base, key: 'mock-only', model: 'mock'});
        if (!qaCustomReady()) throw new Error('Mock model was not configured');
      }, model);
      const box = page.locator('#qaQ');
      const buttons = page.locator('.qa-followups button');
      const ask = async question => {
        await box.fill(question);
        await page.evaluate(() => { QA.lastAt = 0; });
        await page.locator('[data-act="qaAsk"]').click();
        await page.locator('.qa-result').waitFor();
      };
      const labels = () => buttons.allTextContents();
      const cited = () => page.evaluate(() => QA.result.citations || []);
      const draft = () => page.evaluate(() => ({q: QA.q, value: QA.draft, focused: document.activeElement?.id}));

      await ask(departure);
      assert.deepEqual(await labels(), ['查看引用原文', registration, accompany]);
      const dimensions = await buttons.evaluateAll(nodes => nodes.map(node => {
        const {width, height} = node.getBoundingClientRect();
        return [width, height];
      }));
      assert(dimensions.every(([w,h]) => w >= 44 && h >= 44));
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

      await box.fill('保留我的编辑内容');
      await buttons.first().focus();
      await page.keyboard.press('Enter');
      await page.locator('#sheetBody [data-pt="answer:3"].qa-hit').waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await box.inputValue(), '保留我的编辑内容');
      assert.equal(await page.evaluate(() => document.activeElement?.dataset.pt), 'answer:3');

      await buttons.getByText(registration, {exact: true}).click();
      assert.equal(await box.inputValue(), registration);
      assert.deepEqual(await draft(), {q: departure, value: registration, focused: 'qaQ'});
      assert.deepEqual(await cited(), ['FAQ-002/answer:3']);
      assert.equal(requests, 0);
      await page.evaluate(() => render());
      assert.equal(await box.inputValue(), registration);
      await ask(registration);
      assert.deepEqual(await cited(), ['FAQ-002/answer:1']);
      assert.deepEqual(await labels(), ['查看引用原文', accompany, departure]);

      await buttons.getByText(accompany, {exact: true}).click();
      assert.equal(await box.inputValue(), accompany);
      assert.deepEqual(await cited(), ['FAQ-002/answer:1']);
      await ask(accompany);
      assert.deepEqual(await cited(), ['FAQ-002/answer:2']);
      await ask('宿舍访客管理');
      assert.deepEqual(await labels(), ['查看引用原文']);

      await ask('居住证过有效期还能续吗，学校帮代办并承担费用吗');
      assert.deepEqual(await labels(), ['只问' + permit]);
      assert.deepEqual(await cited(), []);
      await buttons.first().click();
      assert.equal(await box.inputValue(), permit);
      assert.deepEqual(await cited(), []);
      await ask(permit);
      assert.deepEqual(await cited(), ['FAQ-019/special:1']);
      await ask('居住证还没过期，学校能代办并报销吗');
      assert.deepEqual(await labels(), []);
      await ask('今天去宿舍的校车还剩哪些座位');
      assert.deepEqual(await labels(), []);

      await page.evaluate(() => {
        BANK = {...BANK, items: BANK.items.map(item => item.id === 'FAQ-002' ?
          {...item, answer: item.answer.map((paragraph,i) => i === 1 ? {text:'无登记资料。'} : paragraph)} :
          {...item, special: [{text:'过期找不到办理资料。'}]})};
        qaReset();
        render();
      });
      await ask(departure);
      assert.deepEqual(await labels(), ['查看引用原文', accompany]);
      await ask('居住证过有效期还能续吗，学校帮代办并承担费用吗');
      assert.deepEqual(await labels(), []);
      await page.evaluate(() => { qaClearApiKey(); });
      await ask('无法匹配的测试词藓瓢脔罄');
      assert.deepEqual(await labels(), []);
      assert.equal(requests, 0);
      assert.deepEqual(errors, []);
      console.log(width + '×' + height + ' ' + colorScheme + ' PASS');
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
