/* Beginner explanations are additive. The original source stays available in full. */
const PLAIN_GLOSSARY = [
  ['前置审批','事先获批'],['核验','核对确认'],['载明','写明'],['调阅','按规定查看'],
  ['留存备案','保存记录以便查证'],['备案留存','保存记录以便查证'],['归口部门','负责这件事的部门'],
  ['闭环','确认事情有人接手并有结果'],['适用情形','适用的情况'],['权限范围','获准处理的范围'],
  ['前提条件','先要满足的条件'],['复核','再次核对'],['原始凭证','最初的证明材料']
];
function plainText(text) {
  let s=String(text || '');
  for(const [term,plain] of PLAIN_GLOSSARY)s=s.split(term).join(plain);
  return s;
}
function itemSourceText(item) {
  return JSON.stringify({question:String(item.question||''),answer:(item.answer||[]).map(b=>String(b.text||'').trim()),steps:(item.steps||[]).map(b=>String(b.text||'').trim()),special:(item.special||[]).map(b=>String(b.text||'').trim())});
}
function validatePlainGuide(raw,item) {
  if(!raw)return null;
  if(typeof raw!=='object'||raw.sourceText!==itemSourceText(item))throw new Error('白话解释对应的原文已变化，请复核后更新：'+item.id);
  const out={sourceText:raw.sourceText};
  for(const k of ['summary','why','example','memory','watch']){
    if(raw[k]!=null&&(typeof raw[k]!=='string'||raw[k].length>2000))throw new Error('白话解释字段无效');
    out[k]=raw[k]||'';
  }
  return out;
}
function teachingHTML(item) {
  const guide=item.plainGuide;
  const sourcePoints=(item.answer||[]).slice(0,3);
  const points=guide&&guide.summary ? `<p>${rich(guide.summary,item)}</p>` : sourcePoints.map((b,i)=>`<p><span class="study-step">${i+1}</span>${rich(plainText(b.text),item)}</p>`).join('');
  const watch=guide&&guide.watch || ((item.special||[])[0]||{}).text;
  return `<section class="study-guide" aria-label="白话速读"><div class="sec-head"><h3>先用白话看懂</h3><span class="chip sm">${guide?'配套解释':'前三条速读'} · 完整原文在下方</span></div>${points||'<p>先读清题目，再对照下面的原文。</p>'}
  ${guide&&guide.why?`<p><b>为什么：</b>${rich(guide.why,item)}</p>`:''}
  ${guide&&guide.example?`<p><b>举个例子：</b>${rich(guide.example,item)}</p>`:''}
  <p class="study-memory"><b>记忆顺序：</b>${rich(guide&&guide.memory || '先看条件，再看谁能做；按步骤处理，最后核对例外。',item)}</p>
  ${watch?`<p class="study-watch"><b>注意条件：</b>${rich(plainText(watch),item)}</p>`:''}
  <p class="tiny muted">${guide?'本条有配套解释。':'以上按原文顺序列出前三条要点，并替换部分难词；后面仍有完整内容。'}具体权限、数字与例外，以当前有效原文为准。</p>
  <details class="study-glossary"><summary>几个常见词是什么意思？</summary><dl>${PLAIN_GLOSSARY.slice(0,8).map(([word,plain])=>`<dt>${word}</dt><dd>${plain}</dd>`).join('')}</dl></details></section>`;
}
