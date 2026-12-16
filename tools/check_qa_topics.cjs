// Compare matched topics and verified local answers, without logging private prompts.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const origin='https://topics.invalid/';
const aliases=['寝室访客','校园卡挂失','忘带校园卡','吸烟规定','校园无人机','学生公寓用电',
  '限制区域','寝室噪音','体育馆访客','快递领取','电动车电池','国际生事务','学生纪律程序','保密支持与报告'];
const power=['宿舍用电','宿舍用电规定','宿舍用电安全','宿舍用电有什么要求？','宿舍套间电器总功率限制',
  '宿舍公共空间电器功率限制','宿舍用电限制','宿舍禁用哪些电器','寝室用电'];
async function check(file, baseline) {
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
  try {
    const page=await browser.newPage({viewport:{width:320,height:700},hasTouch:true,isMobile:true});
    const errors=[];
    let requests=0;
    page.on('pageerror',e=>errors.push(e.name));
    await page.route('**/*',r=>{
      if (r.request().url()===origin) return r.fulfill({body:fs.readFileSync(file),contentType:'text/html;charset=utf-8'});
      if (r.request().url().startsWith('https://model.invalid/')) requests++;
      return r.abort();
    });
    await page.goto(origin+'#/search');
    await page.locator('[data-qatab="qa"]').click();
    const stats=await page.evaluate(({aliases,power})=>{
      QA_CFG.allowlistRequired=false;
      qaSaveApiConfig({mode:'custom',base:'https://model.invalid',key:'test-only'});
      if(!qaCustomReady()) throw Error('mock unavailable');
      const decide=q=>qaLocalResult(qaDecide(q,qaEvidence(q)));
      const summary={};
      function audit(group,q,id,expected,match) {
        const row=summary[group]??={count:0,pass:0,miss:[]};
        row.count++;
        const r=decide(q);
        const refs=r.citations;
        const cited=r.answer && r.localOnly && refs.length && refs[0].startsWith(id+'/') &&
          refs.every(k=>r.evidence.some(e=>qaEvidenceKey(e)===k && e.text));
        const need=r.state==='need' && !r.answer && !refs.length && !!r.clarify;
        if(need) row.needs=(row.needs||0)+1;
        const ok=expected==='need'?need:expected==='protected'?need||cited:cited;
        if (ok && (!match || match(r))) row.pass++;
        else row.miss.push(id+'-'+row.count);
      }
      for(const item of BANK.items) {
        const q='麻烦介绍一下'+item.title;
        const id=item.id;
        const direct=decide(item.title);
        const check=r=>r.answer ? r.answer===direct.answer && r.citations.join()===direct.citations.join()
          : qaRestrictedSection(direct.evidence);
        audit('intro',q,id,'protected',check);
        audit('casual',item.title+'是怎么规定的？',id,'protected',check);
        audit('extra',q+'，另外可以免审批吗？',id,'need');
        for(const index of Object.keys(QA_PHRASE_PLAN[item.id]||{})) {
          const question=item.phrasings[index];
          const ref=decide(question);
          const same=r=>r.citations.join()===ref.citations.join() && r.answer===ref.answer && r.clarify===ref.clarify;
          const expected=ref.answer?'answer':'need';
          audit('phrasing','我想问一下，'+question,id,expected,same);
          if(question.includes('宿舍')) audit('synonym',question.replaceAll('宿舍','寝室'),id,expected,same);
        }
      }
      for(const [i,item] of QA_HANDBOOK.entries.entries()) {
        const check=r=>r.handbook && r.answer.includes('2026 秋季手册') && !r.answer.includes('该主题的首段');
        const owner=['HB-FAQ-002','HB-FAQ-079'].includes(item.id)?item.id.slice(3):item.id;
        audit('unscoped',item.topic,owner,'answer');
        audit('book','学生手册'+item.topic,item.id,'answer',check);
        audit('bookAlias','学生手册'+aliases[i],item.id,'answer',check);
        audit('bookExtra','学生手册'+item.topic+'，另外申请豁免需要几天？',item.id,'need');
      }
      for(const [i,q] of power.entries()) {
        audit('power',q,i===7?'FAQ-042':'HB-FAQ-042','answer',r=>{
          if(i===7) return /电热毯/.test(r.answer);
          return (i===5 || r.answer.includes('2,000 W')) && (i===4 || r.answer.includes('800 W'));
        });
      }
      if(typeof QA_TOPIC_ALIASES!=='undefined') for(const [q,id] of QA_TOPIC_ALIASES)
        audit('short',q,id,'answer');
      return summary;
    },{aliases,power});
    console.log(JSON.stringify(stats));
    if(baseline)return;
    for(const [name,row] of Object.entries(stats)) assert.equal(row.pass,row.count,name);
    assert.equal(stats.intro.count,168);
    assert.equal(stats.book.count,14);
    assert.equal(stats.phrasing.count,717);
    const variants=[
      ['宿舍用电有什么限制','overview'],
      ['宿舍用电有啥要求','overview'],
      ['寝室用电注意事项','overview'],
      ['宿舍的用电安全要求','overview'],
      ['寝室里能不能用电饭煲','device'],
      ['电热毯能带进寝室吗','device'],
      ['学生宿舍用电规定有哪些','overview'],
      ['宿舍功率上限是多少','limits'],
      ['宿舍用电上限','limits'],
      ['宿舍电器功率不能超过多少瓦','limits'],
      ['学生公寓公共区域可以用900瓦的吹风机吗','rating'],
      ['套间总功率上限','apartment'],
      ['宿舍公共空间电器最多可以多少瓦','common'],
      ['宿舍套间电器总功率不得超过多少','apartment'],
      ['宿舍公共区域超过800W允许吗','common'],
      ['宿舍套间总功率正好2000W可以吗','total'],
      ['寝室能用多大功率的电器','limits'],
      ['宿舍禁用电器清单','types'],
      ['宿舍公共空间800W的吹风机能不能用','rating'],
      ['电饭煲在宿舍能用吗','device'],
      ['宿舍可以用吹风机吗','need'],
      ['宿舍禁止使用的电器有哪些','types'],
      ['寝室电器要求','overview'],
      ['公寓用电','need'],
      ['宿舍用电安全注意事项','overview'],
    ];
    const variantsOK=await page.evaluate(cases=>cases.map(([q,type])=>{
      const r=qaLocalResult(qaDecide(q,qaEvidence(q)));
      if(type==='need')return r.state==='need' && !!r.clarify && !r.answer && !r.citations.length;
      if(!r.localOnly || !r.answer || !r.citations.length || r.power!==type)return false;
      const words={overview:['2,000 W','800 W','卤素','串联'],limits:['2,000 W','800 W'],
        device:['禁用','禁止'],common:['800 W'],apartment:['2,000 W'],types:['卤素','电热毯'],
        total:['2000 W','不符合'],rating:[q.includes('900')?'超过限值，禁止':'未超过']};
      return type==='device'?words.device.some(w=>r.answer.includes(w)):words[type].every(w=>r.answer.includes(w));
    }),variants);
    assert.equal(variantsOK.filter(Boolean).length,25,'power variants '+variantsOK.indexOf(false));
    let clicks=0,filled=0;
    const ask=async q=>{
      await page.evaluate(()=>{QA.lastAt=0;QA.result=null;});
      await page.fill('#qaQ',q);
      await page.click('[data-act="qaAsk"]');
      await page.waitForFunction(()=>!QA.running && !!QA.result);
      return page.evaluate(()=>({state:QA.result.state,refs:QA.result.citations,mode:QA.mode,
        text:document.querySelector('.qa-answer')?.textContent||'',notice:QA.result.clarify}));
    };
    const items=[
      ['宿舍用电',/低于 2,000 W[\s\S]*超过 800 W[\s\S]*电热毯[\s\S]*卤素[\s\S]*串联[\s\S]*走廊[\s\S]*E118[\s\S]*电饭煲/,7],
      ['宿舍用电限制',/低于 2,000 W[\s\S]*超过 800 W/,2],
      ['宿舍套间合计1999瓦行吗',/1999 W 低于合计限值/,1],
      ['寝室套间电器总功率2,000W合规吗',/2000 W 不符合/,1],
      ['学生公寓套间总功率2001瓦行吗',/2001 W 不符合/,1],
      ['宿舍公区799瓦能用吗',/799 W 未超过/,1],
      ['学生公寓公共空间800瓦能用吗',/800 W 未超过/,1],
      ['宿舍公区800.5W能用吗',/800.5 W 超过限值/,1],
      ['宿舍公共区域能用801瓦的电器吗',/801 W 超过限值/,1],
      ['宿舍公共空间能用120.0W的电器吗',/120 W 未超过/,1],
      ['宿舍公共区域能用700瓦的电热毯吗',/禁止使用电热毯/,1],
      ['宿舍可以使用电饭锅吗',/E118 宿舍禁令[\s\S]*禁用电器/,2],
      ['宿舍插线板能串联吗',/禁止插线板串联/,1],
      ['学生手册 宿舍用电',/走廊/,5],
      ['寝室楼层走廊的插座能接电器吗',/走廊/,1],
      ['宿舍公共区域可以用吹风机吗',/额定功率/,1],
      ['宿舍禁用哪些电器',/禁用电暖器/,6],
      ['宿舍可以使用电热毯吗',/禁止使用电热毯/,1],
      ['宿舍能用卤素灯吗',/禁止使用卤素灯/,1],
      ['学生手册 宿舍消防与用电',/定期检查/,6]
    ];
    for(const [q,pattern,n] of items) {
      const r=await ask(q);
      assert.equal(r.mode,'local',q);
      assert.match(r.text,pattern,q);
      assert.equal(r.refs.length,n,q);
      if(q.startsWith('学生手册'))assert.ok(r.refs.every(k=>k.startsWith('HB-')),q);
      if(q==='宿舍用电') {
        assert.ok(await page.locator('.qa-answer .qa-hl').count()>=2);
        for(const [id,pt] of r.refs.map(k=>k.split('/'))) {
          await page.locator('.cited .qa-ev-btn[data-id="'+id+'"][data-pt="'+pt+'"]').click();
          const hit=page.locator('#sheetBody .qa-hit[data-pt="'+pt+'"]');
          await hit.waitFor({timeout:3000});
          assert.ok(await hit.evaluate((el,k)=>{
            const source=qaHandbookEvidence(k)||qaParagraphs().find(p=>qaEvidenceKey(p)===k);
            const copy=el.cloneNode(true);
            copy.querySelector('.idx')?.remove();
            const norm=str=>str.normalize('NFKC').replace(/\s+/gu,'');
            return source && norm(copy.textContent)===norm(source.text);
          },id+'/'+pt));
          clicks++;
          await page.keyboard.press('Escape');
        }
        const buttons=page.locator('[data-act="qaFillFollowup"]');
        assert.equal(await buttons.count(),2);
        for (let j=0;j<2;j++) {
          const btn=buttons.nth(j);
          const next=await btn.getAttribute('data-question');
          if(j) await btn.press('Enter'); else await btn.click();
          assert.equal(await page.inputValue('#qaQ'),next);
          assert.equal(await page.textContent('.qa-answer'),r.text);
          filled++;
        }
        for (const [width,height,colorScheme] of [[320,700,'dark'],[844,390,'light']]) {
          await page.setViewportSize({width,height});
          await page.emulateMedia({colorScheme});
          assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
          assert.ok(await buttons.evaluateAll(bs=>bs.every(b=>b.offsetWidth>=44 && b.offsetHeight>=44)));
        }
      }
    }
    const negatives=['外校宿舍用电','校外公寓用电规定','公寓用电','宿舍套间2000瓦可以吗',
      '宿舍公共空间合计1600瓦行吗','宿舍吹风机允许用吗','宿舍用电可以豁免吗','宿舍用电，另外能报销吗',
      '宿舍公共区域800到1000瓦可以吗','宿舍公区-50瓦能用吗','宿舍公共空间800瓦或900瓦可以用吗',
      '宿舍公共区域能用1200瓦的电器吗？另外可以免检查吗？','宿舍用电违规罚款多少','宿舍拖线板起火怎么办？'];
    for(const q of negatives) {
      const r=await ask(q);
      assert.ok(r.state==='need' && r.notice && !r.text && !r.refs.length && r.mode==='local',q);
      if(q.includes('起火'))assert.match(r.notice,/消防/);
    }
    await page.evaluate(()=>{
      const key='HB-FAQ-042/ev.fire.strips';
      const p=QA_HANDBOOK_PASSAGES.get(key);
      try {
        QA_HANDBOOK_PASSAGES.delete(key);
        const r=qaHandbookDecision('宿舍用电');
        if(r.state!=='need'||r.answer||r.evidence.length) throw Error('missing source');
      } finally {QA_HANDBOOK_PASSAGES.set(key,p);}
    });
    console.log(JSON.stringify({variants:variantsOK.length,positive:items.length,negative:negatives.length,clicks,filled,requests}));
    assert.equal(requests,0);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
}
check(process.argv[2],process.argv.includes('--baseline')).catch(e=>{console.error(e);process.exitCode=1;});
