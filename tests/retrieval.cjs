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

test('event filing evidence includes a matching exception omitted by the primary filter', () => {
  const c = searchApp();
  const result = c.run(`
    BANK = makeBank(
      makeItem('SYN-020', '校园活动申报', '校园活动申报由主办方填写申请表。', [
        '有未成年人参加时需另交监护人确认书。',
        '访客预约审核通过后才可入校。'
      ]),
      makeItem('SYN-021', '访客登记', '有未成年人参加时需查验访客登记材料。')
    );
    const q = '校园活动如何申报？有未成年人参加，需要补交什么材料？';
    qaDecide(q, qaEvidence(q));
  `);
  assert.equal(result.state, 'grounded');
  assert.equal(result.evidence[0].itemId, 'SYN-020');
  const keys = result.evidence.map(e => `${e.itemId}/${e.pointId}`);
  assert.ok(keys.includes('SYN-020/special:0'));
  assert.ok(!keys.includes('SYN-020/special:1'));
  assert.ok(!keys.includes('SYN-021/answer:0'));
});

test('supplements are bounded, sourced to the lead entry and cannot make a weak match grounded', () => {
  const c = searchApp();
  const result = c.run(`
    BANK = makeBank(
      makeItem('SYN-030', '物品借用指南', '学生在服务台登记后可以借用物品。', [
        '逾期续期需经管理员批准。',
        '未带卡的申请人须经工作人员核验。',
        '如果授权手续不全，需另行确认。',
        '超期未归还时不予再次借用。'
      ]),
      makeItem('SYN-031', '借用违规', '如果逾期，管理员有权取消授权。')
    );
    const q = '如果未带卡，逾期续期是否需要管理员批准和授权？';
    const [primary] = qaParagraphs();
    const original = [{ ...primary, score: 4, strong: false }];
    qaDecide(q, qaSupplementEvidence(original, qaQueryTerms(q), q, ''));
  `);
  assert.equal(result.state, 'need');
  assert.equal(result.evidence.length, 3);
  assert.ok(result.evidence.slice(1).every(e => e.itemId === 'SYN-030' && e.supporting));
  assert.equal(new Set(result.evidence.map(e => e.pointId)).size, result.evidence.length);
});

test('an explicit unestablished payment method or staffing change keeps the answer local', () => {
  const c = searchApp();
  c.run(`
    const policy = [{ itemId:'SYN-050', score:8, strong:true, text:'校园卡可用现金支付。' }];
    const schedule = [{ itemId:'SYN-051', score:8, strong:true, text:'访客预约由值班员审核。' }];
  `);
  assert.equal(c.run("qaDecide('办卡能不能用白星代币付款？',policy).state"), 'need');
  assert.equal(c.run("qaDecide('办卡能不能用现金付款？',policy).state"), 'grounded');
  assert.equal(c.run("qaDecide('访客审批人什么时候换成我朋友？',schedule).state"), 'need');
  assert.equal(c.run("qaDecide('能算出预约未来三个月的人数吗？',schedule).state"), 'need');
  assert.match(c.run("qaDecide('办卡能不能用白星代币付款？',[]).clarify"), /支付方式/);
});

test('coverage checks accept a needed paragraph from the same source and reject a different entry', () => {
  const c = searchApp();
  c.run(`
    const q='谁需要办理活动登记？';
    const main={itemId:'SYN-050',score:8,strong:true,text:'活动登记须提前办理。'};
    const condition={itemId:'SYN-051',supporting:true,text:'适用对象为参加课程的学生。'};
  `);
  assert.equal(c.run('qaDecide(q,[main,condition]).state'), 'need');
  assert.equal(c.run("qaDecide(q,[main,{...condition,itemId:'SYN-050'}]).state"), 'grounded');
});

test('future counts written as ordinary questions cannot be answered by capacity', () => {
  const c = searchApp();
  c.run(`
    const capacity = [{itemId:'SYN-060',score:9,strong:true,text:'访客预约每日最多50单。'}];
    const forecast = text => [{...capacity[0],text}];
  `);
  for (const question of [
    '下个月访客会有多少人',
    '下月大概会来几个访客？',
    '下个月，来校的人实际会有多少？',
    '明天来参观的人会有几位？',
    '明年校庆会邀请多少校友',
    '明年毕业典礼会邀请多少位来宾？',
    '下周有多少名新生会到校？',
    '下个月访客预约每天限多少单，实际又会有多少人来？',
    '能估算下月访客预约的实际单量吗？'
  ]) {
    const decision = c.run(`qaDecide(${JSON.stringify(question)},capacity)`);
    assert.equal(decision.state, 'need', question);
    assert.match(decision.clarify, /实际人数或业务量预测/);
  }
  assert.equal(c.run("qaDecide('下个月访客预约每天最多多少单？',capacity).state"), 'grounded');
  assert.match(c.run("qaDecide('明年校庆会邀请多少校友',[]).clarify"), /实际人数或业务量预测/);
  assert.equal(c.run("qaDecide('明年校庆最多邀请多少校友？',[]).state"), 'none');
  const question = JSON.stringify('下个月访客会有多少人？');
  assert.equal(c.run(`qaDecide(${question},forecast('下月，预计到访1,500人。')).state`), 'grounded');
  assert.equal(c.run(`qaDecide(${question},forecast('下月预计最多接待80人。')).state`), 'need');
  assert.equal(c.run(`qaDecide(${question},forecast('明天预计有80名访客。')).state`), 'need');
  assert.equal(c.run(`qaDecide(${question},forecast('下月预计收到80单预约。')).state`), 'need');
  assert.equal(c.run("qaDecide('下个月预约实际有多少单？',forecast('下月预计收到80单预约。')).state"), 'grounded');
  assert.equal(c.run("qaDecide('下个月预计来多少人，明天又会来多少人？',forecast('下月预计来80人。')).state"), 'need');
});
