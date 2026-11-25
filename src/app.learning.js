/* Learning records stay local unless the user explicitly enables cloud learning sync. */
const APP_VERSION = '2.9.26';
const BACKUP_MAX_BYTES = 16 * 1024 * 1024;
const MAX_ATTEMPTS = 5000;
function emptyLearning() { return { attempts: [], schedule: {} }; }
function learningState() { return PH.learning || (PH.learning = emptyLearning()); }
function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
function scheduleKey(id, kind = 'recall') { return id + '|' + kind; }
function validId(id) { return typeof id === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(id) && !['__proto__', 'constructor', 'prototype'].includes(id); }
function finiteCount(x) { return Number.isFinite(+x) ? clamp(Math.floor(+x), 0, 100000000) : 0; }
function cleanFsrs(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('复习记录格式错误');
  const out = {};
  for (const k of ['due', 'last_review']) {
    if (raw[k] != null) { if (!Number.isFinite(Date.parse(raw[k]))) throw new Error('复习日期无效'); out[k] = new Date(raw[k]).toISOString(); }
  }
  if (!out.due) throw new Error('缺少到期时间');
  for (const k of ['stability','difficulty','elapsed_days','scheduled_days','reps','lapses','state','learning_steps']) {
    const n = +raw[k]; if (!Number.isFinite(n) || n < 0 || n > 1e9) throw new Error('复习状态无效'); out[k] = n;
  }
  if (![0,1,2,3].includes(out.state) || out.difficulty > 10) throw new Error('复习状态越界');
  return out;
}
function sanitizeLearning(raw) {
  if (!raw) return emptyLearning();
  if (!Array.isArray(raw.attempts) || raw.attempts.length > MAX_ATTEMPTS) throw new Error('学习记录无效或超过5000条，请分开归档');
  const out = emptyLearning(), seen = new Set();
  for (const a of raw.attempts) {
    if (!a || typeof a.id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(a.id) || seen.has(a.id) || !validId(a.itemId) || !['recall','scenario'].includes(a.kind) || !Number.isFinite(a.at)) throw new Error('首次作答记录无效');
    seen.add(a.id);
    if ((a.text || '').length > 4000 || !Array.isArray(a.corrections) || a.corrections.length > 100) throw new Error('作答或订正超限');
    const corrections = a.corrections.map(c => {
      if (!c || typeof c.text !== 'string' || c.text.length > 4000 || !Number.isFinite(c.at) || !Number.isFinite(c.due)) throw new Error('订正格式无效');
      return { text:c.text, at:c.at, due:c.due, resolvedBy:typeof c.resolvedBy === 'string' ? c.resolvedBy.slice(0,80) : '' };
    });
    out.attempts.push({id:a.id,itemId:a.itemId,kind:a.kind,text:String(a.text || ''),at:a.at,assisted:!!a.assisted,g:[0,1,2].includes(a.g)?a.g:0,pct:clamp(finiteCount(a.pct),0,100),reviewRequired:!!a.reviewRequired,rating:[1,2,3,4].includes(a.rating)?a.rating:null,corrections});
  }
  for (const [key, card] of Object.entries(raw.schedule || {})) {
    const [id, kind] = key.split('|');
    if (!validId(id) || !['recall','scenario'].includes(kind) || key !== scheduleKey(id,kind)) throw new Error('复习卡编号无效');
    out.schedule[key] = cleanFsrs(card);
  }
  return out;
}
function addAttempt(itemId, kind, text, result, assisted = false) {
  const l = learningState();
  if (l.attempts.length >= MAX_ATTEMPTS) throw new Error('学习记录已达5000条，请导出归档后再练');
  const a = {id:uid(),itemId,kind,text:String(text).slice(0,4000),at:Date.now(),assisted:!!assisted,g:result.g,pct:result.pct,reviewRequired:!!result.reviewRequired,rating:null,corrections:[]};
  l.attempts.push(a); return a;
}
function attemptById(id) { return learningState().attempts.find(a=>a.id===id); }
function addCorrection(id,text) {
  const a=attemptById(id); if(!a || !text.trim() || text.length>4000) throw new Error('请填写不超过4000字的订正');
  if(a.corrections.some(c=>c.text===text.trim())) return false;
  if(a.corrections.length>=100) throw new Error('本次订正已达上限');
  a.corrections.push({text:text.trim(),at:Date.now(),due:Date.now()+86400000,resolvedBy:''});return true;
}
function rateAttempt(id,rating) {
  const a=attemptById(id);if(!a || a.rating || ![1,2,3,4].includes(rating)) return false;
  // Reading a reference or a suspected contradictory answer is not independent success.
  const effective=a.assisted || a.reviewRequired ? 1 : rating;
  const key=scheduleKey(a.itemId,a.kind), l=learningState();
  const card=l.schedule[key] ? {...l.schedule[key],due:new Date(l.schedule[key].due),last_review:l.schedule[key].last_review?new Date(l.schedule[key].last_review):undefined} : FSRS.createEmptyCard(new Date());
  const next=FSRS.fsrs({enable_fuzz:false}).next(card,new Date(a.at),effective).card;
  l.schedule[key]=JSON.parse(JSON.stringify(next));a.rating=effective;
  if(!a.assisted && !a.reviewRequired && effective>=3) l.attempts.filter(x=>x.itemId===a.itemId&&x.kind===a.kind&&x.id!==a.id).forEach(x=>x.corrections.forEach(c=>{if(!c.resolvedBy&&a.at>=c.due)c.resolvedBy=a.id;}));
  return true;
}
function dueIds(kind='recall',now=Date.now()) {
  return BANK.items.filter(i=>{const c=learningState().schedule[scheduleKey(i.id,kind)];return c&&Date.parse(c.due)<=now;}).sort((a,b)=>Date.parse(learningState().schedule[scheduleKey(a.id,kind)].due)-Date.parse(learningState().schedule[scheduleKey(b.id,kind)].due)).map(i=>i.id);
}
function retestIds(now=Date.now()) {
  return [...new Set(learningState().attempts.filter(a=>a.kind==='recall'&&itemById(a.itemId)&&a.corrections.some(c=>!c.resolvedBy&&c.due<=now)).map(a=>a.itemId))];
}
function learningHomeHTML() {
  const scenarioDue=SCENARIOS.filter(q=>{const c=learningState().schedule[scheduleKey(q.id,'scenario')];return c&&Date.parse(c.due)<=Date.now();}).length;
  const due=dueIds(),retest=retestIds(),fresh=BANK.items.filter(i=>!learningState().schedule[scheduleKey(i.id)]);
  return `${storageBlocked?'<section class="card"><p>本机原记录需要修复，已暂停写入。请到数据页导出原始备份，修复后重新导入。</p></section>':''}<section class="card"><div class="sec-head"><h2>今天练什么</h2><span class="chip">${APP_VERSION}</span></div><p class="small muted">答过几次、答对几次，是练习记录。按这次记得怎样安排下次复习；情境练习另记。</p><div class="row wrap"><button class="btn btn-primary" data-act="learnDue" ${due.length?'':'disabled'}>到期复习 ${due.length}</button><button class="btn btn-soft" data-act="learnRetest" ${retest.length?'':'disabled'}>订正后复测 ${retest.length}</button><button class="btn btn-ghost" data-act="learnNew" ${fresh.length?'':'disabled'}>新复习卡 ${fresh.length}</button><button class="btn btn-ghost" data-act="scenarioStart">条件变式${scenarioDue ? ` · 到期 ${scenarioDue}` : ''}</button></div><p class="tiny muted">以前的记录保留。“新复习卡”表示还没选过记忆难度。首次答案和订正可导出备份；上传云端需单独开启。</p></section>`;
}
function learningResultHTML(res) {
  const a=attemptById(res.attemptId);if(!a)return '<p class="small muted">旧会话没有首次答案档案，可重新练习；历史成绩保留。</p>';
  const missing=(res.per||[]).map((p,i)=>!p.hit?`第${i+1}个要点`:null).filter(Boolean).slice(0,2);
  const draft=(SES.correctionDrafts||{})[a.id]||'';
  return `<section class="learning-panel"><p class="small">${a.assisted?'使用提示或参考后完成':'首次独立作答'} · ${new Date(a.at).toLocaleString('zh-CN')}</p><details><summary>查看首次答案（保留原样）</summary><p class="preserve">${esc(a.text||'回忆自评，未记录原话')}</p></details>${res.reviewRequired?'<p class="chip chip-warn">否定、权限或数字表述需要核对；本次按重新学习排程，不自动认定正确。</p>':''}${missing.length?`<p>下一步：重点核对${esc(missing.join('、'))}的条件与行动，再收起参考用自己的话重说。</p>`:''}<p class="tiny muted">系统只看文字要点有没有出现，可能看错。系统误判可用上方改判；看过答案才想起来的，记在订正里。</p><label for="correctionBox">我的订正</label><textarea id="correctionBox" class="answer" maxlength="4000" placeholder="写一个需要调整的地方、原因和下一步">${esc(draft)}</textarea><button class="btn btn-soft" data-act="saveCorrection" data-id="${a.id}">保存订正，24小时后复测</button>${a.corrections.map(c=>`<p class="small preserve">${esc(c.text)}<br><span class="muted">${c.resolvedBy?'已独立复测':`待复测：${new Date(c.due).toLocaleString('zh-CN')}`}</span></p>`).join('')}<p>回想你看答案前记得怎样，再选一次难度：</p>${a.rating?`<p>已评级 · ${['','重新学习','吃力','想起来了','轻松'][a.rating]} · 下次 ${new Date(learningState().schedule[scheduleKey(a.itemId,a.kind)].due).toLocaleString('zh-CN')}</p>`:`<div class="row wrap">${[[1,'重新学习'],[2,'吃力'],[3,'想起来了'],[4,'轻松']].map(([v,t])=>`<button class="btn btn-ghost" data-act="rateRecall" data-id="${a.id}" data-rating="${v}">${t}</button>`).join('')}</div>`}</section>`;
}
// Fictional teaching examples: no personal data or operational instructions.
const SCENARIOS=[
 {id:'SCN-001',title:'信息还不完整',question:'虚构练习：一位访客说自己有预约，但当前无法确认预约信息。请写出还需确认的信息、职责内的下一步，以及需要转交的条件。',reference:'区分对方陈述与已确认信息；按适用流程核验预约与授权；说明当前不确定处及可行的下一步。不要凭一句保证替代核验。'},
 {id:'SCN-002',title:'只改变一个条件',question:'现在预约信息已确认，但访问区域是否获授权仍不明确。哪些行动可以保留，哪些判断需要重新核对？请说明原因。',reference:'预约与区域授权是不同条件。保留已经确认的事实，补核会改变决定的授权信息，在职责范围内协调；不要把预约成功等同于所有权限。'},
 {id:'SCN-003',title:'新信息改变优先次序',question:'又有新信息提示现场可能存在即时人身风险。你会先确认什么，怎样调整优先次序、请求适当支援，并确认交接完成？',reference:'先辨明风险与信息可信程度，依当前适用预案和职责及时升级、请求支援；说清已知与未知，记录关键行动并确认有人接手。不等待所有信息齐全才报告。'}
];
let scenarioState=null;
function viewScenario() {
 const s=scenarioState;if(!s)return '';const q=SCENARIOS[s.idx],a=s.attemptId?attemptById(s.attemptId):null;
 return `<section class="card"><h2>条件变式 · ${(s.step||0)+1}/3</h2><p class="tiny muted">虚构教学参考，不是正式SOP；与知识回忆分卡记录，不认证现实能力。</p><h3>${q.title}</h3><p>${q.question}</p>${!a?`<label for="scenarioAnswer">先独立组织回答</label><textarea class="answer" id="scenarioAnswer" maxlength="4000">${esc(s.draft||'')}</textarea><button class="btn btn-primary" data-act="scenarioSubmit">确认首次答案，再看参考</button>`:`<p class="preserve">我的首次答案：${esc(a.text)}</p><details ${s.hidden?'':'open'}><summary>参考与原因</summary><p>${q.reference}</p></details><button class="btn btn-soft" data-act="scenarioRetry">收起参考，重说一次</button>${s.hidden?`<textarea class="answer" id="scenarioRetryBox" maxlength="4000" placeholder="试说不计首次成绩；可按需另存订正">${esc(s.retry||'')}</textarea>`:''}<p>仅为个人回忆自评；不自动判断方案是否正确。</p>${a.rating?'<p>已记录情境复习卡</p>':`<div class="row wrap">${[[1,'还需练习'],[2,'吃力'],[3,'能独立说明'],[4,'轻松']].map(([v,t])=>`<button class="btn btn-ghost" data-act="scenarioRate" data-rating="${v}">${t}</button>`).join('')}</div>`}<button class="btn btn-primary" data-act="scenarioNext">${(s.step||0)<2?'改变条件，继续判断':'完成本轮'}</button>`}<button class="btn btn-ghost" data-act="scenarioExit">返回概览</button></section>`;
}

function storageSnapshot() {
 return Object.fromEntries(Object.values(LS).map(k=>[k,localStorage.getItem(k)]));
}
function writeSnapshot(snapshot) { for(const [k,v] of Object.entries(snapshot)) { if(!Object.values(LS).includes(k))continue; if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v); } }
function recoverTransaction() {
 const raw=localStorage.getItem('e118.transaction.v2');if(!raw)return;
 writeSnapshot(JSON.parse(raw));localStorage.removeItem('e118.transaction.v2');
}
function commitStorage(values,reason,keepBackup=true) {
 const before=storageSnapshot();
 // Abort without changes if a recovery copy cannot be persisted.
 if(keepBackup)localStorage.setItem('e118.rollback.v2',JSON.stringify({reason,at:Date.now(),snapshot:before}));
 localStorage.setItem('e118.transaction.v2',JSON.stringify(before));
 try {
  for(const [k,v] of Object.entries(values)) {if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(v));}
  localStorage.removeItem('e118.transaction.v2');
 } catch(e) {try {writeSnapshot(before);localStorage.removeItem('e118.transaction.v2');}catch(_){/* journal retained for recovery */}throw e;}
}
function saveLearningChange(fn) {
 const before=JSON.stringify(PH);
 try {fn();if(!saveProgress())throw new Error('学习记录未保存，请导出备份');if(typeof cloudTouch==='function')cloudTouch();}
 catch(e){PH=JSON.parse(before);throw e;}
}
function fullBackup() {
 return {
  schemaVersion:2,appVersion:APP_VERSION,bank:BANK,progress:PH,settings:ST,
  ...arenaBackupFields(),...quickHistoryBackupFields(),exportedAt:new Date().toISOString()
 };
}
function restoreBackup(j, owner = false) {
 if(!j||typeof j!=='object'||Array.isArray(j))throw new Error('备份格式错误');
 const values={},bank=j.bank?validateBank(j.bank,'备份恢复'):BANK;
 if(j.bank)values[LS.bank]=bankStorageValue(j.bank,bank);
 if(j.progress){
  values[LS.progress]=sanitizeProgress(j.progress);
  if(Object.keys(j.progress.cards||{}).length&&!Object.keys(values[LS.progress].cards).length)throw new Error('备份记录无效');
  values[LS.cloudOwner]=owner;
 }
 if(j.settings)values[LS.settings]=sanitizeSettings(j.settings);
 if(Object.hasOwn(j,'practiceArena'))values[LS.arena]=sanitizeArena(j.practiceArena);
 if(Object.hasOwn(j,'quickHistory'))values[LS.quickHistory]=sanitizeQuickHistory(j.quickHistory);
 if(!Object.keys(values).length)throw new Error('备份里没有可恢复的内容');
 values[LS.session]=null;commitStorage(values,'恢复备份');storageBlocked=false;
 BANK=bank;PH=values[LS.progress]||PH;ST=values[LS.settings]||ST;SES=null;scenarioState=null;saveScenario();quickInvalidate();arenaInvalidate();SIDX=null;
 if(Object.hasOwn(values,LS.quickHistory)){quickHistoryCache=null;quickRotationNotice='';}
 if(j.bank)qaReset();
 Object.keys(TOPIC_MAP).forEach(k=>delete TOPIC_MAP[k]);BANK.topics.forEach(t=>{TOPIC_MAP[t.id]=t;});
}
function learningAction(act) {
 const action=act.dataset.act;
 if(!['learnDue','learnRetest','learnNew','saveCorrection','rateRecall','scenarioStart','scenarioSubmit','scenarioRate','scenarioNext','scenarioRetry','scenarioExit','rollback'].includes(action))return false;
 try {
 if(action==='learnDue'||action==='learnRetest'||action==='learnNew'){
  ST.range=action==='learnDue'?'due':action==='learnRetest'?'retest':'all';ST.mode='write';ST.topic='';
  const ids=action==='learnDue'?dueIds():action==='learnRetest'?retestIds():BANK.items.filter(i=>!learningState().schedule[scheduleKey(i.id)]).map(i=>i.id);
  startSession(ids.slice(0,20));return true;
 }
 if(action==='saveCorrection'){saveLearningChange(()=>addCorrection(act.dataset.id,($('#correctionBox')||{}).value||''));SES.correctionDrafts||={};delete SES.correctionDrafts[act.dataset.id];saveSession();toast('订正已保存，24小时后进入复测');}
 if(action==='rateRecall')saveLearningChange(()=>rateAttempt(act.dataset.id,+act.dataset.rating));
 if(action==='scenarioStart'){const pending=SCENARIOS.findIndex(q=>{const c=learningState().schedule[scheduleKey(q.id,'scenario')];return c&&Date.parse(c.due)<=Date.now();});scenarioState=scenarioState||{idx:Math.max(0,pending),step:0,draft:''};saveScenario();go('#/scenario');return true;}
 if(action==='scenarioExit'){go('#/home');return true;}
 if(action==='scenarioRetry'){scenarioState.hidden=true;}
 if(action==='scenarioSubmit'){
  if(scenarioState.attemptId)return true;
  const text=($('#scenarioAnswer')||{}).value||'';if(!text.trim())throw new Error('先写下你的判断');
  let id;saveLearningChange(()=>{id=addAttempt(SCENARIOS[scenarioState.idx].id,'scenario',text,{g:0,pct:0}).id;});scenarioState.attemptId=id;scenarioState.draft='';
 }
 if(action==='scenarioRate')saveLearningChange(()=>rateAttempt(scenarioState.attemptId,+act.dataset.rating));
 if(action==='scenarioNext'){if((scenarioState.step||0)<2)scenarioState={idx:(scenarioState.idx+1)%3,step:(scenarioState.step||0)+1,draft:''};else{scenarioState=null;go('#/home');}}
 if(action==='rollback'){
  if(!confirm('恢复上次换库、导入或清空前的本机记录？当前记录会另存为回滚副本。'))return true;
  const previous=JSON.parse(localStorage.getItem('e118.rollback.v2')||'null');if(!previous)throw new Error('没有回滚副本');
  const j={};for(const [k,label] of [[LS.bank,'bank'],[LS.progress,'progress'],[LS.settings,'settings'],[LS.arena,'practiceArena'],[LS.quickHistory,'quickHistory']])if(previous.snapshot[k])j[label]=JSON.parse(previous.snapshot[k]);
  if(Object.hasOwn(previous.snapshot,LS.bank)&&previous.snapshot[LS.bank]===null)j.bank=DEFAULT_BANK;
  if(Object.hasOwn(previous.snapshot,LS.progress)&&previous.snapshot[LS.progress]===null)j.progress={};
  if(Object.hasOwn(previous.snapshot,LS.arena)&&previous.snapshot[LS.arena]===null)j.practiceArena=emptyArena();
  if(Object.hasOwn(previous.snapshot,LS.quickHistory)&&previous.snapshot[LS.quickHistory]===null)j.quickHistory={v:1,records:{}};
  const owner=previous.snapshot[LS.cloudOwner]?JSON.parse(previous.snapshot[LS.cloudOwner]):false;
  restoreBackup(j,owner||false);applyTheme();toast('已恢复上次操作前的记录');
 }
 saveScenario();render();
 } catch(e){toast(e.message||'操作失败，原记录保留',4000);}
 return true;
}

function knowledgeHTML(item) {
 const labels={conditions:'适用条件',rationale:'原因与依据',authority:'权限与升级',exceptions:'例外',sourceVersion:'来源版本',reviewedAt:'复核日期',contrast:'易混区别'};
 const fields=Object.entries(labels).filter(([k])=>(item.knowledge||{})[k]);
 return `<details class="knowledge"><summary>什么时候用、为什么、要注意什么</summary>${fields.length?fields.map(([k,l])=>`<p><b>${l}</b>：${rich(plainText(item.knowledge[k]),item)}</p>`).join(''):'<p class="muted">本条还没补充这些说明。请结合当前有效文件，确认自己可以处理的范围。</p>'}<p class="small">不确定时可以问自己：还需确认什么？先做什么？何时升级？如何确认完成？</p></details>`;
}

function saveScenario() {
 try {if(scenarioState)sessionStorage.setItem('e118.scenario.v2',JSON.stringify(scenarioState));else sessionStorage.removeItem('e118.scenario.v2');return true;}
 catch(e){toast('情境草稿未暂存，关闭或刷新可能丢失；已保存的首次答案不受影响',4000);return false;}
}
function loadScenario() {
 try {const s=JSON.parse(sessionStorage.getItem('e118.scenario.v2')||'null');
 if(!s||![0,1,2].includes(s.idx)||(s.draft||'').length>4000||(s.retry||'').length>4000)return null;
 if(s.attemptId&&!attemptById(s.attemptId))return null;return s;
 }catch(e){return null;}
}

function progressAction(fn) {
 const before=JSON.stringify(PH),session=JSON.stringify(SES);
 try {
  if(storageBlocked)throw new Error('原记录需要修复，请先导出备份');
  fn();commitStorage({[LS.progress]:PH,[LS.session]:SES},'作答',false);render();
 }catch(e){PH=JSON.parse(before);SES=JSON.parse(session);render();toast('本次未保存：'+e.message,4200);}
}
function giveUpAnswer() {
 progressAction(()=>{
  if(!SES || !itemById(SES.ids[SES.idx]) || SES.results[SES.ids[SES.idx]])return;
  const id=SES.ids[SES.idx],attempt=addAttempt(id,'recall','（未作答，直接看答案）',{g:0,pct:0},true);
  SES.results[id]={attemptId:attempt.id,g:0,pct:0,per:itemById(id).answer.map(()=>({score:0,hit:false})),auto:true,text:'（未作答）',day:todayKey()};
  recordAnswer(id,0,0);
 });
}
function learningHistoryHTML() {
 const rows=learningState().attempts.slice(-20).reverse();
 return `<section class="card"><h2>最近学习记录</h2><p class="tiny muted">显示最近20次；全部首次答案、订正与排程包含在完整JSON备份中。自评与文字分均不代表业务能力认证。</p>${rows.length?rows.map(a=>{const item=itemById(a.itemId),scenario=SCENARIOS.find(q=>q.id===a.itemId);return `<details class="knowledge"><summary>${esc(item?item.title:scenario?scenario.title:a.itemId)} · ${a.kind==='scenario'?'情境':'回忆'} · ${new Date(a.at).toLocaleString('zh-CN')}</summary><p>${a.assisted?'辅助完成':'首次独立作答'}${a.rating?` · 回忆评级 ${['','重新学习','吃力','想起来了','轻松'][a.rating]}`:' · 尚未安排复习'}</p><p class="preserve">${esc(a.text||'回忆自评，未记录原话')}</p>${a.corrections.map(c=>`<p class="preserve"><b>订正</b>：${esc(c.text)}<br>${c.resolvedBy?'已独立复测':`待复测 ${new Date(c.due).toLocaleString('zh-CN')}`}</p>`).join('')}${item?`<button class="btn btn-soft" data-act="practiceOne" data-id="${esc(a.itemId)}">重新独立练习</button>`:''}</details>`;}).join(''):'<p class="muted">还没有首次作答记录。</p>'}</section>`;
}
