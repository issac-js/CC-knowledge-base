/* Quick sessions use sessionStorage; rotation uses a separate localStorage key. PH/FSRS/cloud stay untouched. */
const QUICK_STORAGE = 'e118.quick.v1';
const QUICK_KINDS = {single:'单选',multi:'多选',judge:'判断'};
let quickState=null,quickNotice='',quickReturnFocus=null;
let quickFilters={topic:'all',kind:'all',purpose:'practice'};
function validateQuickQuestion(raw) {
  if(!raw||!validId(raw.id)||!Object.hasOwn(QUICK_KINDS,raw.kind))throw new Error('快练题号或题型无效');
  const out={id:raw.id,kind:raw.kind,topic:String(raw.topic||'')};
  for(const [key,limit] of [['question',1200],['plain',1200],['change',1200],['memory',400]]){
    if(typeof raw[key]!=='string'||!raw[key].trim()||raw[key].length>limit)throw new Error('快练缺少通俗解析或字段超限：'+raw.id);
    out[key]=raw[key];
  }
  if(!Array.isArray(raw.options)||raw.options.length<2||raw.options.length>6)throw new Error('快练选项数量无效');
  const seen=new Set();
  out.options=raw.options.map(o=>{
    if(!o||typeof o.id!=='string'||!/^[A-F]$/.test(o.id)||seen.has(o.id)||typeof o.text!=='string'||!o.text.trim()||o.text.length>1000||typeof o.reason!=='string'||!o.reason.trim()||o.reason.length>1200)throw new Error('快练选项或逐项解释无效');
    seen.add(o.id);return {id:o.id,text:o.text,reason:o.reason};
  });
  if(new Set(out.options.map(o=>o.text.trim())).size!==out.options.length)throw new Error('快练存在重复选项');
  if(!Array.isArray(raw.correct)||!raw.correct.length||new Set(raw.correct).size!==raw.correct.length||raw.correct.some(x=>!seen.has(x)))throw new Error('快练答案无效');
  if(raw.kind==='multi'?(raw.correct.length<2||raw.correct.length>=out.options.length):raw.correct.length!==1)throw new Error('快练答案与题型不匹配');
  if(raw.kind==='judge'&&(out.options.length!==2||out.options[0].text!=='正确'||out.options[1].text!=='错误'))throw new Error('判断题需使用正确/错误两个选项');
  out.correct=[...raw.correct].sort();
  if(raw.pointIds!=null&&(!Array.isArray(raw.pointIds)||raw.pointIds.length>512||raw.pointIds.some(x=>typeof x!=='string'||!/^(answer|steps|special):[0-9]+$/.test(x))))throw new Error('快练要点映射无效');
  out.pointIds=[...new Set(raw.pointIds||[])];out.mode=raw.mode==='source_memory'?'source_memory':raw.mode==='practical'?'practical':'authored';
  out.focus=typeof raw.focus==='string'?raw.focus:'';out.context=typeof raw.context==='string'?raw.context:'';out.reviewed=raw.reviewed===true;
  if(out.focus.length>24||out.context.length>200)throw new Error('快练重点或情境过长');
  if(!Array.isArray(raw.steps)||raw.steps.length<2||raw.steps.length>6||raw.steps.some(x=>typeof x!=='string'||!x.trim()||x.length>1000))throw new Error('快练判断步骤不完整');
  out.steps=[...raw.steps];
  if(out.mode==='practical'&&out.reviewed&&quickLanguageIssues(out).length)throw new Error('白话题需改写：'+quickLanguageIssues(out).join('；'));
  return out;
}
function validateItemQuick(raw,item) {
  if(!raw)return null;
  if(typeof raw!=='object'||raw.sourceText!==itemSourceText(item))throw new Error('快练题对应的原文已变化，请复核后更新：'+item.id);
  if(!Array.isArray(raw.questions)||!raw.questions.length||raw.questions.length>512)throw new Error('每条知识最多512道来源绑定快练题');
  const questions=raw.questions.map(validateQuickQuestion);
  const validPoints=new Set(quickSourcePoints(item).map(p=>p.id));
  if(questions.some(q=>q.pointIds.some(id=>!validPoints.has(id))))throw new Error('快练映射了不存在的原文要点：'+item.id);
  if(new Set(questions.map(q=>q.id)).size!==questions.length)throw new Error('同一知识条目的快练题号重复');
  return {sourceText:raw.sourceText,questions};
}
function quickPool() {
  const out=QUICK_BASE.map(raw=>({...validateQuickQuestion(raw),topicLabel:QUICK_TOPICS[raw.topic],sourceLabel:'基础判断练习 · 虚构场景',originItemId:null}));
  for(const item of BANK.items){
    const embedded=DEFAULT_BANK.items.find(x=>x.id===item.id);
    const packs=[embedded&&embedded.quickQuiz,item.quickQuiz].filter(pack=>pack&&pack.sourceText===itemSourceText(item));
    const merged=new Map();for(const pack of packs)for(const raw of pack.questions)merged.set(raw.id,raw);
    for(const raw of merged.values())out.push({...validateQuickQuestion(raw),id:'P:'+item.id+':'+raw.id,topic:'bank-'+item.topic,topicLabel:'题库 · '+topicName(item.topic),sourceLabel:'本机题库 · '+item.title,originItemId:item.id});
  }
  return out;
}
function quickCorrect(q,picks) {
  return Array.isArray(picks)&&picks.length===q.correct.length&&new Set(picks).size===picks.length&&q.correct.every(id=>picks.includes(id));
}
function quickPlan(pool,topic='all',kind='all',now=Date.now()) {
  quickHistory(true);
  const eligible=quickEligible(pool,topic,kind),fresh=eligible.filter(q=>!quickSeen(q));
  const balanced=(qs,n)=>{
    const out=[];for(const k of Object.keys(QUICK_KINDS))out.push(...shuffle(qs.filter(q=>q.kind===k)).slice(0,2));
    if(out.length<n){const ids=new Set(out.map(q=>q.id));out.push(...shuffle(qs.filter(q=>!ids.has(q.id))).slice(0,n-out.length));}
    return shuffle(out).slice(0,n);
  };
  // Finish all unseen questions in the selected scope before automatic repeats.
  if(fresh.length)return (kind==='all'?balanced(fresh,6):shuffle(fresh).slice(0,6)).map(q=>q.id);
  const old=shuffle(eligible).sort((a,b)=>quickSeen(a).last-quickSeen(b).last);
  const dueWrong=old.filter(q=>!quickSeen(q).correct&&now-quickSeen(q).last>=86400000).slice(0,2);
  const ids=new Set(dueWrong.map(q=>q.id));
  return [...dueWrong,...old.filter(q=>!ids.has(q.id))].slice(0,6).map(q=>q.id);
}

function quickSanitizeSession(raw,pool=quickPool()) {
  if(!raw||raw.v!==1||!Array.isArray(raw.ids)||!raw.ids.length||raw.ids.length>6||new Set(raw.ids).size!==raw.ids.length||!Number.isInteger(raw.idx)||raw.idx<0||raw.idx>raw.ids.length||!Array.isArray(raw.signatures)||!Array.isArray(raw.answers)||!Array.isArray(raw.selected))throw new Error('快练暂存无效');
  const byId=new Map(pool.map(q=>[q.id,q]));
  if(raw.signatures.length!==raw.ids.length||raw.ids.some((id,i)=>!byId.has(id)||raw.signatures[i]!==JSON.stringify(byId.get(id))))throw new Error('快练题目或来源已更新，请开始新一轮');
  if(raw.answers.length!==raw.idx&&raw.answers.length!==raw.idx+1)throw new Error('快练进度无效');
  if(raw.answers.length>raw.ids.length)throw new Error('快练答案数量无效');
  const validPicks=(q,picks)=>Array.isArray(picks)&&picks.length>0&&new Set(picks).size===picks.length&&picks.every(x=>q.options.some(o=>o.id===x))&&(q.kind==='multi'||picks.length===1);
  raw.answers.forEach((a,i)=>{if(!a||a.id!==raw.ids[i]||!validPicks(byId.get(a.id),a.picks))throw new Error('快练首次选择无效');});
  if(raw.idx<raw.ids.length&&raw.selected.length&&!validPicks(byId.get(raw.ids[raw.idx]),raw.selected))throw new Error('快练选项无效');
  const purpose=raw.purpose??(raw.ids.some(id=>byId.get(id).mode==='source_memory')?'reference':'practice');
  const allowed=new Set(quickPurposePool(pool,purpose).map(q=>q.id));
  if(!['practice','reference'].includes(purpose)||raw.ids.some(id=>!allowed.has(id)))throw new Error('练习方式已更新，请重新选题；主学习记录不受影响。');
  const topic=pool.some(q=>q.topic===raw.topic)?raw.topic:'all';
  const kind=Object.hasOwn(QUICK_KINDS,raw.kind)?raw.kind:'all';
  return {v:1,purpose,topic,kind,ids:[...raw.ids],signatures:[...raw.signatures],idx:raw.idx,selected:raw.answers[raw.idx]?[...raw.answers[raw.idx].picks]:[...raw.selected],answers:raw.answers.map(a=>({id:a.id,picks:[...a.picks]}))};
}
function quickPersist() {
  try{if(quickState)sessionStorage.setItem(QUICK_STORAGE,JSON.stringify(quickState));else sessionStorage.removeItem(QUICK_STORAGE);quickNotice='';return true;}
  catch(e){quickNotice='这轮暂存失败，刷新或关闭后可能无法恢复；已保存的学习记录不受影响。';return false;}
}
function quickRestore() {
  try{const text=sessionStorage.getItem(QUICK_STORAGE);if(!text)return null;if(text.length>250000)throw new Error('快练暂存过大');return quickSanitizeSession(JSON.parse(text));}
  catch(e){quickNotice='本轮暂存无法恢复或题目已更新，请开始新一轮。';return null;}
}
function quickStart(ids) {
  const pool=quickPool(),byId=new Map(pool.map(q=>[q.id,q]));
  const chosen=ids||quickPlan(quickPurposePool(pool,quickFilters.purpose),quickFilters.topic,quickFilters.kind);
  if(!chosen.length){quickNotice='这个范围暂无已审核快练题，换个范围试试。';return;}
  if(chosen.some(id=>!byId.has(id))||chosen.length>6||new Set(chosen).size!==chosen.length)throw new Error('快练范围无效');
  const {topic,kind}=quickFilters;
  quickState={v:1,purpose:ids?(chosen.some(id=>byId.get(id).mode==='source_memory')?'reference':'practice'):quickFilters.purpose,topic,kind,ids:chosen,signatures:chosen.map(id=>JSON.stringify(byId.get(id))),idx:0,selected:[],answers:[]};quickFilters.purpose=quickState.purpose;quickPersist();
}
function quickSubmit() {
  if(!quickState||quickState.idx>=quickState.ids.length||quickState.answers[quickState.idx])return false;
  if(!quickState.selected.length){quickNotice='先选答案，再提交。多选题要选全且不多选。';return false;}
  const q=quickPool().find(q=>q.id===quickState.ids[quickState.idx]);
  if(!q)throw new Error('题目已更新，请开始新一轮');
  quickState.answers.push({id:q.id,picks:[...quickState.selected].sort()});quickRecord(q,quickState.selected);quickPersist();return true;
}
function quickEntryHTML() {
  return `<section class="card quick-entry"><div><h2>快速刷题</h2><p>每题只问一件事：谁负责、要做什么、多少或什么时候。</p></div><button class="btn btn-primary" data-act="quizOpen">打开快速刷题</button></section>`;
}
function quickExplanation(q,answer,withId=true) {
  const correct=quickCorrect(q,answer.picks);
  const item=q.originItemId?itemById(q.originItemId):null;
  const evidence=item?quickSourcePoints(item).filter(p=>(q.pointIds||[]).includes(p.id)):[];
  const formatted=text=>rich(text,item||{keywords:q.memory.split(/[，。、；→]/).map(x=>x.trim()).filter(x=>x.length>=3)});
  return `<section class="quick-explanation" aria-label="答案与解析"><h3 ${withId?'id="quickResultTitle" tabindex="-1"':''}>${correct?'本题答对':'本题需要再练'} · 正确答案 ${q.correct.map(x=>esc(x)).join('、')}</h3><p class="study-memory"><b>一句白话：</b>${formatted(q.plain)}</p><h4>怎么判断</h4><ol>${q.steps.map(s=>`<li>${formatted(s)}</li>`).join('')}</ol><details class="quick-option-reasons" open><summary>每个选项为什么对或错</summary>${q.options.map(o=>`<p><b>${o.id} · ${q.correct.includes(o.id)?'应选':'不选'}：</b>${formatted(o.reason)}</p>`).join('')}</details><p class="study-watch"><b>条件变了怎么办：</b>${formatted(q.change)}</p><p class="study-memory"><b>记住一句：</b>${formatted(q.memory)}</p><p class="tiny muted">来源：${esc(q.sourceLabel)}。${item?'请结合本条完整原文与当前有效规则复核。':'用于练基础判断，具体工作以当前有效流程和授权为准。'}</p>${item?`<details><summary>对照本题来源${evidence.length?'要点':'原文'}</summary><ul>${(evidence.length?evidence:item.answer).map(b=>`<li>${formatted(b.text)}</li>`).join('')}</ul></details>`:''}</section>`;
}
function quickBodyHTML() {
  const allPool=quickPool(),pool=quickPurposePool(allPool,quickState?.purpose||quickFilters.purpose),s=quickState;
  if(!s){
    const topics=new Map(pool.map(q=>[q.topic,q.topicLabel]));
    const count=pool.filter(q=>(quickFilters.topic==='all'||q.topic===quickFilters.topic)&&(quickFilters.kind==='all'||q.kind===quickFilters.kind)).length;
    return `<section><h3 id="quickQuestionTitle" tabindex="-1">先选练什么</h3>${quickPurposeTabsHTML()}<p>${quickFilters.purpose==='practice'?'白话快练：直接练业务判断，重点清楚。':'原文核对：可选的精确记忆练习，不要求初学者先做。'}</p><p class="small muted">当前模式 ${pool.length} 题。${quickFilters.purpose==='practice'?'未审核或仍像模板的业务题不会自动混入。':''}</p><label for="quickTopic">主题</label><select id="quickTopic"><option value="all">全部主题</option>${[...topics].map(([k,v])=>`<option value="${esc(k)}" ${quickFilters.topic===k?'selected':''}>${esc(v)}</option>`).join('')}</select><label for="quickKind">题型</label><select id="quickKind"><option value="all">混合：优先未练，兼顾题型</option>${Object.entries(QUICK_KINDS).map(([k,v])=>`<option value="${k}" ${quickFilters.kind===k?'selected':''}>${v}</option>`).join('')}</select>${quickCoverageHTML(allPool)}<p class="small muted">${count} 题可选。优先未练；范围练完后按最久未练轮换，已到一天的错题每轮最多优先2题。多选题选全且不多选；提交前可调整，提交后保留首次选择。题号与最近结果记在本机，不改变原有正确率和复习时间。</p><button class="btn btn-primary" data-act="quizStart" ${count?'':'disabled'}>开始快练</button><button class="btn btn-ghost btn-sm" data-act="quizResetRotation">重新开始轮换</button></section>`;
  }
  const byId=new Map(pool.map(q=>[q.id,q]));
  if(s.idx>=s.ids.length){
    const right=s.answers.filter(a=>quickCorrect(byId.get(a.id),a.picks)).length,wrong=s.answers.length-right;
    return `<section><h3 id="quickQuestionTitle" tabindex="-1">本轮完成 · ${right}/${s.ids.length} 题答对</h3>${quickCoverageHTML(allPool)}<p>选对是理解练习的一步；收起答案后，试着自己说明判断理由。</p><div class="row wrap"><button class="btn btn-primary" data-act="quizRestart">再来一轮</button><button class="btn btn-soft" data-act="quizRetry" ${wrong?'':'disabled'}>只重练错题 ${wrong}</button><button class="btn btn-ghost" data-act="quizClear">重新选范围</button></div>${s.answers.map(a=>{const q=byId.get(a.id);return `<details class="knowledge"><summary>${quickCorrect(q,a.picks)?'答对':'再练'} · ${esc(q.question)}</summary><p>首次选择：${a.picks.join('、')}</p>${quickExplanation(q,a,false)}</details>`;}).join('')}</section>`;
  }
  const q=byId.get(s.ids[s.idx]),a=s.answers[s.idx];
  return `<article><div class="quick-meta"><span>${s.idx+1}/${s.ids.length} · ${QUICK_KINDS[q.kind]}</span><span>${s.purpose==='reference'?'原文核对':'白话快练'}</span></div><p class="tiny muted">${esc(q.topicLabel)}</p>${q.focus?`<p class="quick-focus"><b>本题重点：</b>${esc(q.focus)}</p>`:''}${q.context?`<p class="quick-context">${esc(q.context)}</p>`:''}<h3 id="quickQuestionTitle" tabindex="-1">${esc(q.question)}</h3><p class="small muted">${q.kind==='multi'?'多选：选全且不多选。':'请选择一个答案。'}${a?'已提交，首次选择已保留。':'选好后再提交，答案随后显示。'}</p><fieldset class="quick-options" ${a?'disabled':''}><legend class="sr-only">${QUICK_KINDS[q.kind]}答案选项</legend>${q.options.map(o=>`<label class="quick-option ${a?(q.correct.includes(o.id)?'quick-right':a.picks.includes(o.id)?'quick-wrong':''):''}"><input type="${q.kind==='multi'?'checkbox':'radio'}" name="quickChoice" value="${o.id}" ${s.selected.includes(o.id)?'checked':''}><span><b>${o.id}.</b> ${esc(o.text)}${a?`<small>${q.correct.includes(o.id)?'正确选项':a.picks.includes(o.id)?'本次误选':'非正确选项'}</small>`:''}</span></label>`).join('')}</fieldset>${a?quickExplanation(q,a):''}<div class="quick-bottom"><button class="btn btn-ghost" data-act="quizClose">暂停，稍后继续</button>${a?`<button class="btn btn-primary" data-act="quizNext">${s.idx===s.ids.length-1?'查看本轮结果':'下一题'}</button>`:`<button class="btn btn-primary" data-act="quizSubmit">提交答案</button>`}</div></article>`;
}
function quickRender(focusOption) {
  const body=document.getElementById('quickBody'),scroll=body.scrollTop;
  body.innerHTML=(quickRotationNotice?`<p class="study-watch" role="status">${esc(quickRotationNotice)}</p>`:'')+(quickNotice?`<p class="study-watch" role="status">${esc(quickNotice)}</p>`:'')+quickBodyHTML();
  if(focusOption){body.querySelector(`input[value="${focusOption}"]`)?.focus({preventScroll:true});body.scrollTop=scroll;}
}
function quickOpen() {
  const dialog=document.getElementById('quickDialog');quickReturnFocus=document.activeElement;
  quickHistory(true);
  if(quickState){try{quickState=quickSanitizeSession(quickState);}catch(e){quickState=null;quickNotice=e.message;}}
  if(quickState){const {topic,kind,purpose}=quickState;quickFilters={topic,kind,purpose};}
  quickRender();if(!dialog.open)dialog.showModal();document.body.classList.add('quick-open');
}
function quickClose() {document.getElementById('quickDialog').close();}
function quickInvalidate() {
  quickState=null;quickPersist();
  const dialog=document.getElementById('quickDialog');if(dialog&&dialog.open)quickClose();
}
function quickAction(act) {
  const action=act.dataset.act;if(!action||!action.startsWith('quiz'))return false;
  try{
    if(action==='quizOpen'){quickOpen();return true;}
    if(action==='quizClose'){quickClose();return true;}
    if(action==='quizPurpose'){quickFilters.purpose=act.dataset.purpose==='reference'?'reference':'practice';quickFilters.topic='all';quickFilters.kind='all';quickState=null;quickPersist();}
    if(action==='quizResetRotation')quickResetHistory();
    if(action==='quizExportCoverage'){const c=quickCoverage();download(new Blob([JSON.stringify({items:c.items,withQuestions:c.withQuestions,points:c.points,mapped:c.mapped,rows:c.rows.map(({title,...r})=>r)},null,2)],{type:'application/json'}),'快练覆盖清单.json');return true;}
    if(action==='quizStart')quickStart();
    if(action==='quizSubmit'){quickSubmit();}
    if(action==='quizNext'&&quickState&&quickState.answers[quickState.idx]){quickState.idx++;quickState.selected=[];quickPersist();}
    if(action==='quizClear') {quickState=null;quickPersist();}
    if(action==='quizRestart')quickStart();
    if(action==='quizRetry'&&quickState){const byId=new Map(quickPool().map(q=>[q.id,q]));quickStart(quickState.answers.filter(a=>!quickCorrect(byId.get(a.id),a.picks)).map(a=>a.id));}
    quickRender();document.getElementById(action==='quizSubmit'&&quickState?.answers[quickState.idx]?'quickResultTitle':'quickQuestionTitle')?.focus();
  }catch(e){quickNotice=e.message||'本轮操作失败，已有学习记录保留。';quickRender();}
  return true;
}
function quickChange(e) {
  if(e.target.id==='quickTopic'||e.target.id==='quickKind'){
    quickFilters[e.target.id==='quickTopic'?'topic':'kind']=e.target.value;quickRender();document.getElementById(e.target.id)?.focus();return true;
  }
  if(e.target.name!=='quickChoice')return false;
  if(!quickState||quickState.answers[quickState.idx])return true;
  const q=JSON.parse(quickState.signatures[quickState.idx]);if(!q.options.some(o=>o.id===e.target.value))return true;
  quickState.selected=q.kind==='multi'?(e.target.checked?[...new Set([...quickState.selected,e.target.value])]:quickState.selected.filter(x=>x!==e.target.value)):[e.target.value];
  const hadNotice=!!quickNotice;
  // The native checked state already reflects the choice. Keep focus and scroll in place.
  if(!quickPersist()||hadNotice)quickRender(e.target.value);
  return true;
}
function bindQuickDialog() {
  document.getElementById('quickDialog').addEventListener('close',()=>{document.body.classList.remove('quick-open');if(quickReturnFocus?.isConnected)quickReturnFocus.focus();});
}
