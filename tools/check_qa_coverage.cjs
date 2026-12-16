// Run against a local release. No questions, answer text, or personal data are logged.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

async function main() {
  const file = path.resolve(process.argv[2] || 'dist/index.html');
  const plan = JSON.parse(fs.readFileSync(path.join(__dirname, '../release/qa-phrase-map.json')));
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH, args:['--no-sandbox']});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    let requests=0;
    const errors=[];
    page.on('pageerror', e=>errors.push(e.name));
    const url = 'https://local-release.invalid/';
    await page.route('**/*', route=>{
      const target = route.request().url();
      if (target === url) return route.fulfill({contentType:'text/html;charset=utf-8',body:fs.readFileSync(file)});
      if (target.startsWith('https://model.invalid/')) requests++;
      return route.abort();
    });
    await page.goto(url+'#/search');
    await page.locator('[data-qatab="qa"]').click();
    const result = await page.evaluate(plan=>{
      if (APP_VERSION !== '2.9.56' || BANK.items.length !== 168) throw Error('Unexpected release');
      const stats = {titles:0,phrases:0,answers:0,needs:0,mappedAnswers:0,mappedNeeds:0,
        citations:0,variants:0,compound:0,sections:0,restricted:0};
      const decide=q=>qaLocalResult(qaDecide(q, qaEvidence(q)));
      const dom=document.createElement('div');
      for (const item of BANK.items) {
        const check=(success,where)=>{if(!success)throw Error(item.id+' '+where);};
        const title = decide(item.title);
        check(title.answer && title.citations[0].startsWith(item.id+'/'),'title');
        stats.titles++;
        item.answer.forEach((p,i)=>{
          if(!p.label || !p.body) return;
          const r=decide(item.title+'的'+p.label);
          if (r.state==='need' && !r.evidence.length && !r.answer && r.clarify) stats.restricted++;
          else {
            check(r.citations.includes(item.id+'/answer:'+i) && r.answer.includes(p.text),'section '+i);
            stats.sections++;
          }
        });
        item.phrasings.forEach((q,i)=>{
          stats.phrases++;
          const r=decide(q);
          const spec=plan[item.id]?.[i];
          dom.innerHTML=qaResultHTML(r,q);
          if (r.state==='need') {
            check(!r.answer && r.clarify && !r.citations.length,'clarification '+i);
            stats.needs++;
            if (spec!==undefined) {
              check(typeof spec==='string' && QA_SCOPE_PROMPTS[spec]===r.clarify &&
                !r.evidence.length && !dom.querySelector('.qa-ev-btn'),'scope '+i);
              stats.mappedNeeds++;
            }
          } else {
            check(r.state==='grounded' && r.localOnly && r.answer && r.citations.length &&
              r.citations[0].startsWith(item.id+'/') && dom.querySelector('.qa-answer')?.textContent,'answer '+i);
            stats.answers++;
            const buttons=Array.from(dom.querySelectorAll('.cited .qa-ev-btn'),el=>el.dataset.id+'/'+el.dataset.pt);
            check(buttons.join('|')===r.citations.join('|'),'citation cards '+i);
            stats.citations+=buttons.length;
            if(spec!==undefined){
              const extra = item.id==='FAQ-042' && i===0
                ? ['apartment','lighting','strips','hallway'].map(k=>'HB-FAQ-042/ev.fire.'+k) : [];
              check(Array.isArray(spec) && spec.length+extra.length===buttons.length &&
                buttons.slice(spec.length).join('|')===extra.join('|'),'source count '+i);
              spec.forEach((v,n)=>{
                const [key,start,end]=Array.isArray(v)?v:[v];
                const [section,index]=key.split(':');
                const full=item[section][index].text.trim();
                const expected=start===undefined?full:Array.from(full).slice(start,end).join('');
                check(buttons[n]===item.id+'/'+key && expected && r.answer.includes(expected)
                  && r.evidence[n].text===expected,'source or excerpt '+i+' at '+n);
              });
              stats.mappedAnswers++;
            }
          }
          if (spec!==undefined) {
            const polite=decide('请问，'+q+' 谢谢！');
            check(polite.answer===r.answer && polite.clarify===r.clarify,'courtesy variant '+i);
            stats.variants++;
            const extra=decide(q+'，另外能直接免审批吗？');
            check(extra.state==='need' && !extra.answer && !extra.citations.length,'extra condition '+i);
            stats.compound++;
          }
        });
      }
      const entry=itemById('FAQ-001');
      const number=Object.keys(plan[entry.id])[0];
      const q=entry.phrasings[number];
      const ref=plan[entry.id][number][0];
      const [section,i]=ref.split(':');
      const old=BANK;
      try {
        BANK=structuredClone(old);
        itemById(entry.id)[section][i].text+=' [test]';
        const r=decide(q);
        if(r.answer || r.citations.length || r.state!=='need') throw Error('source drift');
        itemById(entry.id).phrasings[number]+=' [test]';
        if(qaMappedPhrase(q)) throw Error('phrase drift');
      } finally { BANK=old; }
      // Only this intercepted test page has a synthetic API configuration.
      QA_CFG.allowlistRequired=false;
      qaSaveApiConfig({mode:'custom',base:'https://model.invalid',key:'synthetic-test'});
      if(!qaCustomReady())throw Error('No mock endpoint');
      return stats;
    },plan);
    console.log(JSON.stringify(result));
    assert.deepEqual(result,{titles:168,phrases:802,answers:708,needs:94,mappedAnswers:626,
      mappedNeeds:91,citations:1817,variants:717,compound:717,sections:554,restricted:26});
    let clicks=0;
    for (const [q,ids] of [
      ['访客限额',[1,2]], ['学生访客限额',[1]], ['教职工访客限额',[2]],
      ['前滩访客一天最多能预约几位',[1,2]], ['访客限额今天还剩几单',[]],
      ['访客限额能借给别人吗',[]], ['宿舍访客限额',[]], ['访客限额，周末能翻倍吗',[]]
    ]) {
      await page.evaluate(()=>{QA.lastAt=0; QA.result=null;});
      await page.fill('#qaQ',q);
      await page.click('[data-act="qaAsk"]');
      await page.waitForFunction(()=>!QA.running && !!QA.result);
      const r=await page.evaluate(()=>({answer:QA.result.answer, state:QA.result.state,
        refs:QA.result.citations, clarify:QA.result.clarify}));
      assert.deepEqual(r.refs,ids.map(i=>'FAQ-001/answer:'+i));
      if(!ids.length) assert.ok(r.state==='need' && !r.answer && r.clarify);
      else {
        assert.equal(/每日限量50单.*单人每日最多3名/.test(r.answer),ids.includes(1));
        assert.equal(r.answer.includes('无每日人数硬性上限'),ids.includes(2));
      }
    }
    for(const [id,n] of [['FAQ-001',0],['FAQ-002',3],['FAQ-012',5],['FAQ-016',5],
        ['FAQ-116',2],['FAQ-119',5],['FAQ-125',4],['FAQ-135',0],['OPS-32',2]]) {
      const question=await page.evaluate(([id,n])=>itemById(id).phrasings[n],[id,n]);
      await page.evaluate(()=>{QA.lastAt=0;QA.result=null;});
      await page.fill('#qaQ',question);
      await page.click('[data-act="qaAsk"]');
      await page.waitForFunction(()=>!QA.running && !!QA.result);
      const spec=plan[id][n];
      assert.ok(spec,id);
      assert.equal(await page.locator('.qa-answer').count(),Number(Array.isArray(spec)),id);
      const refs=await page.evaluate(()=>QA.result.citations);
      for (const ref of refs) {
        const [owner,pt]=ref.split('/');
        await page.locator('.qa-ev-btn[data-id="'+owner+'"][data-pt="'+pt+'"]').click();
        const hit=page.locator('#sheetBody .qa-hit[data-pt="'+pt+'"]');
        await hit.waitFor({timeout:4000});
        assert.ok(await hit.evaluate((el,ref)=>{
          const clone=el.cloneNode(true);
          clone.querySelector('.idx')?.remove();
          const normalize=s=>s.normalize('NFKC').replace(/\s+/gu,'');
          return normalize(clone.textContent)===normalize(qaParagraphs().find(p=>qaEvidenceKey(p)===ref).text);
        },ref),ref);
        clicks++;
        await page.keyboard.press('Escape');
      }
    }
    assert.equal(requests,0);
    const offline = process.argv.includes('--offline');
    if (offline) {
      await page.unroute('**/*');
      await page.route(/^https?:/,route=>route.abort());
      await page.goto(pathToFileURL(file).href);
      await page.waitForSelector('[data-act="gotoPractice"]');
      assert.equal(await page.evaluate(()=>BANK.items.length),168);
    }
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({clicks,requests,offline}));
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
