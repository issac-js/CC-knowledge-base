const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
(async()=>{const stage=fs.mkdtempSync(path.join(os.tmpdir(),'cc-safe-update-')),results=[],ok=x=>results.push(x);let browser,server;
try{
 for(const f of ['src','tools'])fs.cpSync(f,path.join(stage,f),{recursive:true});fs.copyFileSync('build.py',path.join(stage,'build.py'));fs.mkdirSync(path.join(stage,'build'));fs.copyFileSync('build/data.sample.json',path.join(stage,'build/data.sample.json'));
 const build=()=>{execFileSync('python',['build.py','--compress'],{cwd:stage,stdio:'pipe'});return {html:fs.readFileSync(path.join(stage,'dist/index.html')),meta:JSON.parse(fs.readFileSync(path.join(stage,'dist/version.json'),'utf8'))};};
 const base=build();const learning=path.join(stage,'src/app.learning.js');const lv=fs.readFileSync(learning,'utf8');const cur=lv.match(/const APP_VERSION = '([^']+)'/)[1];const alt=cur.replace(/\d$/,digit=>String((Number(digit)+1)%10));assert.equal(alt.length,cur.length,'test version must stay same length');assert(/^\d+\.\d+\.\d+$/.test(alt),'test version must remain valid semver');fs.writeFileSync(learning,lv.replace("const APP_VERSION = '"+cur+"'","const APP_VERSION = '"+alt+"'"));const next=build();assert.equal(base.html.length,next.html.length);assert.notEqual(base.meta.buildId,next.meta.buildId);
 const quickFile=path.join(stage,'src/app.quick-data.js');const quickSource=fs.readFileSync(quickFile,'utf8');assert(quickSource.includes('我认识里面的人'));fs.writeFileSync(quickFile,quickSource.replace('我认识里面的人','我认识来访对象'));const changedQuestion=build();
 let artifact=base,manifest=base.meta,mode='json',gate=null,requests=[];
 server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://local');requests.push({method:req.method,url:url.toString()});
  if(url.pathname==='/favicon.ico'){res.writeHead(204);return res.end();}
  if(url.pathname==='/version.json'){
   if(gate)await gate.promise;
   if(url.searchParams.get('sharecode')!=='synthetic'){res.writeHead(403);return res.end();}
   if(mode==='error'){res.writeHead(503);return res.end();}
   if(mode==='html'){res.setHeader('Content-Type','text/html');return res.end(base.html);}
   res.setHeader('Content-Type','application/json');const body=mode==='bad'?'bad-json':mode==='oversize'?'x'.repeat(20000):JSON.stringify(manifest);
   res.write(body);return res.end(); // deliberately omit Content-Length
  }
  res.setHeader('Content-Type','text/html;charset=utf-8');res.setHeader('Content-Length',artifact.html.length);res.end(artifact.html);
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`;
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
 const active=[];
 async function fresh(){artifact=base;manifest=base.meta;mode='json';gate=null;requests=[];const c=await browser.newContext({viewport:{width:390,height:844}});active.push(c);await c.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));await p.clock.install({time:new Date('2026-11-19T04:00:00Z')});await p.goto(origin+'/?sharecode=synthetic');await p.waitForFunction(()=>typeof APP_VERSION!=='undefined'&&BANK?.items?.length===8&&typeof checkAppUpdate==='function');await p.locator('[data-act="gotoPractice"]').first().waitFor();return {c,p,errors};}
 async function discover(p){artifact=next;manifest=next.meta;await p.evaluate(()=>{UPDATE_STATE.last=0;return checkAppUpdate();});await p.locator('#updateNow').waitFor();}
 async function main(p){await p.evaluate(()=>startSession([BANK.items[0].id]));await p.locator('#answerBox').waitFor();}
 async function navigate(p){await Promise.all([p.waitForURL(u=>u.searchParams.get('v')===manifest.buildId),p.click('#updateNow')]);await p.waitForFunction(()=>BUILD_ID===new URL(location.href).searchParams.get('v'));}
 let {c,p,errors}=await fresh();await p.evaluate(()=>checkAppUpdate());assert.equal(await p.locator('#updateBar').count(),0);const firstRequests=requests.filter(r=>r.url.includes('/version.json')).length;await p.evaluate(()=>checkAppUpdate());assert.equal(requests.filter(r=>r.url.includes('/version.json')).length,firstRequests);ok('unchanged manifest causes no prompt; checks are throttled');
 const initial=p.url();await discover(p);assert.equal(p.url(),initial);assert.equal(base.html.length,next.html.length);assert(requests.filter(r=>r.url.includes('/version.json')).every(r=>new URL(r.url).searchParams.get('sharecode')==='synthetic'));assert(requests.every(r=>r.method!=='HEAD'));ok('same-size new build is detected through query-preserving JSON, without HEAD or forced refresh');
 await main(p);const before=await p.evaluate(()=>JSON.stringify(PH));await p.fill('#answerBox','Draft before the delayed main autosave.');await navigate(p);assert.equal(await p.inputValue('#answerBox'),'Draft before the delayed main autosave.');assert.equal(await p.evaluate(()=>JSON.stringify(PH)),before);assert.equal(new URL(p.url()).searchParams.get('sharecode'),'synthetic');assert.equal(new URL(p.url()).hash,'#/practice');ok('healthy update flushes the latest textarea, keeps route/access query and does not grade an answer');assert.deepEqual(errors,[]);await c.close();
 ({c,p,errors}=await fresh());await discover(p);await main(p);await p.evaluate(()=>{const put=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='e118.session.v1')throw Error('synthetic quota');return put.call(this,k,v);};});await p.fill('#answerBox','Unsaved draft must survive a blocked update.');const stay=p.url();await p.click('#updateNow');await p.waitForFunction(()=>document.getElementById('updateMessage').textContent.includes('主刷题'));assert.equal(p.url(),stay);assert.equal(await p.inputValue('#answerBox'),'Unsaved draft must survive a blocked update.');assert.equal(await p.locator('#updateNow').isDisabled(),false);
 const download=p.waitForEvent('download');await p.click('#updateExport');const rescue=path.join(stage,'rescue.json');await (await download).saveAs(rescue);assert(JSON.parse(fs.readFileSync(rescue,'utf8')).entries.some(e=>e.text==='Unsaved draft must survive a blocked update.'));ok('failed primary-session save blocks navigation, keeps input and exports a self-contained draft');assert.deepEqual(errors,[]);await c.close();
 ({c,p,errors}=await fresh());await discover(p);await main(p);await p.fill('#answerBox','Protected even if recovery copy cannot be saved.');await p.evaluate(()=>{const put=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='e118.update-drafts.v1')throw Error('synthetic recovery quota');return put.call(this,k,v);};});const recoveryUrl=p.url();await p.click('#updateNow');await p.waitForFunction(()=>!document.getElementById('updateExport').hidden);assert.equal(p.url(),recoveryUrl);assert.equal(await p.inputValue('#answerBox'),'Protected even if recovery copy cannot be saved.');ok('failed recovery-copy write blocks update before primary draft is discarded');assert.deepEqual(errors,[]);await c.close();
 for(const kind of ['quick','scenario','arena']){
  ({c,p,errors}=await fresh());await discover(p);
  if(kind==='quick')await p.evaluate(()=>{quickStart(['F01']);quickState.selected=['B'];});
  if(kind==='scenario'){await p.click('[data-act="scenarioStart"]');await p.locator('#scenarioAnswer').waitFor();}
  if(kind==='arena'){await p.evaluate(()=>{arenaStart('recall');go('#/arena');});await p.locator('#arenaAnswer').waitFor();}
  const key=kind==='quick'?'e118.quick.v1':kind==='scenario'?'e118.scenario.v2':'e118.arena.v1';
  await p.evaluate(key=>{const put=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k===key)throw Error('synthetic '+key+' failure');return put.call(this,k,v);};},key);
  if(kind==='scenario')await p.fill('#scenarioAnswer','Unsaved scenario input.');if(kind==='arena')await p.fill('#arenaAnswer','Unsaved arena input.');
  const url=p.url();await p.click('#updateNow');await p.waitForFunction(()=>!document.getElementById('updateExport').hidden);assert.equal(p.url(),url);
  if(kind==='scenario')assert.equal(await p.inputValue('#scenarioAnswer'),'Unsaved scenario input.');if(kind==='arena')assert.equal(await p.inputValue('#arenaAnswer'),'Unsaved arena input.');
  ok(`${kind} storage failure blocks update and preserves its active state`);assert.deepEqual(errors,[]);await c.close();
 }
 ({c,p,errors}=await fresh());await discover(p);await main(p);await p.fill('#answerBox','Text before update click.');let release;gate={promise:new Promise(r=>release=r)};const pending=p.waitForRequest(r=>r.url().includes('/version.json'));await p.click('#updateNow');await pending;await p.fill('#answerBox','Text entered while version confirmation was pending.');const nav=p.waitForURL(u=>u.searchParams.get('v')===next.meta.buildId);release();gate=null;await nav;await p.locator('#answerBox').waitFor();assert.equal(await p.inputValue('#answerBox'),'Text entered while version confirmation was pending.');ok('typing during the asynchronous version confirmation is captured immediately before navigation');assert.deepEqual(errors,[]);await c.close();
 ({c,p,errors}=await fresh());
 await p.evaluate(()=>go('#/search'));
 await p.fill('#srQ','尚未提交的普通检索');
 await p.click('[data-qatab="qa"]');
 await p.fill('#qaQ','尚未发出的问答');
 await discover(p);
 await navigate(p);
 const searchDrafts=await p.evaluate(()=>JSON.parse(readStoredUpdateDrafts()).entries.map(({kind,text})=>[kind,text]));
 assert.deepEqual(searchDrafts,[['普通检索','尚未提交的普通检索'],['AI 问答','尚未发出的问答']]);
 await p.evaluate(()=>go('#/data'));
 await p.getByRole('button',{name:'导出草稿副本'}).waitFor();
 ok('managed reload keeps both unsent search drafts in the exportable tab-only copy');
 assert.deepEqual(errors,[]);await c.close();
 ({c,p,errors}=await fresh());await discover(p);await p.evaluate(()=>{quickStart(['F01']);quickState.selected=['B'];quickPersist();});artifact=changedQuestion;manifest=changedQuestion.meta;await navigate(p);assert.equal(await p.evaluate(()=>quickState),null);await p.evaluate(()=>go('#/data'));await p.getByRole('heading',{name:'更新前草稿副本'}).waitFor();const preserved=p.waitForEvent('download');await p.click('[data-act="updateExportDrafts"]');const oldRound=path.join(stage,'old-round.json');await (await preserved).saveAs(oldRound);const copy=JSON.parse(fs.readFileSync(oldRound,'utf8'));assert(copy.entries.some(e=>e.kind==='快练'&&e.question.includes('我认识里面的人')&&e.picks.includes('B')));ok('changed question safely invalidates the old round while the pre-update question and selection remain exportable');assert.deepEqual(errors,[]);await c.close();
 for(const failed of ['html','error','bad','oversize']){({c,p,errors}=await fresh());mode=failed;await p.evaluate(()=>checkAppUpdate());assert.equal(await p.locator('#updateBar').count(),0);assert.deepEqual(errors,[]);await c.close();}ok('HTML fallback, HTTP error, malformed JSON and oversized metadata do not create false update prompts');
 ({c,p,errors}=await fresh());await discover(p);mode='html';await p.click('#updateNow');await p.waitForFunction(()=>document.getElementById('updateMessage').textContent.includes('无法确认'));assert.equal(new URL(p.url()).searchParams.has('v'),false);ok('metadata failure at click time keeps the current page');mode='json';await c.setOffline(true);await p.click('#updateNow');await p.waitForFunction(()=>document.getElementById('updateMessage').textContent.includes('离线'));assert.equal(new URL(p.url()).searchParams.has('v'),false);await c.setOffline(false);ok('offline update is blocked without forcing a refresh');
 for(const [width,height,theme] of [[390,844,'light'],[320,740,'dark'],[844,390,'light']]){await p.setViewportSize({width,height});await p.evaluate(t=>document.documentElement.dataset.theme=t,theme);assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));const bounds=await p.locator('#updateBar').boundingBox();assert(bounds.width<=width&&bounds.x>=0&&bounds.y>=0);if(width<700)assert(bounds.y+bounds.height<=height-70);}
 ok('update prompt fits 390px, 320px dark and landscape above mobile navigation');assert.deepEqual(errors,[]);await c.close();
 for(const context of active)await context.close().catch(()=>{});fs.mkdirSync('/tmp/cc-acceptance',{recursive:true});const report={passed:results.length,results};fs.writeFileSync('/tmp/cc-acceptance/update-browser.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));fs.rmSync(stage,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exit(1)});
