/* Separate local rotation metadata. No answers/source text, PH, FSRS or cloud writes. */
const QUICK_HISTORY_STORAGE='e118.quick-history.v1';
let quickHistoryCache=null,quickRotationNotice='';
function quickVersion(q) {
  const canonical=value=>Array.isArray(value)?'['+value.map(canonical).join(',')+']':value&&typeof value==='object'?'{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}':JSON.stringify(value);
  const text=canonical(q);let x=2166136261,y=2246822507;
  for(let i=0;i<text.length;i++){x=Math.imul(x^text.charCodeAt(i),16777619);y=Math.imul(y^text.charCodeAt(i),3266489909);}
  return (x>>>0).toString(16).padStart(8,'0')+(y>>>0).toString(16).padStart(8,'0');
}
function quickHistory() {
  if(quickHistoryCache)return quickHistoryCache;
  quickHistoryCache=Object.create(null);
  try{
    const text=localStorage.getItem(QUICK_HISTORY_STORAGE);if(!text)return quickHistoryCache;
    if(text.length>6000000)throw Error('rotation too large');
    const raw=JSON.parse(text);if(raw.v!==1||!raw.records||typeof raw.records!=='object'||Array.isArray(raw.records))throw Error('rotation invalid');
    for(const [id,r] of Object.entries(raw.records).slice(0,50000)){
      if(id.length>160||!r||!/^[0-9a-f]{16}$/.test(r.version)||!Number.isFinite(r.last)||r.last<0||!Number.isInteger(r.count)||r.count<1||typeof r.correct!=='boolean')continue;
      quickHistoryCache[id]={version:r.version,last:r.last,count:Math.min(r.count,1000000),correct:r.correct};
    }
  }catch(e){quickRotationNotice='轮换记录暂时无法读取，本次会重新计算未练题；主学习记录不受影响。';}
  return quickHistoryCache;
}
function quickSeen(q,history=quickHistory()) {const r=history[q.id];return r&&r.version===quickVersion(q)?r:null;}
function quickRecord(q,picks,now=Date.now()) {
  const history=quickHistory(),old=quickSeen(q,history);
  history[q.id]={version:quickVersion(q),last:now,count:(old?old.count:0)+1,correct:quickCorrect(q,picks)};
  try{
    if(Object.keys(history).length>50000){const active=new Set(quickPool().map(x=>x.id));for(const id of Object.keys(history))if(!active.has(id))delete history[id];}
    localStorage.setItem(QUICK_HISTORY_STORAGE,JSON.stringify({v:1,records:history}));quickRotationNotice='';return true;
  }catch(e){quickRotationNotice='轮换记忆未能保存。当前仍可练习，关闭后可能重复；不影响已保存的学习记录。';return false;}
}
function quickResetHistory(confirmFirst=true) {
  if(confirmFirst&&!confirm('重新开始快练轮换？只清除已练题号和最近结果，不影响主学习记录。'))return false;
  try{localStorage.removeItem(QUICK_HISTORY_STORAGE);quickHistoryCache=Object.create(null);quickRotationNotice='';return true;}
  catch(e){quickRotationNotice='轮换记录未能清除，请检查浏览器存储。';return false;}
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
  const rows=BANK.items.map(item=>{
    const points=quickSourcePoints(item),questions=pool.filter(q=>q.originItemId===item.id),mapped=new Set(questions.flatMap(q=>q.pointIds||[]));
    return {id:item.id,title:item.title,topic:item.topic,questions:questions.length,points:points.length,mapped:points.filter(p=>mapped.has(p.id)).length,unmapped:points.filter(p=>!mapped.has(p.id)).map(p=>p.id)};
  });
  return {items:rows.length,withQuestions:rows.filter(r=>r.questions>0).length,points:rows.reduce((n,r)=>n+r.points,0),mapped:rows.reduce((n,r)=>n+r.mapped,0),rows};
}
function quickCoverageHTML(pool) {
  const c=quickCoverage(pool),stats=quickRotationStats(pool,quickFilters.topic,quickFilters.kind);
  return `<section class="quick-coverage"><p><b>当前范围：</b>${stats.total} 题 · 已练 ${stats.seen} · 未练 ${stats.unseen} · 最近答错 ${stats.wrong}</p><p><b>知识库覆盖：</b>有快练题的条目 ${c.withQuestions}/${c.items} · 已映射原文要点 ${c.mapped}/${c.points}</p><p class="tiny muted">要点按答案、步骤、例外逐段统计。来源绑定不等于语义已审核，做过题不等于掌握。基础判断题不计入知识库覆盖。</p><details><summary>查看每条覆盖情况与缺口</summary><ul class="quick-coverage-list">${c.rows.map(r=>`<li>${esc(r.title)}：${r.questions}题；原文要点 ${r.mapped}/${r.points}${r.unmapped.length?' · 待补 '+r.unmapped.length:' · 已映射全部段落'}</li>`).join('')}</ul><button class="btn btn-ghost btn-sm" data-act="quizExportCoverage">导出覆盖清单（本机）</button></details></section>`;
}
