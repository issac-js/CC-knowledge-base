/* Practice arena: local-only first answers and reports. Never writes PH, FSRS or cloud. */
const ARENA_DAY=86400000,ARENA_REPORT_LIMIT=12,ARENA_SELF={recalled:'独立想起',partial:'漏了条件',missed:'没想起',unsure:'还需核对'};
let arenaCache=null,arenaRaw=null,arenaBlocked=false,arenaNotice='',arenaReportId=null;
function emptyArena(){return {v:1,lastWeekly:0,mode:'mixed',size:6,topic:'all',seen:{},weak:{},session:null,reports:[]};}
function arenaTime(x){return Number.isSafeInteger(x)&&x>0&&x<=4102444800000;}
function arenaText(x,n){return typeof x==='string'&&x.length<=n;}
function arenaQid(x){return typeof x==='string'&&/^[A-Za-z0-9_:-]{1,160}$/.test(x);}
function arenaHash(x){return typeof x==='string'&&/^[0-9a-f]{16}$/.test(x);}
function arenaQuestion(raw){
  if(!raw||!arenaQid(raw.id)||raw.originItemId!==null&&!validId(raw.originItemId))throw Error('练习题快照无效');
  const q=validateQuickQuestion({...raw,id:'archive'});
  for(const k of ['topicLabel','sourceLabel'])if(!arenaText(raw[k],160))throw Error('练习题来源说明无效');
  const out={...q,id:raw.id,originItemId:raw.originItemId,topicLabel:raw.topicLabel,sourceLabel:raw.sourceLabel};
  if(!quickPracticeReady(out))throw Error('练习场只能使用已审核的白话题');
  return out;
}
function arenaTask(raw){
  if(!raw||!['choice','recall'].includes(raw.type)||!arenaHash(raw.version))throw Error('练习题记录无效');
  const q=arenaQuestion(raw.q);
  if(quickVersion(q)!==raw.version||q.originItemId&&!arenaHash(raw.sourceVersion)||!q.originItemId&&raw.sourceVersion!=='')throw Error('练习题版本无效');
  if(raw.type==='recall'&&!arenaCanRecall(q))throw Error('此题不适合无选项回忆');
  return {q,version:raw.version,sourceVersion:raw.sourceVersion,type:raw.type};
}
function arenaAnswerClean(a,task){
  if(!a||!arenaTime(a.at)||typeof a.skipped!=='boolean'||!arenaText(a.text,4000)||!arenaText(a.note,600)||!Array.isArray(a.picks)||new Set(a.picks).size!==a.picks.length)throw Error('首次作答记录无效');
  if(a.self!==null&&!Object.hasOwn(ARENA_SELF,a.self))throw Error('回忆核对记录无效');
  const q=task.q;
  if(task.type==='choice'){
    if(a.text||a.self!==null||a.picks.some(id=>!q.options.some(o=>o.id===id))||!a.skipped&&(!a.picks.length||q.kind!=='multi'&&a.picks.length!==1)||a.skipped&&a.picks.length)throw Error('首次选项无效');
  }else if(a.picks.length||!a.skipped&&!a.text.trim()||a.skipped&&(a.text||['recalled','partial'].includes(a.self)))throw Error('首次回忆无效');
  return {at:a.at,skipped:a.skipped,text:a.text,picks:[...a.picks],self:a.self,note:a.note};
}
function arenaRound(raw,complete=false){
  if(!raw||!arenaQid(raw.id)||!['weekly','recall','retry'].includes(raw.kind)||!['mixed','choice','write'].includes(raw.mode)||!arenaTime(raw.at)||typeof raw.assisted!=='boolean'||!Array.isArray(raw.tasks)||!raw.tasks.length||raw.tasks.length>20||!Array.isArray(raw.answers)||raw.answers.length>raw.tasks.length)throw Error('练习轮次无效');
  const tasks=raw.tasks.map(arenaTask);
  if(new Set(tasks.map(t=>t.q.id)).size!==tasks.length||raw.kind==='weekly'&&(tasks.length>10||tasks.some(t=>!t.q.originItemId)||new Set(tasks.map(t=>t.q.originItemId)).size!==tasks.length))throw Error('本轮题目重复或周测混入基础题');
  if(raw.kind==='recall'&&tasks.some(t=>t.type!=='recall')||raw.kind==='weekly'&&(raw.mode==='write'&&tasks.some(t=>t.type!=='recall')||raw.mode==='choice'&&tasks.some(t=>t.type!=='choice')))throw Error('题目与练习模式不一致');
  const answers=raw.answers.map((a,i)=>arenaAnswerClean(a,tasks[i]));
  if(answers.some(a=>a.at<raw.at))throw Error('作答时间早于本轮开始');
  const out={id:raw.id,kind:raw.kind,mode:raw.mode,at:raw.at,assisted:raw.assisted,tasks,answers};
  if(complete){
    if(!arenaTime(raw.completedAt)||raw.completedAt<Math.max(raw.at,...answers.map(a=>a.at))||answers.length!==tasks.length||tasks.some((t,i)=>t.type==='recall'&&!answers[i].self))throw Error('未完成的练习不能记为完成');
    return {...out,completedAt:raw.completedAt};
  }
  if(!Number.isInteger(raw.idx)||raw.idx<0||raw.idx>=tasks.length||!['answer','review'].includes(raw.phase)||!arenaText(raw.draft,4000)||!Array.isArray(raw.selected)||new Set(raw.selected).size!==raw.selected.length)throw Error('练习断点无效');
  if(raw.kind==='weekly'?(raw.phase==='answer'?(![raw.idx,raw.idx+1].includes(answers.length)||answers.length===tasks.length):answers.length!==tasks.length):raw.phase!=='answer'||![raw.idx,raw.idx+1].includes(answers.length))throw Error('练习进度无效');
  if(tasks[raw.idx].type==='recall'&&raw.selected.length||raw.selected.some(id=>!tasks[raw.idx].q.options.some(o=>o.id===id))||tasks[raw.idx].q.kind!=='multi'&&raw.selected.length>1)throw Error('暂存选项无效');
  return {...out,idx:raw.idx,phase:raw.phase,draft:raw.draft,selected:[...raw.selected]};
}
function sanitizeArena(raw){
  if(!raw||raw.v!==1||!['mixed','choice','write'].includes(raw.mode)||![6,10,20].includes(raw.size)||!arenaText(raw.topic,40)||!raw.seen||typeof raw.seen!=='object'||Array.isArray(raw.seen)||!raw.weak||typeof raw.weak!=='object'||Array.isArray(raw.weak)||!Array.isArray(raw.reports)||raw.reports.length>ARENA_REPORT_LIMIT)throw Error('练习场记录格式不受支持');
  const out=emptyArena();if(raw.lastWeekly!==undefined&&raw.lastWeekly!==0&&!arenaTime(raw.lastWeekly))throw Error('周测完成时间无效');out.lastWeekly=raw.lastWeekly||0;out.mode=raw.mode;out.size=raw.size;out.topic=raw.topic;
  if(Object.keys(raw.seen).length>5000||Object.keys(raw.weak).length>50000)throw Error('练习场记录超限，请先导出归档');
  for(const [id,r] of Object.entries(raw.seen)){
    if(!validId(id)||!r||!arenaTime(r.at)||!arenaHash(r.sourceVersion))throw Error('练习时间记录无效');
    out.seen[id]={at:r.at,sourceVersion:r.sourceVersion};
  }
  for(const [id,r] of Object.entries(raw.weak)){
    if(!arenaQid(id)||!r||!arenaTime(r.at)||!arenaHash(r.version)||!['right','wrong','partial','missed','unsure'].includes(r.result))throw Error('待复测记录无效');
    if(r.type!==undefined&&!['choice','recall'].includes(r.type))throw Error('复测题型无效');
    out.weak[id]={at:r.at,version:r.version,result:r.result,type:r.type||'choice'};
  }
  out.session=raw.session===null?null:arenaRound(raw.session);out.reports=raw.reports.map(r=>arenaRound(r,true));
  out.lastWeekly=Math.max(out.lastWeekly,...out.reports.filter(r=>r.kind==='weekly').map(r=>r.completedAt));
  if(new Set(out.reports.map(r=>r.id)).size!==out.reports.length)throw Error('练习报告重复');
  return out;
}
function arenaRead(){
  if(arenaCache)return arenaCache;
  try{arenaRaw=localStorage.getItem(LS.arena);if(arenaRaw&&arenaRaw.length>1500000)throw Error('练习场记录过大');arenaCache=arenaRaw?sanitizeArena(JSON.parse(arenaRaw)):emptyArena();}
  catch(e){arenaBlocked=true;arenaNotice='练习场记录暂时无法读取，已保留原文件。请先导出原始记录，再联系维护者修复；主学习功能仍可用。';arenaCache=emptyArena();}
  return arenaCache;
}
function arenaWrite(next){
  arenaRead();if(storageBlocked||arenaBlocked)throw Error('原记录需要修复，已暂停写入；请先导出备份');
  if(localStorage.getItem(LS.arena)!==arenaRaw)throw Error('另一个标签页更新了练习场，请刷新后继续，当前记录未覆盖');
  const clean=sanitizeArena(next),raw=JSON.stringify(clean);
  if(raw.length>1500000)throw Error('练习场记录已满，请先导出归档');
  try{localStorage.setItem(LS.arena,raw);}catch(e){throw Error('这次未能保存，原记录保留。请导出备份并清理存储空间后重试');}
  arenaCache=clean;arenaRaw=raw;arenaNotice='';return clean;
}
function arenaInvalidate(){arenaCache=null;arenaRaw=null;arenaBlocked=false;arenaReportId=null;arenaNotice='';}
function arenaSource(item){return quickVersion(itemSourceText(item));}
function arenaCanRecall(q){return q.kind!=='judge'&&!/以下|下列|哪个选项|哪一项|选出|选项|下面|上面/.test(q.question);}
function arenaPool(topic='all'){
  return quickPurposePool(quickPool()).filter(q=>(!q.originItemId||q.pointIds.length)&&
    (topic==='all'||(q.originItemId?q.topic==='bank-'+topic:topic==='foundation')));
}
function arenaLastSeen(item,pool,store=arenaRead()){
  const card=PH.cards[item.id],seen=store.seen[item.id];
  let last=seen&&seen.sourceVersion===arenaSource(item)?seen.at:0;
  if(card&&card.a>0&&arenaTime(card.t))last=Math.max(last,card.t);
  for(const a of (PH.learning?.attempts||[]))if(a.kind==='recall'&&a.itemId===item.id&&arenaTime(a.at))last=Math.max(last,a.at);
  for(const q of pool)if(q.originItemId===item.id){const r=quickSeen(q);if(r&&arenaTime(r.last))last=Math.max(last,r.last);}
  return last;
}
function arenaWeeklyCandidates(mode='mixed',now=Date.now(),pool=arenaPool()){
  quickHistory(true);
  const out=[],exposurePool=quickPool();
  for(const item of BANK.items){
    const qs=pool.filter(q=>q.originItemId===item.id&&(mode!=='write'||arenaCanRecall(q))),last=arenaLastSeen(item,exposurePool);
    if(!qs.length||!last||last>now-ARENA_DAY)continue;
    qs.sort((a,b)=>(quickSeen(a)?.last||0)-(quickSeen(b)?.last||0)||a.id.localeCompare(b.id));
    out.push({item,qs,last});
  }
  return out.sort((a,b)=>a.last-b.last||a.item.id.localeCompare(b.item.id));
}
function arenaWeeklyPlan(mode='mixed',now=Date.now(),pool=arenaPool()){
  const remaining=arenaWeeklyCandidates(mode,now,pool),selected=[],topics=new Set();
  while(remaining.length&&selected.length<10){
    let i=remaining.findIndex(c=>!topics.has(c.item.topic));if(i<0){topics.clear();i=0;}
    const c=remaining.splice(i,1)[0];topics.add(c.item.topic);selected.push(c);
  }
  let recalls=mode==='write'?selected.length:mode==='mixed'?Math.round(selected.length*.4):0;
  const recallIds=new Set();
  for(const c of [...selected].reverse())if(recalls&&c.qs.some(arenaCanRecall)){recallIds.add(c.item.id);recalls--;}
  return selected.map(c=>{const recall=recallIds.has(c.item.id),q=recall?c.qs.find(arenaCanRecall):c.qs[0];return arenaMakeTask(q,recall?'recall':'choice');});
}
function arenaMakeTask(q,type){return {q:structuredClone(q),version:quickVersion(q),sourceVersion:q.originItemId?arenaSource(itemById(q.originItemId)):'',type};}
function arenaWeakResult(round,i){const a=round.answers[i],t=round.tasks[i];if(round.assisted)return 'unsure';return t.type==='choice'?(quickCorrect(t.q,a.picks)?'right':'wrong'):a.self==='recalled'?'right':a.self;}
function arenaLatestResult(q,store){
  const old=store.weak[q.id],quick=quickSeen(q);
  if(old?.version===quickVersion(q)&&(!quick||old.at>=quick.last))return old;
  return quick?{at:quick.last,result:quick.correct?'right':'wrong',type:'choice'}:null;
}
function arenaRetryPool(now=Date.now(),pool=arenaPool()){
  quickHistory(true);
  const store=arenaRead(),exposurePool=quickPool();
  return pool.filter(q=>{
    const r=arenaLatestResult(q,store);
    if(!r||r.result==='right'||r.at>now-ARENA_DAY)return false;
    const item=q.originItemId&&itemById(q.originItemId);
    return !item||arenaLastSeen(item,exposurePool)<=now-ARENA_DAY;
  });
}
function arenaCheckSession(s){
  const current=new Map(arenaPool().map(q=>[q.id,q]));
  if(s.tasks.some(t=>!current.has(t.q.id)||quickVersion(current.get(t.q.id))!==t.version||t.q.originItemId&&arenaSource(itemById(t.q.originItemId))!==t.sourceVersion))throw Error('本轮题目或来源已更新。请导出这轮记录，再结束旧轮并重新选题；旧答案不会计入新题成绩。');
}
function arenaStart(kind='weekly',opts={}){
  const state=arenaRead();if(state.session)throw Error('还有一轮未完成，请先继续或结束旧轮');
  const mode=opts.mode||state.mode,limit=opts.size||state.size,topic=opts.topic||state.topic;
  if(!['weekly','recall','retry'].includes(kind)||!['mixed','choice','write'].includes(mode)||![6,10,20].includes(limit))throw Error('练习范围无效');
  const pool=arenaPool(topic);
  let tasks;
  if(kind==='weekly')tasks=arenaWeeklyPlan(mode);
  else if(kind==='recall'){
    const qs=pool.filter(arenaCanRecall).sort((a,b)=>(quickSeen(a)?.last||0)-(quickSeen(b)?.last||0));
    const selected=[],items=new Set();for(const q of qs){const key=q.originItemId||q.id;if(items.has(key))continue;items.add(key);selected.push(q);if(selected.length>=limit)break;}
    tasks=selected.map(q=>arenaMakeTask(q,'recall'));
  }else tasks=arenaRetryPool(Date.now(),pool).slice(0,limit).map(q=>arenaMakeTask(q,arenaLatestResult(q,state).type));
  if(!tasks.length)throw Error(kind==='weekly'?'暂时没有可抽测的业务知识。先做白话练习，至少隔一天再来；基础虚构题不计入业务周测。':kind==='retry'?'暂时没有已隔一天的待复测题。今天刚练过的，明天再来。':'这个范围暂无适合独立回忆的已审核题，请先补充白话题或换个主题');
  const next=structuredClone(state);next.session={id:uid(),kind,mode,at:Date.now(),assisted:false,tasks,answers:[],idx:0,phase:'answer',draft:'',selected:[]};
  arenaWrite(next);arenaReportId=null;return next.session;
}
function arenaSubmit(answer={},skip=false){
  const next=structuredClone(arenaRead()),s=next.session;if(!s)throw Error('没有进行中的练习');arenaCheckSession(s);
  if(s.phase==='review'||s.answers[s.idx])return false;
  const task=s.tasks[s.idx],picks=skip?[]:(answer.picks||[]),text=skip?'':String(answer.text||'').trim();
  if(!skip&&(task.type==='recall'?!text:!picks.length))throw Error(task.type==='recall'?'先写下你的回答，也可以选“暂时想不起”':'先选择答案，也可以选“暂时想不起”');
  const a=arenaAnswerClean({at:Date.now(),skipped:skip,picks:task.type==='choice'?picks:[],text:task.type==='recall'?text:'',self:null,note:''},task);
  s.answers.push(a);s.draft='';s.selected=[];
  if(task.q.originItemId)next.seen[task.q.originItemId]={at:a.at,sourceVersion:task.sourceVersion};
  if(task.type==='choice')next.weak[task.q.id]={at:a.at,version:task.version,type:'choice',result:s.assisted?'unsure':quickCorrect(task.q,picks)?'right':'wrong'};
  if(s.kind==='weekly'&&s.answers.length===s.tasks.length){s.phase='review';s.idx=0;}
  arenaWrite(next);return true;
}
function arenaRate(value){
  const next=structuredClone(arenaRead()),s=next.session;if(!s)throw Error('没有进行中的练习');arenaCheckSession(s);
  const a=s.answers[s.idx],t=s.tasks[s.idx];if(!a||t.type!=='recall'||s.kind==='weekly'&&s.phase!=='review'||!Object.hasOwn(ARENA_SELF,value))throw Error('请先提交首次答案，再对照参考核对');
  a.self=value;arenaAnswerClean(a,t);next.weak[t.q.id]={at:a.at,version:t.version,type:t.type,result:arenaWeakResult(s,s.idx)};arenaWrite(next);
}
function arenaNext(){
  const next=structuredClone(arenaRead()),s=next.session;if(!s)return;arenaCheckSession(s);
  const a=s.answers[s.idx];
  if(s.kind==='weekly'&&s.phase==='answer'&&a){s.idx++;s.selected=[];s.draft='';arenaWrite(next);return;}
  if(!a||s.tasks[s.idx].type==='recall'&&!a.self)throw Error('先对照参考，记录这题记得怎样；不确定可以选“还需核对”');
  if(s.idx===s.tasks.length-1)return arenaFinish();
  s.idx++;s.selected=[];s.draft='';arenaWrite(next);
}
function arenaFinish(){
  const next=structuredClone(arenaRead()),s=next.session;if(!s)return false;arenaCheckSession(s);
  const report=arenaRound({...s,completedAt:Date.now()},true);
  for(let i=0;i<report.tasks.length;i++){const t=report.tasks[i],a=report.answers[i];next.weak[t.q.id]={at:a.at,version:t.version,type:t.type,result:arenaWeakResult(report,i)};}
  if(report.kind==='weekly')next.lastWeekly=Math.max(next.lastWeekly,report.completedAt);
  next.reports=[report,...next.reports].slice(0,ARENA_REPORT_LIMIT);next.session=null;arenaWrite(next);arenaReportId=report.id;return true;
}
function arenaStats(round){
  const choice=[],recall=[];round.tasks.forEach((t,i)=>{const a=round.answers[i];if(a)(t.type==='choice'?choice:recall).push({t,a});});
  return {choice:choice.length,right:choice.filter(x=>quickCorrect(x.t.q,x.a.picks)).length,recall:recall.length,recalled:round.assisted?0:recall.filter(x=>x.a.self==='recalled').length,partial:recall.filter(x=>x.a.self==='partial').length,unsure:recall.filter(x=>x.a.self==='unsure').length,skipped:round.answers.filter(a=>a.skipped).length};
}
function arenaLastWeekly(now=Date.now()){const at=arenaRead().lastWeekly;return at<=now?at:0;}
function arenaDueLabel(now=Date.now()){const at=arenaLastWeekly(now);return !at?'还没完成过周测':now-at>=7*ARENA_DAY?'可以做本次周测':`下次提醒：${new Date(at+7*ARENA_DAY).toLocaleDateString('zh-CN')}`;}
function arenaEntryHTML(){return `<section class="card arena-entry"><div><h2>业务练习场</h2><p>选一种练法，也看看隔几天还记得多少。</p><p class="tiny muted">${esc(arenaDueLabel())}</p></div><button class="btn btn-primary" data-nav="arena">进入练习场</button></section>`;}
function arenaTopicOptions(topic){return `<option value="all">全部主题</option>${BANK.topics.map(t=>`<option value="${esc(t.id)}" ${topic===t.id?'selected':''}>${esc(t.name)}</option>`).join('')}`;}
function viewArena(){
  const state=arenaRead(),s=state.session,report=state.reports.find(r=>r.id===arenaReportId);
  const notice=arenaNotice?`<p class="study-watch" role="status">${esc(arenaNotice)}</p>`:'';
  if(arenaBlocked)return `<section class="card"><h1>业务练习场</h1>${notice}<button class="btn btn-soft" data-act="arenaExport">导出原始记录</button></section>`;
  if(s){try{arenaCheckSession(s);}catch(e){return `<section class="card"><h1>本轮需要重新选题</h1><p>${esc(e.message)}</p><button class="btn btn-soft" data-act="arenaExport">先导出记录</button><button class="btn btn-ghost" data-act="arenaDiscard">结束旧轮</button></section>`;}}
  if(s)return notice+arenaSessionHTML(s);
  if(report)return notice+arenaReportHTML(report);
  const candidates=arenaWeeklyPlan(state.mode),recalls=candidates.filter(t=>t.type==='recall').length,retry=arenaRetryPool(Date.now(),arenaPool(state.topic)).length;
  return `${notice}<section class="card"><h1>业务练习场</h1><p>今天想怎么练？选题、回忆、处理情境，都可以从这里开始。</p><p class="tiny muted">练习场记录保存在本机，可随完整JSON备份导出；不同设备暂不互通。选择题、回忆自评分别记录，不自动改主成绩或复习时间。</p></section>
  <section class="card arena-weekly"><div class="sec-head"><h2>每周抽测</h2><span class="chip">${esc(arenaDueLabel())}</span></div><p>从学过、至少隔了一天的业务知识里抽题，兼顾不同主题，优先最久没练的。整轮答完，再看答案。</p><label for="arenaWeeklyMode">怎么答</label><select id="arenaWeeklyMode">${[['mixed','混合：选题＋自己回答'],['choice','全客观题：单选、多选、判断'],['write','全回忆：不看选项自己回答']].map(([v,t])=>`<option value="${v}" ${state.mode===v?'selected':''}>${t}</option>`).join('')}</select><p><b>本次可抽 ${candidates.length}/10 题</b>：${candidates.length-recalls} 道客观题、${recalls} 道独立回忆。${candidates.length<10?'符合条件的内容不足10项，就按实际数量练。':''}</p>${!candidates.length?'<p class="study-watch">先做一些已审核的业务白话题，至少隔一天再来。18道基础虚构题不会凑进业务周测。</p>':''}<button class="btn btn-primary" data-act="arenaStart" data-kind="weekly" ${candidates.length?'':'disabled'}>开始本次抽测</button></section>
  <section class="card"><h2>选择练习模式</h2><div class="arena-filters"><label>练习主题<select id="arenaTopic">${arenaTopicOptions(state.topic)}</select></label><label>回忆／复测题量<select id="arenaSize">${[6,10,20].map(n=>`<option value="${n}" ${state.size===n?'selected':''}>最多${n}题</option>`).join('')}</select></label></div><div class="arena-grid">${[
    ['arenaQuick','白话快练','单选、多选、判断；每轮最多6题，答一题看一题解析。'],
    ['arenaTopicQuick','专项练习','按上方主题集中练；可再选单选、多选或判断。'],
    ['recall','独立回忆','不看选项先写答案，再核对关键条件；不用背原句。'],
    ['scenarioStart','情境判断','3轮虚构场景，练先做什么、何时升级和改变条件。'],
    ['retry','错题复测',`已隔一天的待复测题 ${retry} 道；近期答错或漏条件的，再检验一次。`],
    ['learnRetest','订正后复测',`已到期 ${retestIds().length} 条；继续原来的订正与复习流程。`]
  ].map(([act,title,hint])=>`<button class="arena-mode" data-act="${['recall','retry'].includes(act)?'arenaStart':act}" ${['recall','retry'].includes(act)?`data-kind="${act}"`:''}><b>${title}</b><span>${esc(hint)}</span></button>`).join('')}</div></section>
  <section class="card"><h2>最近完成的练习</h2><p class="tiny muted">保留最近${ARENA_REPORT_LIMIT}轮完整报告。首次答案、核对和订正只存本机；建议定期导出JSON备份。</p>${state.reports.length?state.reports.map(r=>{const x=arenaStats(r);return `<button class="btn btn-ghost arena-history" data-act="arenaReport" data-id="${esc(r.id)}">${r.kind==='weekly'?'每周抽测':r.kind==='recall'?'独立回忆':'错题复测'} · ${new Date(r.completedAt).toLocaleString('zh-CN')} · ${r.tasks.length}题 · 客观 ${x.right}/${x.choice} · 回忆自评 ${x.recalled}/${x.recall}</button>`;}).join(''):'<p class="muted">完成一轮后，这里会留下结果和下一步建议。</p>'}<button class="btn btn-ghost btn-sm" data-act="arenaExport">导出练习场记录</button><button class="btn btn-ghost btn-sm" data-act="arenaArchive">清理已导出的旧报告</button></section>`;
}
function arenaReferenceHTML(t,a,assisted){
  const q=t.q;
  return `<section class="quick-explanation"><h3>对照答案，检查自己的判断</h3>${t.type==='choice'?`<p>${quickCorrect(q,a.picks)?'本题选对':'本题需要再练'} · 首次选择：${a.picks.join('、')||'暂时想不起'}</p>`:`<p><b>我的首次回答：</b></p><p class="preserve">${esc(a.text||'暂时想不起')}</p>`}<p><b>参考要点：</b>${q.options.filter(o=>q.correct.includes(o.id)).map(o=>esc(o.text)).join('；')}</p><p class="study-memory">${esc(q.plain)}</p><h4>怎么判断</h4><ol>${q.steps.map(x=>`<li>${esc(x)}</li>`).join('')}</ol><details><summary>每个选项为什么</summary>${q.options.map(o=>`<p><b>${o.id}：</b>${esc(o.reason)}</p>`).join('')}</details><p><b>条件变化：</b>${esc(q.change)}</p><p><b>记住一句：</b>${esc(q.memory)}</p><p class="tiny muted">${esc(q.sourceLabel)}。${t.type==='recall'?'回忆由本人对照要点核对，系统不按措辞自动判对错。':''}${assisted?'本轮使用过参考，另记为辅助完成。':''}</p></section>`;
}
function arenaSessionHTML(s){
  const t=s.tasks[s.idx],q=t.q,a=s.answers[s.idx],review=s.kind!=='weekly'?!!a:s.phase==='review',pending=s.kind==='weekly'&&s.phase==='answer'&&!!a,recalls=s.tasks.filter(x=>x.type==='recall').length;
  return `<section class="card arena-session"><div class="sec-head"><h1>${s.kind==='weekly'?'每周抽测':s.kind==='recall'?'独立回忆':'错题复测'}</h1><span class="chip">${review?'核对':'作答'} ${s.idx+1}/${s.tasks.length}</span></div><p class="tiny muted">本轮：${s.tasks.length-recalls}道客观题、${recalls}道独立回忆。${s.kind==='weekly'?'全部首次答案提交后才显示参考，可随时暂停。':'答完这题再看参考。'}</p><p class="quick-focus"><b>本题重点：</b>${esc(q.focus)}</p>${q.context?`<p class="quick-context">${esc(q.context)}</p>`:''}<p class="tiny muted">${esc(q.topicLabel)} · ${t.type==='recall'?'自己回答':QUICK_KINDS[q.kind]}</p><h2 id="arenaQuestion" tabindex="-1">${esc(q.question)}</h2>
  ${pending?'<p class="study-memory">本题首次答案已保存。整轮答完后，再一起看答案与解析。</p><button class="btn btn-primary" data-act="arenaContinue">继续下一题</button>':!review?`${t.type==='recall'?`<label for="arenaAnswer">用自己的话回答，关键动作和条件说清楚即可</label><textarea id="arenaAnswer" class="answer" maxlength="4000">${esc(s.draft)}</textarea>`:`<fieldset class="quick-options"><legend class="sr-only">选择答案</legend>${q.options.map(o=>`<label class="quick-option"><input type="${q.kind==='multi'?'checkbox':'radio'}" name="arenaChoice" value="${o.id}" ${s.selected.includes(o.id)?'checked':''}><span><b>${o.id}.</b> ${esc(o.text)}</span></label>`).join('')}</fieldset><p class="small muted">${q.kind==='multi'?'多选：选全且不多选。':'请选择一个答案。'}</p>`}<label class="arena-assist"><input type="checkbox" id="arenaAssisted" ${s.assisted?'checked disabled':''}> 本轮查过资料或得到额外提示（另记辅助完成）</label><div class="row wrap"><button class="btn btn-primary" data-act="arenaSubmit">提交首次答案</button><button class="btn btn-ghost" data-act="arenaSkip">暂时想不起</button></div>`:`${arenaReferenceHTML(t,a,s.assisted)}${t.type==='recall'?`<p><b>看答案前，我记得怎样？</b></p><div class="row wrap">${Object.entries(ARENA_SELF).map(([v,l])=>`<button class="btn ${a.self===v?'btn-primary':'btn-ghost'}" data-act="arenaRate" data-value="${v}" ${a.skipped&&['recalled','partial'].includes(v)?'disabled':''}>${l}</button>`).join('')}</div><p class="tiny muted">“独立想起”是本人核对后的记录，不是系统认证。若看了参考才会，选“没想起”或“漏了条件”；拿不准选“还需核对”。</p>`:''}<label for="arenaNote">补一句：我漏了什么，下次注意什么？（可选）</label><textarea id="arenaNote" class="answer arena-note" maxlength="600">${esc(a.note)}</textarea><button class="btn btn-primary" data-act="arenaNext">${s.idx===s.tasks.length-1?'保存本轮报告':'下一题'}</button>`}
  <div class="divider"></div><div class="row wrap"><button class="btn btn-ghost" data-nav="home">暂停，稍后继续</button><button class="btn btn-ghost btn-sm" data-act="arenaExport">导出本轮记录</button><button class="btn btn-ghost btn-sm" data-act="arenaDiscard">结束本轮（不计完成）</button><button class="btn btn-ghost btn-sm" data-act="arenaArchive">清理已导出的旧报告</button></div><p class="tiny muted">首次答案提交后保留，不会被订正覆盖。本轮不自动改变主成绩或复习排程。</p></section>`;
}
function arenaReportHTML(r){
  const x=arenaStats(r),weak=r.tasks.map((t,i)=>({t,a:r.answers[i],result:arenaWeakResult(r,i)})).filter(v=>v.result!=='right');
  const current=new Map(arenaPool().map(q=>[q.id,q])),changed=r.tasks.some(t=>!current.has(t.q.id)||quickVersion(current.get(t.q.id))!==t.version);
  return `<section class="card"><h1>本轮报告</h1><p>${r.kind==='weekly'?'每周抽测':r.kind==='recall'?'独立回忆':'错题复测'} · ${new Date(r.completedAt).toLocaleString('zh-CN')}</p><div class="arena-results"><p><b>客观题：${x.right}/${x.choice}</b><br>选对的题数，记录识别表现。</p><p><b>独立回忆自评：${x.recalled}/${x.recall}</b><br>漏条件 ${x.partial} · 待核对 ${x.unsure}；不用字面分自动判断。</p></div><p>${r.assisted?'本轮标记为辅助完成，回忆不计入独立想起。':''}暂时想不起 ${x.skipped} 题。以上记录不等于业务能力认证。</p>${changed?'<p class="study-watch">部分题目已更新，以下保留当时的题目和首次答案；不能直接当作当前规则。</p>':''}<h2>下次重点练什么</h2>${weak.length?`<ul>${weak.slice(0,5).map(({t})=>`<li>${esc(t.q.focus)}：明天收起参考再答一次，并核对条件。</li>`).join('')}</ul>`:'<p>本轮没有标记待复测项。过几天换个问法，再检查是否还记得。</p>'}<div class="row wrap"><button class="btn btn-primary" data-act="arenaHome">返回练习场</button><button class="btn btn-soft" data-act="arenaExport">导出报告与首次答案</button></div></section><section class="card"><h2>逐题回看</h2>${r.tasks.map((t,i)=>`<details class="knowledge"><summary>${i+1}. ${esc(t.q.question)} · ${t.type==='choice'?(quickCorrect(t.q,r.answers[i].picks)?'选对':'再练'):esc(ARENA_SELF[r.answers[i].self])}</summary>${arenaReferenceHTML(t,r.answers[i],r.assisted)}${r.answers[i].note?`<p class="preserve"><b>我的订正：</b>${esc(r.answers[i].note)}</p>`:''}</details>`).join('')}</section>`;
}
function arenaCaptureDraft(state){
  const next=structuredClone(state),s=next.session,current=arenaCache?.session;
  if(!s||!current||s.id!==current.id||s.idx!==current.idx||s.phase!==current.phase)return next;
  const answer=$('#arenaAnswer'),note=$('#arenaNote');
  if(answer&&!s.answers[s.idx])s.draft=answer.value;
  if(note&&s.answers[s.idx])s.answers[s.idx].note=note.value;
  return next;
}
function arenaBackupFields(){
  const raw=localStorage.getItem(LS.arena);
  try{return {practiceArena:raw?sanitizeArena(JSON.parse(raw)):emptyArena()};}
  catch(e){return {practiceArenaRepair:raw};}
}
function arenaAction(act){
  const a=act.dataset.act;if(!a?.startsWith('arena'))return false;
  try{
    if(a==='arenaStart'){arenaStart(act.dataset.kind);go('#/arena');}
    if(a==='arenaQuick'||a==='arenaTopicQuick'){
      if(quickState&&quickState.idx<quickState.ids.length&&!confirm('快练还有一轮未完成。重新选范围？已提交的首次选择会随旧轮暂存结束，主学习记录不变。'))return true;
      quickState=null;quickPersist();quickFilters.purpose='practice';quickFilters.kind='all';quickFilters.topic=a==='arenaTopicQuick'&&arenaRead().topic!=='all'?(arenaRead().topic==='foundation'?'all':'bank-'+arenaRead().topic):'all';quickOpen();return true;
    }
    if(a==='arenaSubmit'||a==='arenaSkip'){arenaSubmit({text:$('#arenaAnswer')?.value||'',picks:$$('input[name="arenaChoice"]:checked').map(e=>e.value)},a==='arenaSkip');}
    if(a==='arenaRate')arenaRate(act.dataset.value);
    if(a==='arenaNext'||a==='arenaContinue')arenaNext();
    if(a==='arenaHome')arenaReportId=null;
    if(a==='arenaReport')arenaReportId=act.dataset.id;
    if(a==='arenaDiscard'){if(!confirm('结束这轮练习？未完成的轮次不计周测完成。需要保留首次答案时，请先导出本轮记录。'))return true;const next=structuredClone(arenaRead());next.session=null;arenaWrite(next);}
    if(a==='arenaArchive'){if(!confirm('请先导出JSON备份。清理所有已完成的练习场报告？当前轮、待复测题、上次周测时间和主学习记录会保留。'))return true;const next=arenaCaptureDraft(arenaRead());next.reports=[];arenaWrite(next);arenaReportId=null;}
    if(a==='arenaExport'){const saved=localStorage.getItem(LS.arena),raw=arenaBlocked?(saved||'null'):JSON.stringify({schemaVersion:2,appVersion:APP_VERSION,practiceArena:arenaCaptureDraft(saved?sanitizeArena(JSON.parse(saved)):arenaRead()),exportedAt:new Date().toISOString()},null,1);download(new Blob([raw],{type:'application/json'}),`E118练习场-${fileStamp()}.json`);return true;}
    render();$('#arenaQuestion')?.focus({preventScroll:true});
  }catch(e){arenaNotice=e.message||'操作未保存，请保留本页并导出备份';toast(arenaNotice,4200);let status=$('#arenaError');if(!status){status=document.createElement('p');status.id='arenaError';status.className='study-watch';status.setAttribute('role','status');$('#view')?.prepend(status);}status.textContent=arenaNotice;}
  return true;
}
function arenaChange(e){
  if(!['arenaWeeklyMode','arenaTopic','arenaSize','arenaAssisted'].includes(e.target.id)&&e.target.name!=='arenaChoice')return false;
  try{
    const next=structuredClone(arenaRead());
    if(e.target.id==='arenaWeeklyMode')next.mode=e.target.value;
    if(e.target.id==='arenaTopic')next.topic=e.target.value;
    if(e.target.id==='arenaSize')next.size=Number(e.target.value);
    if(e.target.id==='arenaAssisted'&&next.session)next.session.assisted=true;
    if(e.target.name==='arenaChoice'&&next.session&&!next.session.answers[next.session.idx])next.session.selected=$$('input[name="arenaChoice"]:checked').map(x=>x.value);
    arenaWrite(next);if(e.target.id==='arenaAssisted'){e.target.checked=true;e.target.disabled=true;}if(['arenaWeeklyMode','arenaTopic','arenaSize'].includes(e.target.id)){const id=e.target.id;render();$('#'+id)?.focus();}
  }catch(err){arenaNotice=err.message;toast(err.message,4000);}
  return true;
}
function arenaInput(e){
  if(!['arenaAnswer','arenaNote'].includes(e.target.id))return false;
  try{const next=structuredClone(arenaRead()),s=next.session;if(!s)return true;
    if(e.target.id==='arenaAnswer'&&!s.answers[s.idx])s.draft=e.target.value;
    if(e.target.id==='arenaNote'&&s.answers[s.idx])s.answers[s.idx].note=e.target.value;
    arenaWrite(next);
  }catch(err){arenaNotice=err.message;toast(err.message,4000);}
  return true;
}
