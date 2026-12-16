const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');
const {app}=require('./app-harness.cjs');
test('opposite meaning requests review, never automatic mastery',()=>{const c=app();assert.equal(c.run(`scoreItem({answer:[{text:'必须核验身份，未经授权不得放行'}]},'不必核验身份，未经授权可以放行').reviewRequired`),true)});
test('bookmark without attempts survives clean and merge',()=>{const c=app();assert(c.run(`sanitizeProgress({cards:{X:{a:0,c:0,f:true}}}).cards.X.f`));assert(c.run(`mergeProgress({cards:{X:{a:0,c:0,f:true}}},{cards:{}}).cards.X.f`))});
test('divergent snapshots conflict rather than synthesize statistics',()=>{const c=app();assert.throws(()=>c.run(`mergeProgress({cards:{X:{a:1,c:1,g:2,t:1}}},{cards:{X:{a:1,c:0,g:0,t:2}}})`),/冲突/)});
test('first answers immutable, corrections separate, restore retains learning',()=>{const c=app();c.run(`PH=sanitizeProgress({});const a=addAttempt('FAQ-001','recall','首次原话',{g:0,pct:10},false);addCorrection(a.id,'先核实信息再处理');`);assert.equal(c.run('PH.learning.attempts[0].text'),'首次原话');assert.equal(c.run('sanitizeProgress(PH).learning.attempts[0].corrections.length'),1)});
test('SRS explicit rating idempotent; assisted work cannot increase recall',()=>{const c=app();c.run(`PH=sanitizeProgress({});const a=addAttempt('FAQ-001','recall','首次',{g:2,pct:90},false);rateAttempt(a.id,3);rateAttempt(a.id,4)`);assert.equal(c.run('Object.values(PH.learning.schedule)[0].reps'),1);c.run(`const b=addAttempt('FAQ-002','recall','辅助',{g:2,pct:90},true);rateAttempt(b.id,4)`);assert.equal(c.run('PH.learning.attempts[1].rating'),1)});
test('renaming a stable item retains progress and daily history',()=>{const c=app();c.run(`saveJSON=()=>true;PH=sanitizeProgress({cards:{'FAQ-001':{a:2,c:1,title:'旧标题',t:1}},days:{'2026-01-01':{a:2,c:1}}});applyBank(DEFAULT_BANK,'test')`);assert.equal(c.run(`PH.cards['FAQ-001'].a`),2);assert.equal(c.run(`PH.days['2026-01-01'].a`),2)});
test('topic ids and source metadata have bounded safe shapes',()=>{const c=app();assert(c.run(`validateBank({topics:[{id:'x" onmouseover="x',name:'主题'}],items:[{id:'X',question:'题',answer:[{text:'答'}]}],source:{code:'<img>'}},'test').topics.every(t=>/^[A-Za-z0-9_-]{1,32}$/.test(t.id))`))});
test('formatted paragraphs preserve the cited text when the stored body repeats a label or is stale', () => {
  const c = app();
  const full = '{text:"通行规则：全天上锁。",label:"",body:"通行规则：全天上锁。"}';
  const stale = '{text:"验证规则：须出示新证件。",label:"旧规则",body:"只需出示旧证件。"}';
  assert.equal(c.run(`normBullet(${full}).label`), '通行规则');
  assert.equal(c.run(`normBullet(${full}).body`), '全天上锁。');
  assert.equal(c.run(`normBullet(${stale}).body`), '须出示新证件。');
  assert.equal(c.run(`normBullet(normBullet(${full})).text`), '通行规则：全天上锁。');
});
test('handbook import preserves adjacent FAQ and OPS entries and their references',()=>{
  const c=app();
  const body=[
    '##FAQ－ 1 老版标题','### 问题','旧条目怎么做？','### 标准答案','1. 保留自己的答案。',
    '### 关联FAQ','OPS-07a、FAQ 1。',
    '## OPS-07a 流程甲','### 问题','流程甲怎么做？','### 标准答案','1. 先看流程甲。',
    '## OPS-07b 流程乙','### 问题','流程乙怎么做？','### 标准答案','1. 再看流程乙。'
  ].join('\n');
  const rows=c.run(`parseHandbook(${JSON.stringify(body)},'practice.md')`);
  assert.equal(Array.from(rows,x=>x.id).join(','),'FAQ-001,OPS-07a,OPS-07b');
  assert.equal(rows[0].answer[0].text,'保留自己的答案。');
  assert.equal(rows[0].related.join(','),'OPS-07a,FAQ-001');
  assert.equal(rows[2].answer[0].text,'再看流程乙。');
});
test('PDF text-layer recognized entries retain numbered OPS identifiers',()=>{
  const c=app();
  const text='FAQ-001 普通登记流程 问题 怎样登记 标准答案 1. 先记来源。 OPS-07a 校内接应流程 问题 怎样接应 标准答案 1. 核对接应位置。';
  const rows=c.run(`pdfToHandbook(${JSON.stringify(text)},'practice.pdf')`);
  assert.equal(Array.from(rows,x=>x.id).join(','),'FAQ-001,OPS-07a');
  assert.match(rows[0].answer[0].text,/先记来源/);
  assert.match(rows[1].answer[0].text,/核对接应位置/);
});
test('PDF character mapping respects the supported source range and shared decoding budget',()=>{
  const c=app();
  c.run(`
    const cmap=new Map(),budget={left:3};
    parseToUnicode('beginbfchar <0001><4E00> <10000><9FFF> endbfchar',cmap,budget);
    parseToUnicode('beginbfrange <0002><0003><4E01> endbfrange',cmap,budget);
  `);
  assert.equal(c.run("Array.from(cmap.values()).join('')"),'一丁丂');
  assert.equal(c.run('cmap.has(0x10000)'),false);
  assert.throws(()=>c.run("parseToUnicode('beginbfrange <0004><0005><4E03> endbfrange',cmap,budget)"),/字符映射过多/);
  assert.equal(c.run('cmap.size'),3);
});
test('document inflation accepts normal content and stops at the configured decoded budget',async()=>{
  const c=app();
  const sample=Buffer.from('正常文档的测试文本');
  const zlib=require('node:zlib');
  Object.assign(c,{Blob,DecompressionStream,zipSample:zlib.deflateRawSync(sample),pdfSample:zlib.deflateSync(sample)});
  for(const [input,format] of [['zipSample','deflate-raw'],['pdfSample','deflate']]){
    const result=await c.run(`inflateImport(${input},'${format}',${sample.length})`);
    assert.deepEqual(Buffer.from(result),sample);
    await assert.rejects(c.run(`inflateImport(${input},'${format}',${sample.length-1})`),/内容太大/);
  }
});
module.exports={app};
test('storage failure rolls back all written keys',()=>{const c=app();c.run(`localStorage.setItem(LS.bank,'old');localStorage.setItem(LS.progress,'progress');const original=localStorage.setItem;let fail=true;localStorage.setItem=(k,v)=>{if(k===LS.progress&&fail){fail=false;throw Error('quota');}original(k,v);}`);assert.throws(()=>c.run(`commitStorage({[LS.bank]:{new:true},[LS.progress]:{v:2}},'test')`),/quota/);assert.equal(c.run('localStorage.getItem(LS.bank)'),'old');assert.equal(c.run('localStorage.getItem(LS.progress)'),'progress')});
test('journal recovers an interrupted import',()=>{const c=app();c.run(`localStorage.setItem(LS.bank,'partial');localStorage.setItem('e118.transaction.v2',JSON.stringify({[LS.bank]:'old'}));recoverTransaction()`);assert.equal(c.run('localStorage.getItem(LS.bank)'),'old')});
test('SRS state and first records roundtrip without loss',()=>{const c=app();c.run(`PH=sanitizeProgress({});const a=addAttempt('X','recall','原话',{g:2,pct:100});rateAttempt(a.id,3);`);assert.equal(c.run('stableJSON(sanitizeProgress(PH).learning)'),c.run('stableJSON(PH.learning)'))});
test('future versions and corrupt schedules rejected',()=>{const c=app();assert.throws(()=>c.run('sanitizeProgress({v:3})'),/升级/);assert.throws(()=>c.run(`sanitizeLearning({attempts:[],schedule:{'X|recall':{due:'invalid'}}})`),/日期/) });
function cloudFixture(){
  const c=app();
  c.run(`
    renderCloudBits=()=>{};CLOUD.ready=true;CLOUD.user={id:'synthetic'};PH=sanitizeProgress({});
    globalThis.calls=[];globalThis.remoteRow=null;
    globalThis.readProgress=async()=>({data:remoteRow,error:null});
    globalThis.writeProgress=async()=>({data:{updated_at:'2026-11-14T00:00:00Z'},error:null});
    cloudClient={
      auth:{getSession:async()=>({data:{user:CLOUD.user,accessToken:'token-'+CLOUD.user.id}})},
      database:{
        from:()=>({select:()=>({eq:(key,id)=>({setHeader:(name,token)=>({maybeSingle:()=>readProgress(id,name,token)})})})}),
        rpc:(name,args)=>({setHeader:(header,token)=>{calls.push({name,args,header,token});return writeProgress(name,args);}})
      }
    };
  `);
  return c;
}
test('cloud payload excludes first answers until explicit opt in',()=>{const c=cloudFixture();c.run(`addAttempt('X','recall','仅本机',{g:0,pct:0})`);assert.equal(c.run(`'learning' in cloudPayload()`),false);c.run(`saveJSON(cloudMetaKey(),{includeLearning:true})`);assert.equal(c.run('cloudPayload().learning.attempts[0].text'),'仅本机')});
test('an old allowlist response cannot grant access after an account change',async()=>{
  const c=cloudFixture();
  const old=c.run(`
    cloudClient.database.from=()=>({select:()=>({eq:(key,id)=>({maybeSingle:()=>
      id==='synthetic'?new Promise(resolve=>globalThis.resolveOld=resolve):Promise.resolve({data:null})
    })})});
    qaCheckAllowlist();
  `);
  c.run(`QA.result={answer:'旧会话'};cloudSetUser({id:'next'});`);
  assert.equal(c.run('QA.result'),null);
  assert.equal((await c.run('qaCheckAllowlist()')).allowed,false);
  c.run('resolveOld({data:{enabled:true}})');
  assert.equal((await old).allowed,false);
  assert.equal(c.run('QA_AUTH.userId'),'next');
  assert.equal(c.run('QA_AUTH.allowed'),false);
});
test('first cloud upload uses CAS RPC with null expected version',async()=>{const c=cloudFixture();assert.equal(await c.run('cloudSync()'),true);assert.equal(c.run('calls[0].name'),'e118_save_progress_v2');assert.equal(c.run('calls[0].args.p_expected_at'),null)});
test('progress recorded during an upload is queued for a later CAS using the acknowledged timestamp',async()=>{
  const c=cloudFixture();
  c.run(`
    let timers=[];
    setTimeout=fn=>(timers.push(fn),fn);clearTimeout=fn=>{timers=timers.filter(t=>t!==fn);};
    let beginWrite, finishWrite;
    const didStart=new Promise(resolve=>beginWrite=resolve);
    writeProgress=async(name,args)=>{
      if(calls.length===1){beginWrite();await new Promise(resolve=>finishWrite=resolve);}
      remoteRow={updated_at:'v'+calls.length,data:args.p_data};
      return {data:remoteRow,error:null};
    };
  `);
  const first=c.run('cloudSync()');
  await c.run('didStart');
  c.run("PH.cards.X={a:1,c:0,g:0,t:5};cloudTouch();finishWrite()");
  assert.equal(await first,true);
  assert.equal(c.run('timers.length'),1);
  assert.equal(await c.run('timers.shift()()'),true);
  assert.equal(c.run('calls.length'),2);
  assert.equal(c.run('calls[1].args.p_expected_at'),'v1');
  assert.equal(c.run('calls[1].args.p_data.cards.X.a'),1);
  assert.equal(c.run('CLOUD.pending'),0);
});
test('a queued edit does not automatically retry a server conflict',async()=>{
  const c=cloudFixture();
  c.run(`
    let timers=[];setTimeout=fn=>(timers.push(fn),fn);clearTimeout=()=>{};
    let beginWrite, finishWrite;
    const didStart=new Promise(resolve=>beginWrite=resolve);
    writeProgress=async()=>{beginWrite();return new Promise(resolve=>finishWrite=resolve);};
  `);
  const first=c.run('cloudSync()');
  await c.run('didStart');
  c.run("PH.cards.X={a:1,c:0,g:0,t:5};cloudTouch();finishWrite({error:{message:'Conflict: stale remote'}})");
  assert.equal(await first,false);
  assert.equal(c.run('timers.length'),0);
  assert.equal(c.run('CLOUD.pending'),1);
});
test('changing accounts clears automatic sync queued for the previous account',async()=>{
  const c=cloudFixture();
  c.run(`
    let timers=[];setTimeout=fn=>(timers.push(fn),fn);clearTimeout=()=>{};
    let beginWrite, finishWrite;
    const didStart=new Promise(resolve=>beginWrite=resolve);
    writeProgress=async()=>{beginWrite();return new Promise(resolve=>finishWrite=resolve);};
  `);
  const first=c.run('cloudSync()');
  await c.run('didStart');
  c.run("PH.cards.X={a:1,c:0,g:0,t:5};cloudTouch();cloudSetUser({id:'next'});finishWrite({data:{updated_at:'v1'}})");
  assert.equal(await first,false);
  assert.equal(c.run('timers.length'),0);
  assert.equal(c.run('CLOUD.status'),'idle');
  assert.equal(c.run('CLOUD.pending'),0);
});
test('divergent remote blocks automatic upload and preserves local',async()=>{const c=cloudFixture();c.run(`remoteRow={updated_at:'2026-01-01Z',data:{cards:{X:{a:1,c:1,g:2,t:1}}}};`);assert.equal(await c.run('cloudSync()'),false);assert.equal(c.run('calls.length'),0);assert.equal(c.run('CLOUD.status'),'conflict');assert.equal(c.run('Object.keys(PH.cards).length'),0)});
test('server conflict leaves local intact and never marks synced',async()=>{const c=cloudFixture();c.run(`writeProgress=async()=>({error:{message:'Conflict: stale remote'}})`);assert.equal(await c.run('cloudSync()'),false);assert.equal(c.run('CLOUD.status'),'error');assert.equal(c.run('CLOUD.lastAt'),0)});
test('local changes while reading remote abort the write',async()=>{const c=cloudFixture();c.run(`readProgress=async()=>{PH.cards.X={a:1,c:0,g:0,t:1};return {data:null,error:null};}`);assert.equal(await c.run('cloudSync()'),false);assert.equal(c.run('calls.length'),0)});
test('taking remote in the same account retains local-only answers and creates rollback',async()=>{const c=cloudFixture();c.run(`saveJSON(CLOUD_OWNER_STORAGE,CLOUD.user.id);addAttempt('X','recall','仅本机',{g:0,pct:0});remoteRow={updated_at:'2026-01-01T00:00:00Z',data:{cards:{X:{a:1,c:1,g:2,t:1}}}};`);assert.equal(await c.run(`cloudSync('remote')`),true);assert.equal(c.run('PH.learning.attempts[0].text'),'仅本机');assert.equal(c.run('PH.cards.X.c'),1);assert(c.run(`localStorage.getItem('e118.rollback.v2')`))});
test('disabling learning sync preserves already-synced cloud learning',async()=>{const c=cloudFixture();c.run(`remoteRow={updated_at:'2026-01-01T00:00:00Z',data:{cards:{},learning:emptyLearning()}};remoteRow.data.learning.attempts.push({id:'a',itemId:'X',kind:'recall',text:'此前明确同步',at:1,g:0,pct:0,corrections:[]});PH.cards.X={a:1,c:0,g:0,t:2};`);assert.equal(await c.run(`cloudSync('local')`),true);assert.equal(c.run('calls[0].args.p_data.learning.attempts[0].text'),'此前明确同步')});
test('shared browser requires a choice when signing into the next account with no cloud record',async()=>{
  const c=cloudFixture();
  c.run(`
    PH=sanitizeProgress({cards:{X:{a:1,c:0,g:0,t:1}}});
    addAttempt('X','recall','上一个账号未同步的答案',{g:0,pct:0});
    saveJSON(LS.progress,PH);
  `);
  assert.equal(await c.run("cloudSync('local')"),true);
  c.run(`cloudSetUser(null);cloudSetUser({id:'next'});`);
  assert.equal(await c.run('cloudSync()'),false);
  assert.equal(c.run('CLOUD.handoff'),true);
  assert.equal(c.run('calls.length'),1);
  assert.equal(await c.run("cloudSync('remote')"),true);
  assert.equal(c.run('calls.length'),1);
  assert.equal(c.run('PH.learning.attempts.length'),0);
  assert.equal(c.run('Object.keys(PH.cards).length'),0);
  assert.equal(c.run("JSON.parse(JSON.parse(localStorage.getItem('e118.rollback.v2')).snapshot[LS.progress]).learning.attempts[0].text"),'上一个账号未同步的答案');
  assert.equal(c.run('loadJSON(CLOUD_OWNER_STORAGE)'), 'next');
  c.run(`
    globalThis.confirm=()=>true;globalThis.applyTheme=()=>{};globalThis.toast=()=>{};globalThis.render=()=>{};
    learningAction({dataset:{act:'rollback'}});
  `);
  assert.equal(c.run('PH.learning.attempts[0].text'),'上一个账号未同步的答案');
  assert.equal(c.run('loadJSON(CLOUD_OWNER_STORAGE)'), 'synthetic');
  assert.equal(await c.run('cloudSync()'),false);
  assert.equal(c.run('CLOUD.handoff'),true);
  assert.equal(c.run('calls.length'),1);
});
test('restoring an external full backup requires confirmation before sending its records',async()=>{
  const c=cloudFixture();
  assert.equal(await c.run('cloudSync()'),true);
  c.run(`
    globalThis.sanitizeSettings=s=>s;
    restoreBackup({progress:{cards:{}}});
  `);
  assert.equal(c.run('loadJSON(CLOUD_OWNER_STORAGE)'),false);
  assert.equal(await c.run('cloudSync()'),false);
  assert.equal(c.run('CLOUD.handoff'),true);
  assert.equal(c.run('calls.length'),1);
});
test('known legacy sync proceeds while unbound local progress requires explicit confirmation',async()=>{
  const c=cloudFixture();
  c.run(`PH=sanitizeProgress({cards:{X:{a:1,c:0,g:0,t:1}}});`);
  assert.equal(await c.run('cloudSync()'),false);
  assert.equal(c.run('calls.length'),0);
  await c.run(`cloudHash(cloudPayload()).then(baseHash=>saveJSON(cloudMetaKey(),{baseHash}));`);
  assert.equal(await c.run('cloudSync()'),true);
  assert.equal(c.run('calls[0].token'),'Bearer token-synthetic');
});
test('pending sync discards responses after leaving and re-entering the same account',async()=>{
  const c=cloudFixture();
  c.run(`
    let start, finishRead; const readStarted=new Promise(resolve=>start=resolve);
    readProgress=async()=>{start();return new Promise(resolve=>finishRead=resolve);};
  `);
  const first=c.run('cloudSync()');
  await c.run('readStarted');
  c.run(`cloudSetUser({id:'next'});cloudSetUser({id:'synthetic'});finishRead({data:null});`);
  assert.equal(await first,false);
  assert.equal(c.run('calls.length'),0);
  assert.equal(c.run('CLOUD.status'),'idle');
});
test('a shared SDK session changed in another tab cannot send progress under its new token',async()=>{
  const c=cloudFixture();
  c.run(`
    readProgress=async(id,header,token)=>{
      globalThis.calledRead={id,header,token};
      cloudClient.auth.getSession=async()=>({data:{user:{id:'next'},accessToken:'new-token'}});
      return {data:null,error:null};
    };
  `);
  assert.equal(await c.run('cloudSync()'),false);
  assert.equal(c.run('calledRead.id'),'synthetic');
  assert.equal(c.run('calledRead.header'),'Authorization');
  assert.equal(c.run('calledRead.token'),'Bearer token-synthetic');
  assert.equal(c.run('calls.length'),0);
});
test('a stale tab cannot replace a newer snapshot that another tab already synced',async()=>{
  const c=cloudFixture();
  await c.run(`
    saveJSON(CLOUD_OWNER_STORAGE,CLOUD.user.id);
    PH=sanitizeProgress({cards:{X:{a:1,c:0,g:0,t:1}}});
    remoteRow={updated_at:'v2',data:sanitizeProgress({cards:{X:{a:2,c:1,g:2,t:2}}})};
    saveJSON(LS.progress,remoteRow.data);
    cloudHash(normalizedCloud(remoteRow.data)).then(baseHash=>saveJSON(cloudMetaKey(),{baseHash}));
  `);
  assert.equal(await c.run('cloudSync()'),false);
  assert.equal(c.run('calls.length'),0);
  assert.match(c.run('CLOUD.error'),/另一个标签页/);
  assert.equal(c.run('PH.cards.X.a'),1);
  assert.equal(c.run('loadJSON(LS.progress).cards.X.a'),2);
});
test('all 18 foundation questions have complete per-option teaching',()=>{const c=app();assert.equal(c.run('QUICK_BASE.map(validateQuickQuestion).length'),18);assert(c.run(`Object.keys(QUICK_TOPICS).every(t=>Object.keys(QUICK_KINDS).every(k=>QUICK_BASE.filter(q=>q.topic===t&&q.kind===k).length===2))`))});
test('mixed unseen selection balances available kinds without duplicates',()=>{const c=app();assert(c.run(`Array.from({length:20}).every(()=>{const p=quickPool(),ids=quickPlan(p);return ids.length===6&&new Set(ids).size===6&&Object.keys(QUICK_KINDS).every(k=>ids.filter(id=>p.find(q=>q.id===id).kind===k).length===2);})`))});
test('quiz filters honor selected topic and kind',()=>{const c=app();assert(c.run(`const pool=quickPool();quickPlan(pool,'privacy','judge').every(id=>{const q=pool.find(q=>q.id===id);return q.topic==='privacy'&&q.kind==='judge';})`))});
test('multi choice needs exact set; omission, extras and duplicate picks fail',()=>{const c=app();assert(c.run(`const q=QUICK_BASE.find(q=>q.kind==='multi');quickCorrect(q,[...q.correct].reverse())&&!quickCorrect(q,q.correct.slice(1))&&!quickCorrect(q,q.options.map(o=>o.id))&&!quickCorrect(q,[...q.correct,q.correct[0]])`))});
test('quiz first submission is immutable and does not touch PH',()=>{const c=app();c.run(`const before=JSON.stringify(PH);quickStart(['F01']);quickState.selected=['A'];quickSubmit();quickState.selected=['B'];quickSubmit();`);assert.equal(c.run('quickState.answers[0].picks[0]'),'A');assert.equal(c.run('JSON.stringify(PH)===before'),true)});
test('quiz resume preserves first picks and rejects stale question content',()=>{const c=app();c.run(`quickStart(['F01']);quickState.selected=['B'];quickSubmit();`);assert.equal(c.run('quickSanitizeSession(quickState).answers[0].picks[0]'),'B');assert.throws(()=>c.run(`quickSanitizeSession({...quickState,purpose:'reference'})`),/练习方式/);assert.throws(()=>c.run(`quickSanitizeSession({...quickState,purpose:'invalid'})`),/练习方式/);assert.throws(()=>c.run(`quickState.signatures[0]='old';quickSanitizeSession(quickState)`),/更新/)});
test('quiz storage failure retains current in-memory session',()=>{const c=app();c.run(`quickStart(['F01']);sessionStorage.setItem=()=>{throw Error('quota')};quickState.selected=['A'];quickSubmit()`);assert.equal(c.run('quickState.answers.length'),1);assert(c.run('quickNotice.includes("暂存失败")'))});
test('quick questions require complete answers and explanations',()=>{const c=app();assert.throws(()=>c.run(`validateQuickQuestion({...QUICK_BASE[0],correct:['Z']})`),/答案/);assert.throws(()=>c.run(`validateQuickQuestion({...QUICK_BASE[0],steps:[]})`),/步骤/);assert.throws(()=>c.run(`validateQuickQuestion({...QUICK_BASE[0],options:QUICK_BASE[0].options.map(o=>({...o,reason:''}))})`),/选项/)});
test('local curated teaching roundtrips and content changes require review',()=>{const c=app();c.run(`const original=validateBank(DEFAULT_BANK,'fixture');const item=original.items[0];item.plainGuide={sourceText:itemSourceText(item),summary:'先问清，再按原文核对。'};item.quickQuiz={sourceText:itemSourceText(item),questions:[QUICK_BASE[0]]};globalThis.curated=validateBank(original,'fixture');`);assert.equal(c.run('curated.items[0].quickQuiz.questions.length'),1);assert.equal(c.run('curated.items[0].plainGuide.summary'),'先问清，再按原文核对。');assert.throws(()=>c.run(`curated.items[0].answer[0].text+='条件已变化';validateBank(curated,'fixture')`),/原文已变化/)});
test('highlighting handles numeric/boundary classes without keywords and caps emphasis',()=>{const c=app();assert(c.run(`rich('期限20分钟',{keywords:[]}).includes('class="hl-num"')`));assert(c.run(`rich('必须核对授权',{keywords:[]}).includes('class="hl-emph"')`));assert(c.run(`(rich('ABC DEF GHI JKL MNO PQR STU VWX',{keywords:[]}).match(/<b /g)||[]).length<=6`))});
test('highlighting escapes markup, quotes and regex metacharacters',()=>{const c=app();const result=c.run(`rich('<img src=x onerror="x"> A&B &lt; 必须核对',{keywords:['A&B','[x]']})`);assert(!result.includes('<img'));assert(result.includes('&lt;'));assert(!result.includes('<script'))});
test('plain-language changes preserve numbers, negation and condition markers',()=>{const c=app();const source='未经前置审批不得调阅，仅限20分钟，除非获准。';const output=c.run(`plainText(${JSON.stringify(source)})`);assert(output.includes('未经'));assert(output.includes('不得'));assert(output.includes('仅限20分钟'));assert(output.includes('除非'))});
test('authored question ids remain distinct across item/id separators',()=>{const c=app();c.run(`const base={question:'合成题',answer:[{text:'合成答'}],steps:[],special:[],topic:'test'};const x={...base,id:'A-B',title:'一'},y={...base,id:'A',title:'二'};x.quickQuiz={sourceText:itemSourceText(x),questions:[{...QUICK_BASE[0],id:'C'}]};y.quickQuiz={sourceText:itemSourceText(y),questions:[{...QUICK_BASE[0],id:'B-C'}]};BANK={topics:[{id:'test',name:'测试'}],items:[x,y]};`);assert(c.run(`const ids=quickPool().filter(q=>q.originItemId).map(q=>q.id);new Set(ids).size===2`))});
test('automatic rounds exhaust unseen questions before repeating',()=>{const c=app();c.run(`globalThis.drawn=[];for(let round=0;round<3;round++){const pool=quickPool(),ids=quickPlan(pool);drawn.push(...ids);for(const id of ids){const q=pool.find(q=>q.id===id);quickRecord(q,q.correct,1000+round);}}`);assert.equal(c.run('drawn.length'),18);assert.equal(c.run('new Set(drawn).size'),18)});
test('rotation persists across reload and stores metadata without question text',()=>{const c=app();c.run(`const q=quickPool()[0];quickRecord(q,q.correct,12345);quickHistoryCache=null;`);assert.equal(c.run('quickRotationStats(quickPool()).seen'),1);assert(c.run(`!localStorage.getItem(QUICK_HISTORY_STORAGE).includes(QUICK_BASE[0].question)`))});
test('when exhausted oldest-first rotation and bounded due-wrong priority apply',()=>{const c=app();c.run(`const pool=quickPool();pool.forEach((q,i)=>quickRecord(q,q.correct,1000+i));globalThis.plan=quickPlan(pool,'all','all',2000);`);assert.equal(c.run('new Set(plan.slice(0,6)).size'),6);assert(c.run(`plan.every(id=>quickSeen(quickPool().find(q=>q.id===id)).last<=1005)`));c.run(`quickPool().slice(-3).forEach(q=>quickRecord(q,[],1100));globalThis.wrongPlan=quickPlan(quickPool(),'all','all',86402000);`);assert.equal(c.run(`wrongPlan.slice(0,2).filter(id=>!quickSeen(quickPool().find(q=>q.id===id)).correct).length`),2)});
test('content revision resets only the revised question seen status',()=>{const c=app();assert(c.run(`const q=quickPool()[0];quickRecord(q,q.correct,100);quickSeen({...q,question:q.question+'更新'})===null&&!!quickSeen(q)`))});
test('reset rotation preserves primary progress and temporary practice answers',()=>{const c=app();c.run(`globalThis.before=JSON.stringify(PH);quickStart(['F01']);quickState.selected=['B'];quickSubmit();quickResetHistory(false)`);assert.equal(c.run('quickRotationStats(quickPool()).seen'),0);assert.equal(c.run('JSON.stringify(PH)===before'),true);assert.equal(c.run('quickState.answers.length'),1)});
test('full backup restores rotation and does not duplicate the embedded bank in local storage',()=>{
  const c=app();
  c.run(`
    globalThis.sanitizeSettings=options=>options;
    const q=quickPool()[0];
    quickRecord(q,q.correct,1000);
    const backup=JSON.parse(JSON.stringify(fullBackup()));
    quickResetHistory(false);
    const set=localStorage.setItem;
    localStorage.setItem=(key,value)=>{if(key===LS.bank)throw Error('quota');set(key,value);};
    restoreBackup(backup);
  `);
  assert.equal(c.run('quickSeen(q).last'),1000);
  assert.equal(c.run('localStorage.getItem(LS.bank)'),null);
  c.run('restoreBackup({progress:PH})');
  assert.equal(c.run('quickSeen(q).last'),1000);
});
test('undoing a bank replacement restores the default bank and the former rotation records',()=>{
  const c=app();
  c.run(`
    globalThis.confirm=()=>true;globalThis.applyTheme=()=>{};globalThis.render=()=>{};toast=()=>{};
    const q=quickPool()[0];quickRecord(q,q.correct,1000);
    applyBank({items:[{id:'SYN-060',question:'外部题目',answer:[{text:'示例'}]}]},'test');
    quickResetHistory(false);
    learningAction({dataset:{act:'rollback'}});
  `);
  assert.equal(c.run('BANK.items.length'),8);
  assert.equal(c.run('localStorage.getItem(LS.bank)'),null);
  assert.equal(c.run('quickSeen(q).last'),1000);
});
test('source coverage excludes foundation exercises and unmapped authored questions',()=>{const c=app();assert.equal(c.run('quickCoverage().withQuestions'),0);assert(c.run('quickCoverage().points>0'));assert.equal(c.run('quickCoverage().mapped'),0)});
test('source mappings reject invented point ids',()=>{const c=app();assert.throws(()=>c.run(`const item=validateBank(DEFAULT_BANK).items[0];validateItemQuick({sourceText:itemSourceText(item),questions:[{...QUICK_BASE[0],pointIds:['answer:99999']}]},item)`),/不存在/)});
test('stored original bank inherits new embedded questions only for identical source',()=>{const c=app();c.run(`globalThis.original=structuredClone(DEFAULT_BANK.items[0]);const item=DEFAULT_BANK.items[0];item.quickQuiz={sourceText:itemSourceText(item),questions:[{...QUICK_BASE[0],id:'SYNQ',pointIds:['answer:0']}]};BANK={...DEFAULT_BANK,items:[original]};`);assert.equal(c.run('quickCoverage().withQuestions'),1);assert.equal(c.run('quickCoverage().mapped'),1);c.run(`BANK.items[0].answer[0].text+='已变'`);assert.equal(c.run('quickCoverage().withQuestions'),0)});
test('rotation failure is explicit but current round still submits',()=>{const c=app();c.run(`quickStart(['F01']);localStorage.setItem=()=>{throw Error('quota')};quickState.selected=['B'];quickSubmit()`);assert.equal(c.run('quickState.answers.length'),1);assert(c.run('quickRotationNotice.includes("未能保存")'))});
test('rotation fingerprints ignore object field ordering',()=>{const c=app();assert(c.run(`const q=quickPool()[0];quickRecord(q,q.correct,100);!!quickSeen(Object.fromEntries(Object.entries(q).reverse()))`))});
test('last partial unseen round does not fill remaining slots with repeats',()=>{const c=app();assert(c.run(`const pool=quickPool();pool.slice(0,-1).forEach(q=>quickRecord(q,q.correct,100));const ids=quickPlan(pool);ids.length===1&&ids[0]===pool.at(-1).id`))});
test('local authored pack does not mask matching newly embedded source questions',()=>{const c=app();c.run(`const item=DEFAULT_BANK.items[0];const local=structuredClone(item);const sig=itemSourceText(item);item.quickQuiz={sourceText:sig,questions:[{...QUICK_BASE[0],id:'EMBED',pointIds:['answer:0']}]};local.quickQuiz={sourceText:sig,questions:[{...QUICK_BASE[1],id:'LOCAL',pointIds:['answer:1']}]};BANK={...DEFAULT_BANK,items:[local]};`);assert.equal(c.run('quickCoverage().rows[0].questions'),2);assert.equal(c.run('quickCoverage().mapped'),2)});
test('default white-language pool excludes all mechanical source-memory questions',()=>{const c=app();c.run(`const item=DEFAULT_BANK.items[0];item.quickQuiz={sourceText:itemSourceText(item),questions:[{...QUICK_BASE[0],id:'OLD',mode:'source_memory',reviewed:false}]};BANK=DEFAULT_BANK`);assert(c.run(`quickPurposePool(quickPool()).every(q=>q.mode!=='source_memory')`));assert.equal(c.run(`quickPurposePool(quickPool(),'reference').length`),1)});
test('only explicitly reviewed natural business questions enter default practice',()=>{const c=app();assert(c.run(`const q={...QUICK_BASE[0],originItemId:'SYN'};quickPracticeReady(q)&&!quickPracticeReady({...q,reviewed:false})&&!quickPracticeReady({...q,question:'操作步骤第2条，空缺处原文是什么？'})`))});
test('focus or context cannot give away a single-choice answer',()=>{const c=app();assert(c.run(`const q={...QUICK_BASE[0],originItemId:'SYN'};const answer=q.options.find(o=>q.correct.includes(o.id)).text;quickLanguageIssues({...q,context:answer}).length>0`))});

test('quick rotation writes include answers newly recorded by another tab',()=>{
  const a=app(),b=app(); b.localStorage=a.localStorage;
  a.run('quickHistory()'); b.run('quickHistory()');
  a.run('const first=quickPool()[0];quickRecord(first,first.correct,1000)');
  b.run('const second=quickPool()[1];quickRecord(second,second.correct,2000)');
  assert.equal(b.run('quickRotationStats(quickPool()).seen'),2);
  assert.equal(a.run('Object.keys(fullBackup().quickHistory.records).length'),2);
});

test('single-character references earn credit only for an exact normalized answer',()=>{
  const c=app();
  assert.equal(c.run(`scoreItem({answer:[{text:'否。'}]},'否').pct`),100);
  assert.equal(c.run(`scoreItem({answer:[{text:'否'}]},'不应否定').pct`),0);
  assert.equal(c.run(`scoreItem({answer:[{text:'是'}]},'。').pct`),0);
  assert.equal(c.run(`scoreItem({answer:[{text:'。'}]},'。').pct`),0);
});

test('quick rotation preserves unreadable records until an explicit reset',()=>{
  const c=app();
  c.run(`localStorage.setItem(QUICK_HISTORY_STORAGE,'bad-json')`);
  assert.equal(c.run('const q=quickPool()[0];quickRecord(q,q.correct)'),false);
  assert.equal(c.run('localStorage.getItem(QUICK_HISTORY_STORAGE)'),'bad-json');
  assert(c.run('quickRotationNotice.includes("保留")'));
  assert.equal(c.run('fullBackup().quickHistoryRepair'),'bad-json');
  assert.equal(c.run('Object.hasOwn(fullBackup(),"quickHistory")'),false);
  c.run('quickResetHistory(false)');
  assert.equal(c.run('quickRecord(q,q.correct)'),true);
});

test('reloaded quick practice retains the topic and type of its round',()=>{
  const c=app();
  c.run(`
    const first=quickPool()[0];
    quickFilters={topic:first.topic,kind:first.kind,purpose:'practice'};
    quickStart();
    quickFilters={topic:'all',kind:'all',purpose:'practice'};
    globalThis.restored=quickRestore();
  `);
  assert.equal(c.run('restored.topic'),c.run('first.topic'));
  assert.equal(c.run('restored.kind'),c.run('first.kind'));
});

test('QA highlights rule headings, conditions, actions and key figures', () => {
  const c = app();
  const answer = '登记流程：须核验学生身份，完成未带卡登记后方可放行。\n收费规则（每学期独立统计）：前 6 次免费；第 10 次每次 50 元并下发警告信。23:00。';
  const html = c.run('qaRich(' + JSON.stringify(answer) + ', [])');
  for (const heading of ['登记流程', '收费规则']) assert(html.includes('<b class="qa-hl">' + heading + '</b>'));
  for (const key of ['核验学生身份', '完成未带卡登记', '方可放行', '每学期独立统计', '免费', '下发警告信'])
    assert(html.includes('<b class="qa-key">' + key + '</b>'));
  for (const value of ['6 次', '10 次', '50 元', '23:00'])
    assert(html.includes('<b class="qa-num">' + value + '</b>'));
  assert.equal(html.replace(/<\/?b(?: class="[^"]+")?>/g, ''), answer);
});
