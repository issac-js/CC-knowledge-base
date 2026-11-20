const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { app } = require('./app-harness.cjs');

function searchApp() {
  const c = app();
  c.run(fs.readFileSync('src/app.views2.js', 'utf8'));
  c.run(`
    const makeItem = (id, title, text, special = []) => ({
      id, title, topic: 'synthetic', question: title, keywords: [], phrasings: [],
      answer: [{ text }], steps: [], special: special.map(text => ({ text }))
    });
    const makeBank = (...items) => ({ topics: [{ id: 'synthetic', name: '测试' }], items });
    BANK = makeBank(
      makeItem('SYN-001', '校园卡补办指南', '学生遗失自己的校园卡后，可以申请补卡。'),
      makeItem('SYN-002', '遗失校园卡处理流程', '拾获他人的校园卡后交给值班台登记。'),
      makeItem('SYN-003', '校园卡失效排查', '如校园卡刷卡失败，先确认卡片状态。', ['不得用其他人的校园卡代替核验。']),
      makeItem('SYN-004', '校园班车时刻', '校园班车的发车时间可查看校内公告。'),
      makeItem('SYN-005', '机动车停车证', '车辆停车证按照机动车停放流程申请。')
    );
  `);
  return c;
}

test('colloquial card inquiries distinguish a failed card, a lost card, and a found card', () => {
  const c = searchApp();
  for (const [question, id] of [
    ['校园卡刷不进去，应该先看哪里？', 'SYN-003'],
    ['我的学生证弄丢了，要去重新领一张吗？', 'SYN-001'],
    ['我拾到一张学生卡，应该交给谁？', 'SYN-002'],
    ['接驳车什么时候发车？', 'SYN-004']
  ]) {
    const q = JSON.stringify(question);
    assert.equal(c.run(`searchRun(${q},'fwd')[0]?.item.id`), id, question);
    assert.equal(c.run(`qaEvidence(${q})[0]?.itemId`), id, question);
  }
});

test('item identifier snaps to its item but does not license unrelated evidence', () => {
  const c = searchApp();
  assert.equal(c.run("searchRun('syn-004','rev')[0]?.item.id"), 'SYN-004');
  assert.equal(c.run("qaEvidence('SYN-004')[0]?.itemId"), 'SYN-004');
  assert.notEqual(c.run("qaDecide('SYN-004 下周彩票中奖号',qaEvidence('SYN-004 下周彩票中奖号')).state"), 'grounded');
});

test('same-count import replaces the search index and clears an obsolete QA response', () => {
  const c = searchApp();
  c.run(`DEFAULT_BANK=BANK; BANK=makeBank(makeItem('SYN-009','版本验收','旧资料甲'));
    qaParagraphs(); buildIndex(); QA.result={answer:'旧答案'};
    applyBank(makeBank(makeItem('SYN-009','版本验收','新资料乙')),'test');`);
  assert.equal(c.run('qaParagraphs()[0].text'), '新资料乙');
  assert.equal(c.run('buildIndex().docs[0].fields.answer'), '新资料乙');
  assert.equal(c.run('QA.result'), null);
});

test('condition evidence stays alongside the primary paragraph', () => {
  const c = searchApp();
  c.run(`const question='校园卡刷不了，是否能代替核验？'; const evidence=qaEvidence(question);`);
  assert.equal(c.run('evidence[0].itemId'), 'SYN-003');
  assert.equal(c.run("evidence.some(e=>e.itemId==='SYN-003' && e.pointId==='special:0')"), true);
  assert.equal(c.run('new Set(evidence.map(qaEvidenceKey)).size===evidence.length'), true);
});

test('citation parser and renderer identify the item and paragraph together', () => {
  const c = searchApp();
  c.run(`const used=[{itemId:'SYN-001',pointId:'answer:0',text:'合成甲'},{itemId:'SYN-002',pointId:'answer:0',text:'合成乙'}];`);
  const result = c.run(`qaParseModelAnswer('合成结论\\n引用：SYN-002/answer:0',used)`);
  assert.equal(result.citations.join(','), 'SYN-002/answer:0');
  const html = c.run(`qaResultHTML({...qaParseModelAnswer('合成结论\\n引用：SYN-002/answer:0',used),evidence:used})`);
  assert.match(html, /<li class="cited">\s*<button[^>]+data-id="SYN-002"/);
  assert.doesNotMatch(html, /<li class="cited">\s*<button[^>]+data-id="SYN-001"/);
  assert.equal(c.run(`qaParseModelAnswer('合成结论\\n引用：answer:0',used)`), null);
  assert.equal(c.run(`qaParseModelAnswer('合成结论\\n引用：SYN-003/answer:0',used)`), null);
  assert.equal(c.run(`qaParseModelAnswer('无引用的长回复不因长度而成为有依据的回答。'.repeat(4),used)`), null);
  assert.equal(c.run(`qaParseModelAnswer('知识库没有明确答案。',used).state`), 'none');
});

test('no answer hides noisy sources and does not promote a short coincidental overlap', () => {
  const c = searchApp();
  const result = c.run(`qaDecide('明天吃什么',qaEvidence('明天吃什么'))`);
  assert.equal(result.state, 'none');
  assert.equal(result.evidence.length, 0);
});

test('event questions separate organizer filing, visitor entry, and ambiguous participation', () => {
  const c = searchApp();
  c.run(`
    BANK = makeBank(
      makeItem('SYN-010', '活动申报', '举办校园活动时，主办方应按活动申报流程办理。'),
      makeItem('SYN-011', '访客预约', '校外来宾来校参加活动时，可以查看访客预约说明。'),
      makeItem('SYN-012', '校外人员混进教学楼搞推销', '校外人员进校推销时，依现场处置流程登记。')
    );
    const decide = question => qaDecide(question, qaEvidence(question));
  `);
  const ambiguous = c.run("decide('临时来校参加活动怎么申请')");
  assert.equal(ambiguous.state, 'need');
  assert.equal(ambiguous.evidence.length, 0);
  assert.match(ambiguous.clarify, /报名参加活动.*进校.*申报活动/);
  for (const [question, id] of [
    ['我是主办方，想办一场校园活动，怎么申报？', 'SYN-010'],
    ['我是校外来宾，来参加活动，要怎么预约入校？', 'SYN-011'],
    ['参加活动，入校需要先登记吗？', 'SYN-011'],
    ['校外人员混进教学楼搞推销，怎么处理？', 'SYN-012']
  ]) {
    const result = c.run(`decide(${JSON.stringify(question)})`);
    assert.equal(result.state, 'grounded', question);
    assert.equal(result.evidence[0].itemId, id, question);
  }
  c.run("BANK = makeBank(BANK.items[2]);");
  const missing = c.run("decide('来参加活动，怎么预约入校？')");
  assert.equal(missing.state, 'none');
  assert.equal(missing.evidence.length, 0);
});
