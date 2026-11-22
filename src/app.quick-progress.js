/* Separate local rotation metadata. No answers/source text, PH, FSRS or cloud writes. */
const QUICK_HISTORY_STORAGE=LS.quickHistory;
let quickHistoryCache=null,quickHistoryRaw,quickRotationNotice='';
function quickVersion(q) {
  const canonical=value=>Array.isArray(value)?'['+value.map(canonical).join(',')+']':value&&typeof value==='object'?'{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}':JSON.stringify(value);
  const text=canonical(q);let x=2166136261,y=2246822507;
  for(let i=0;i<text.length;i++){x=Math.imul(x^text.charCodeAt(i),16777619);y=Math.imul(y^text.charCodeAt(i),3266489909);}
  return (x>>>0).toString(16).padStart(8,'0')+(y>>>0).toString(16).padStart(8,'0');
}
function sanitizeQuickHistory(raw) {
  if(raw?.v!==1||!raw.records||typeof raw.records!=='object'||Array.isArray(raw.records))throw Error('快练轮换记录格式无效');
  const entries=Object.entries(raw.records);
  if(entries.length>50000)throw Error('快练轮换记录超过上限');
  const records=Object.create(null);
  for(const [id,r] of entries){
    if(!id||id.length>160||!r||!/^[0-9a-f]{16}$/.test(r.version)||!Number.isFinite(r.last)||r.last<0||!Number.isInteger(r.count)||r.count<1||typeof r.correct!=='boolean')continue;
    records[id]={version:r.version,last:r.last,count:Math.min(r.count,1000000),correct:r.correct};
  }
  if(entries.length&&!Object.keys(records).length)throw Error('备份中没有有效的快练轮换记录');
  return {v:1,records};
}
function quickHistory(refresh=false) {
  if(quickHistoryCache&&!refresh)return quickHistoryCache;
  try{
    const text=localStorage.getItem(QUICK_HISTORY_STORAGE);
    if(!quickHistoryCache||text!==quickHistoryRaw){
      quickHistoryCache=text?sanitizeQuickHistory(JSON.parse(text)).records:Object.create(null);
      quickHistoryRaw=text;
      quickRotationNotice='';
    }
  }catch(e){
    quickHistoryRaw=undefined;
    quickRotationNotice='暂时无法读取轮换记录，已保留原记录。当前仍可练习。';
    if(refresh)return null;
    quickHistoryCache||=Object.create(null);
  }
  return quickHistoryCache;
}
function quickSeen(q,history=quickHistory()) {const r=history[q.id];return r&&r.version===quickVersion(q)?r:null;}
function quickRecord(q,picks,now=Date.now()) {
  // Refresh before writing so a tab with an old cache preserves later answers from other tabs.
  const stored=quickHistory(true),history=stored||(quickHistoryCache||=Object.create(null)),old=quickSeen(q,history);
  history[q.id]={version:quickVersion(q),last:now,count:(old?old.count:0)+1,correct:quickCorrect(q,picks)};
  if(!stored)return false;
  try{
    if(Object.keys(history).length>50000){const active=new Set(quickPool().map(x=>x.id));for(const id of Object.keys(history))if(!active.has(id))delete history[id];}
    const raw=JSON.stringify({v:1,records:history});
    localStorage.setItem(QUICK_HISTORY_STORAGE,raw);quickHistoryRaw=raw;quickRotationNotice='';return true;
  }catch(e){quickRotationNotice='轮换记忆未能保存。当前仍可练习，关闭后可能重复；不影响已保存的学习记录。';return false;}
}
function quickResetHistory(confirmFirst=true) {
  if(confirmFirst&&!confirm('重新开始快练轮换？只清除已练题号和最近结果，不影响主学习记录。'))return false;
  try{localStorage.removeItem(QUICK_HISTORY_STORAGE);quickHistoryCache=Object.create(null);quickHistoryRaw=null;quickRotationNotice='';return true;}
  catch(e){quickRotationNotice='轮换记录未能清除，请检查浏览器存储。';return false;}
}
function quickHistoryBackupFields() {
  const records=quickHistory(true);
  if(records)return {quickHistory:{v:1,records}};
  try {return {quickHistoryRepair:localStorage.getItem(QUICK_HISTORY_STORAGE)};}
  catch(e) {return {};}
}
function quickEligible(pool,topic='all',kind='all'){return pool.filter(q=>(topic==='all'||q.topic===topic)&&(kind==='all'||q.kind===kind));}
function quickRotationStats(pool,topic='all',kind='all') {
  const qs=quickEligible(pool,topic,kind),seen=qs.filter(q=>quickSeen(q));
  return {total:qs.length,seen:seen.length,unseen:qs.length-seen.length,wrong:seen.filter(q=>!quickSeen(q).correct).length};
}
function quickSourcePoints(item) {
  return ['answer','steps','special'].flatMap(section=>(item[section]||[]).map((b,index)=>({id:section+':'+index,section,index,text:String(typeof b==='string'?b:b.text||b.body||'').trim()})).filter(p=>p.text));
}
function quickCoverage(pool=quickPool()) {
  const byItem=new Map();
  for(const q of pool){
    if(!q.originItemId)continue;
    if(!byItem.has(q.originItemId))byItem.set(q.originItemId,[]);
    byItem.get(q.originItemId).push(q);
  }
  const rows=BANK.items.map(item=>{
    const points=quickSourcePoints(item),questions=byItem.get(item.id)||[],mapped=new Set(questions.flatMap(q=>q.pointIds||[]));
    const ready=questions.filter(quickPracticeReady),readyMapped=new Set(ready.flatMap(q=>q.pointIds||[])),reference=questions.filter(q=>q.mode==='source_memory'),referenceMapped=new Set(reference.flatMap(q=>q.pointIds||[]));
    return {pendingQuestions:questions.length-ready.length-reference.length,practicalUnmapped:points.filter(p=>!readyMapped.has(p.id)).map(p=>p.id),referenceMapped:points.filter(p=>referenceMapped.has(p.id)).length,referenceQuestions:reference.length,practicalQuestions:ready.length,practicalMapped:points.filter(p=>readyMapped.has(p.id)).length,id:item.id,title:item.title,topic:item.topic,questions:questions.length,points:points.length,mapped:points.filter(p=>mapped.has(p.id)).length,unmapped:points.filter(p=>!mapped.has(p.id)).map(p=>p.id)};
  });
  return {referenceMapped:rows.reduce((n,r)=>n+r.referenceMapped,0),practicalItems:rows.filter(r=>r.practicalQuestions).length,practicalMapped:rows.reduce((n,r)=>n+r.practicalMapped,0),items:rows.length,withQuestions:rows.filter(r=>r.questions>0).length,points:rows.reduce((n,r)=>n+r.points,0),mapped:rows.reduce((n,r)=>n+r.mapped,0),rows};
}
function quickCoverageHTML(pool) {
  const c=quickCoverage(pool),stats=quickRotationStats(quickPurposePool(pool,quickFilters.purpose),quickFilters.topic,quickFilters.kind);
  return `<section class="quick-coverage"><p><b>当前范围：</b>${stats.total} 题 · 已练 ${stats.seen} · 未练 ${stats.unseen} · 最近答错 ${stats.wrong}</p><p><b>知识库白话题：</b>${c.practicalItems}/${c.items} 条已配题 · 已映射 ${c.practicalMapped}/${c.points} 段</p><p class="tiny muted">白话题须经内容审核。原文核对另有 ${c.referenceMapped}/${c.points} 段映射，不能拿来填充白话题覆盖。做过题不等于掌握。</p><details><summary>查看每条覆盖情况与缺口</summary><ul class="quick-coverage-list">${c.rows.map(r=>`<li>${esc(r.title)}：白话 ${r.practicalQuestions}题、${r.practicalMapped}/${r.points}段；原文核对 ${r.referenceQuestions}题、待审 ${r.pendingQuestions}题${r.practicalUnmapped.length?' · 白话待补 '+r.practicalUnmapped.length+'段':' · 白话已配齐段落'}</li>`).join('')}</ul><button class="btn btn-ghost btn-sm" data-act="quizExportCoverage">导出覆盖清单（本机）</button></details></section>`;
}

function quickLanguageIssues(q) {
 const errors=[],bad=/逐字一致|原文片段|空缺处|空缺部分|第\s*[0-9一二三四五六七八九十]+\s*条|这一部分原文|____|原文核对|下面的片段|对照[「“]/;
 if(!q.question||q.question.length>90||bad.test(q.question))errors.push('题干需独立、简短，不能依赖原文位置');
 if(!q.focus||q.focus.trim().length<2||q.focus.length>24)errors.push('缺少单一重点');
 if((q.context||'').length>200)errors.push('情境太长');
 const teaching=[q.plain,q.memory,...(q.steps||[]),...q.options.map(o=>o.reason)];
 if(teaching.some(t=>/逐字|把选项放回|原文写法|本处空缺|原文应为|本条指定部分未列出|这是本条指定部分|被替换了|只判断原文/.test(t)))errors.push('解析仍是字面比对');
 if(bad.test(q.context||''))errors.push('情境仍依赖原文位置');
 if(q.options.some(o=>o.text.length>160||/原文此处为空|原文没有此项|此处未列出|本题无需对照|本段原文没有/.test(o.text)))errors.push('选项需要实际含义');
 if(q.kind==='single'&&q.options.some(o=>q.correct.includes(o.id)&&o.text.length>=2&&((q.focus||'')+(q.context||'')).includes(o.text)))errors.push('重点或情境泄露答案');
 return errors;
}
function quickPracticeReady(q) {return !q.originItemId || q.mode==='practical'&&q.reviewed&&!quickLanguageIssues(q).length;}
function quickPurposePool(pool,purpose='practice') {return pool.filter(q=>purpose==='reference'?q.mode==='source_memory':quickPracticeReady(q));}
function quickPurposeTabsHTML() {return `<div class="row wrap quick-purpose" role="group" aria-label="选择练习方式"><button class="btn ${quickFilters.purpose==='practice'?'btn-primary':'btn-ghost'}" data-act="quizPurpose" data-purpose="practice" aria-pressed="${quickFilters.purpose==='practice'}">白话快练</button><button class="btn ${quickFilters.purpose==='reference'?'btn-primary':'btn-ghost'}" data-act="quizPurpose" data-purpose="reference" aria-pressed="${quickFilters.purpose==='reference'}">原文核对（可选）</button></div>`;}
