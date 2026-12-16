// Compare the same generated procedure queries and existing authored phrasings locally.
const fs=require('node:fs');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,args:['--no-sandbox']});
 try {
  const args=process.argv.slice(2);
  const paths=args.filter(arg=>arg!=='--strict' && arg!=='--summary');
  if(!paths.length) throw new Error('Usage: node tools/audit_procedure_coverage.cjs [--strict] index.html');
  let last;
  for(const file of paths){
   const page=await browser.newPage();
   const body=fs.readFileSync(file);
   const url='http://127.0.0.1/index.html';
   await page.route('**/*',r=>r.request().url()===url?r.fulfill({body,contentType:'text/html;charset=utf-8'}):r.abort());
   await page.goto(url);
   await page.waitForSelector('[data-act="gotoPractice"]');
   const out=await page.evaluate(()=>{
    function evaluate(q){
     const e=qaEvidence(q);const d=qaDecide(q,e);
     return {state:d.state,answer:!!d.answer,cited:d.citations||[],hits:e.map(qaEvidenceKey)};
    }
    function summarize(rows){
     return rows.reduce((o,r)=>(o[r.reason]=(o[r.reason]||0)+1,o),{});
    }
    const steps=BANK.items.filter(i=>i.steps.length).map(i=>{
     const r=evaluate(i.title+'的完整操作步骤是什么？');
     const all=i.steps.every((_,j)=>r.cited.includes(i.id+'/steps:'+j));
     const same=r.hits.some(h=>h.startsWith(i.id+'/'));
     return {id:i.id,reason:all&&r.answer?'complete':!same?'entryMiss':!r.answer?'rightEntryNoAnswer':'incompleteSteps'};
    });
    const aliases=BANK.items.flatMap(i=>i.phrasings.map(q=>{
     const r=evaluate(q);
     const same=r.hits.some(h=>h.startsWith(i.id+'/'));
     const shared=(buildIndex().phraseOwners.get(searchPhraseKey(q))?.size||0)>1;
     const reason=shared?'shared':same&&!r.answer?(r.state==='grounded'?'modelOrReference':'rightEntryNeed'):r.answer?'localAnswer':'other';
     return {id:i.id,reason};
    }));
    return {stepCount:steps.length,stepStats:summarize(steps),stepRows:steps,aliasCount:aliases.length,aliasStats:summarize(aliases),
      screenshot:['AED如何使用？','AED使用时有什么讲究吗？'].map(evaluate)};
   });
   last=out;
   console.log(JSON.stringify(args.includes('--summary')
     ? {stepCount:out.stepCount,stepStats:out.stepStats,aliasCount:out.aliasCount,aliasStats:out.aliasStats}
     : out));
   await page.close();
  }
  if(args.includes('--strict') && ((last.stepStats.complete||0)!==last.stepCount || last.screenshot.some(result=>!result.answer))) {
   throw new Error('Procedure coverage check failed');
  }
 } finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
