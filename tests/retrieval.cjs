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

test('numeric-only search normalizes full-width times and never falls back to unrelated digits', () => {
  const c = searchApp();
  c.run(`
    BANK=makeBank(
      makeItem('SYN-071','开门时间','另有10:00、12:00两个时段。'),
      makeItem('SYN-072','关门时间','预约当天到23:00为止。'),
      makeItem('SYN-073','联系编号','登记编号 1777777779。')
    );
    const resultIds=(query, mode)=>searchRun(query,mode).map(row=>row.item.id).join(',');
  `);
  for (const mode of ['fwd','rev']) {
    assert.equal(c.run(`resultIds('２３：００','${mode}')`), 'SYN-072');
    for (const question of ['2:00','13:67','77777777']) assert.equal(c.run(`resultIds('${question}','${mode}')`), '');
  }
  assert.equal(c.run("resultIds('ＳＹＮ－０７１','fwd')"),'SYN-071');
});

test('a pointer-only paragraph prefers a relevant target already found by search', () => {
  const c = searchApp();
  c.run(`
    const lead={itemId:'SYN-070',text:'捡到遗失校园卡的处理流程参见SYN-071。',strong:true,score:6};
    const target={itemId:'SYN-071',text:'拾获校园卡应交到值班台登记。',strong:true,score:5.1};
    const ranked=[lead,target];qaFollowReference(ranked);
    const weak=[lead,{...target,strong:false}];qaFollowReference(weak);
    const partial=[{...lead,text:'先保留登记原件。后续处理流程参见SYN-071。'},target];qaFollowReference(partial);
  `);
  assert.equal(c.run('ranked[0].itemId'),'SYN-071');
  assert.equal(c.run('weak[0].itemId'),'SYN-070');
  assert.equal(c.run('partial[0].itemId'),'SYN-070');
});

test('explicit guardianship and repair questions require the corresponding paragraph', () => {
  const c = searchApp();
  c.run(`
    BANK=makeBank(
      makeItem('SYN-080','访客预约','学生访客人数有限，入校后须陪同。'),
      makeItem('SYN-081','访客监护规定','未满18周岁访客须由成年监护人陪同。'),
      makeItem('SYN-082','监控调阅申请','申请调阅监控录像时应按流程授权。'),
      makeItem('SYN-083','技防报修紧急联系人','监控：联系模拟值班组。', ['门禁：联系另一个模拟值班组。'])
    );
  `);
  for (const [question,id] of [
    ['未满18岁的访客需要监护人吗','SYN-081'],
    ['监控坏了找谁','SYN-083']
  ]) {
    const q=JSON.stringify(question);
    assert.equal(c.run(`searchRun(${q},'fwd')[0]?.item.id`),id);
    assert.equal(c.run(`searchRun(${q},'rev')[0]?.item.id`),id);
    const decision=c.run(`qaDecide(${q},qaEvidence(${q}))`);
    assert.equal(decision.state,'grounded');
    assert.equal(decision.evidence[0].itemId,id);
    assert.equal(decision.evidence.length,1);
  }
  assert.notEqual(c.run("searchFocusedRule('怎么申请调取监控录像？')"),c.run('MONITOR_REPAIR'));
  assert.equal(c.run("searchFocusedRule('未成年人预约体检需要监护人吗？')"),null);
  assert.equal(c.run("searchFocusedRule('访客每人最多预约几位？')"),null);
  c.run('BANK=makeBank(BANK.items[0],BANK.items[2]);');
  const missing=c.run("qaDecide('监控坏了找谁',qaEvidence('监控坏了找谁'))");
  assert.equal(missing.state,'need');
  assert.match(missing.clarify,/报修联系方式/);
  assert.equal(missing.evidence.length,0);
});

test('campus camera application questions prefer actual application text', () => {
  const c = searchApp();
  c.run(`
    const application=makeItem('SYN-084','学校影像服务','查看前应填写监控调阅申请表，再交教学服务台。');
    const equipment=makeItem('SYN-085','监控设备管理','监控录像查看需按监控调阅申请流程操作。');
    const repairs=makeItem('SYN-086','技防报修联系人','发生监控设备故障，向值班室报修。');
    BANK=makeBank(equipment,application,repairs);
  `);
  for (const question of ['监控录像怎么调阅？', '想查校园里的录像，要不要填申请表？']) {
    const q = JSON.stringify(question);
    for (const mode of ['fwd', 'rev']) assert.equal(c.run(`searchRun(${q},'${mode}')[0]?.item.id`), 'SYN-084');
    const decision = c.run(`qaDecide(${q},qaEvidence(${q}))`);
    assert.equal(decision.state, 'grounded');
    assert.equal(decision.evidence[0].itemId, 'SYN-084');
  }
  for (const question of ['高空抛物怎么调取监控录像？', '如何申请删除监控记录？']) {
    assert.equal(c.run(`searchFocusedRule(${JSON.stringify(question)})`), null);
  }
  c.run('BANK=makeBank(equipment,repairs);');
  const missing = c.run("qaDecide('监控录像怎么调阅',qaEvidence('监控录像怎么调阅'))");
  assert.equal(missing.state, 'need');
  assert.match(missing.clarify, /调阅申请流程/);
  assert.equal(missing.evidence.length, 0);
});

test('specific recording scopes stay separate and generic excerpts cite every step', () => {
  const c = searchApp();
  c.run(`
    const generalRecording=makeItem('FAQ-004','监控调阅申请','申请前应填写监控调阅申请表。');
    generalRecording.steps=[{text:'填写监控调阅申请表。'},{text:'保存申请记录。'}];
    BANK=makeBank(generalRecording,
      makeItem('SYN-DORM','宿舍监控调阅流程','宿舍录像由模拟服务站协助核对。'),
      makeItem('SYN-DESK','119 监控调阅流程','调阅监控请由模拟站点协助。'));
    const decide = q => qaDecide(q, qaEvidence(q));
  `);
  for (const [query, expected] of [['璟耀宿舍监控调阅流程','SYN-DORM'],['要到119调阅监控的话，手续怎么走？','SYN-DESK'],['校园监控录像调阅要走哪些步骤？','FAQ-004']]) {
    const q = JSON.stringify(query);
    for (const mode of ['fwd','rev']) assert.equal(c.run(`searchRun(${q},'${mode}')[0]?.item.id`),expected);
    assert.equal(c.run(`decide(${q}).evidence[0]?.itemId`),expected);
    assert.equal(c.run(`decide(${q}).state`),'grounded');
  }
  assert.equal(c.run("decide('监控调阅流程').citations.join(',')"),'FAQ-004/steps:0,FAQ-004/steps:1');
  assert.equal(c.run("decide('宿舍录像由哪个部门调阅审批').state"),'need');
  assert.equal(c.run("decide('宿舍119监控调阅流程').state"),'need');
  assert.equal(c.run("decide('监控调阅流程是否允许私自删除录像').answer || ''"),'');
});

test('reviewed aliases do not ground an unknown additional question or title-only evidence', () => {
  const c = searchApp();
  c.run(`
    const data = makeItem('SYN-NEW','会议室申请','会议室预约由服务台登记，不收押金。');
    data.phrasings=['会议室怎么约？','会议室还可以续约吗？'];
    const tooThin = makeItem('SYN-THIN','接驳车电话','校内步行时请走人行道。');
    tooThin.phrasings=['接驳车电话？'];
    BANK=makeBank(data,tooThin);
    const decide = q => qaDecide(q, qaEvidence(q));
  `);
  assert.equal(c.run("decide('会议室怎么约？').state"),'grounded');
  for (const q of ['会议室怎么约，还可以兑换月票吗？','会议室怎么约还可以换礼品吗','会议室怎么约？能邮寄凭证吗？','会议室还可以续约吗，能邮寄凭证吗？']) {
    assert.equal(c.run(`decide(${JSON.stringify(q)}).state`),'need');
    assert.match(c.run(`decide(${JSON.stringify(q)}).clarify`),/缺少对应依据/);
  }
  assert.equal(c.run("decide('会议室怎么约，不收押金吗？').state"),'grounded');
  assert.notEqual(c.run("decide('接驳车电话？').state"),'grounded');
});

test('reviewed lookups select usable paragraphs and ambiguous shared aliases ask a question', () => {
  const c = searchApp();
  c.run(`
    const residence=makeItem('SYN-R','居住证办理流程','居住证首次登记请确认居住地址。',['居住证过期未更新会失效，需重新登记。']);
    residence.answer.push({text:'证件有效期1年，到期前完成线上续证更新。'});
    const fees=makeItem('SYN-FEE','宿舍未带卡登记及收费规则','宿舍岗亭核验学生身份，登记后方可放行。',['多次未带卡会暂时限制宿舍门禁。']);
    fees.answer.push({text:'收费规则：前6次免费，第7次每次20元。'});
    const noise=makeItem('SYN-N','宿舍噪音处置','处置顺序：第一次由值班岗现场提醒。');
    const a=makeItem('SYN-A','室内停车区','室内停车入口位于东区。');
    const b=makeItem('SYN-B','室外停车区','室外停车入口位于西区。');
    a.phrasings=b.phrasings=['停车怎么进'];
    BANK=makeBank(residence,fees,noise,a,b);
    const decide = q => qaDecide(q, qaEvidence(q));
  `);
  for (const [q,id] of [['居住证怎么续期','SYN-R/answer:1'],['居住证过期了怎么续签','SYN-R/special:0'],['已过有效期的居住证还能直接续签吗','SYN-R/special:0'],['在宿舍住的同学忘记带卡，这次要收费吗','SYN-FEE/answer:1'],['宿舍门禁没卡怎么进','SYN-FEE/answer:0'],['室友半夜太吵，需要向谁反映','SYN-N/answer:0']]) {
    const query=JSON.stringify(q);
    assert.equal(c.run(`decide(${query}).citations?.[0]`),id);
    assert.equal(c.run(`decide(${query}).localOnly`),true);
  }
  assert.equal(c.run("decide('停车怎么进').state"),'need');
  assert.match(c.run("decide('停车怎么进').clarify"),/室内停车区、室外停车区/);
  assert.equal(c.run("decide('没过期的居住证应该如何续证？').citations[0]"),'SYN-R/answer:1');
  assert.equal(c.run("decide('寝室一直有人吵，怎么处理比较好？').citations[0]"),'SYN-N/answer:0');
});

test('colloquial dorm fees and split visitor registration use the requested rules', () => {
  const c = searchApp();
  c.run(`
    const dorm=makeItem('FAQ-008','宿舍未带卡登记及收费规则','宿舍岗亭核验学生身份，登记后方可放行。');
    dorm.answer.push({text:'收费规则：前6次免费，第7次每次20元。'});
    const visitors=makeItem('FAQ-136','学生访客政策与团体参观','禁止拆分登记：学生不得将团体拆分为个人登记。');
    const booking=makeItem('SYN-VISIT','访客预约','亲友来访需登记。');
    BANK=makeBank(dorm, booking, visitors);
    const decide = q => qaDecide(q, qaEvidence(q));
  `);
  for (const [q, expected] of [
    ['忘带卡进宿舍要钱吗','FAQ-008/answer:1'],
    ['寝室门口没带卡，要不要交钱？','FAQ-008/answer:1'],
    ['进宿舍卡没带会扣钱吗','FAQ-008/answer:1'],
    ['四名访客拆成几组分别登记可以吗','FAQ-136/answer:0'],
    ['我有4位客人来参观，能分成两拨登记吗','FAQ-136/answer:0'],
    ['把五位亲友拆开预约能行吗','FAQ-136/answer:0'],
    ['四名来访者可以各自用名额分开报备吗','FAQ-136/answer:0']
  ]) {
    const query = JSON.stringify(q);
    const result = c.run(`decide(${query})`);
    assert.equal(result.state,'grounded',q);
    assert.equal(result.citations?.join(','),expected,q);
    for (const mode of ['fwd','rev']) assert.equal(c.run(`searchRun(${query},'${mode}')[0]?.item.id`),expected.split('/')[0],q);
  }
  const combined = '学生卡没带，进寝室怎么登记，还收费吗？';
  assert.equal(c.run(`decide(${JSON.stringify(combined)}).citations?.join(',')`),'FAQ-008/answer:0,FAQ-008/answer:1');
  for (const q of ['教职工能把访客拆成几组分别登记吗','没带卡进寝室要收钱吗，可以拿公交卡抵扣吗','把四名访客分组预约可以吗，能用地铁月票抵扣吗']) {
    const result = c.run(`decide(${JSON.stringify(q)})`);
    assert.equal(result.state,'need',q);
    assert(result.clarify,q);
  }
  assert.equal(c.run("searchFocusedRule('两名访客能分别登记吗')"),null);
  c.run('dorm.answer.pop(); BANK=makeBank(dorm);');
  assert.equal(c.run(`decide(${JSON.stringify(combined)}).state`),'need');
});

test('dorm fee amounts follow verified source tiers and retain scope and compound-question checks', () => {
  const c = searchApp();
  c.run(`
    const dorm=makeItem('FAQ-008','宿舍未带卡登记及收费规则','登记流程：宿舍岗亭核验学生身份，OA系统完成未带卡登记后方可放行。');
    const setFee = text => { dorm.answer[1] = {text}; BANK=makeBank(dorm); };
    setFee('收费规则（一学期统计）：前6次免费；第7至9次每次20元；9次以上每次50元并下发警告信。');
    const decide = q => qaDecide(q, qaEvidence(q));
  `);
  for (const [count, charge] of [[3,'免费'],[6,'免费'],[7,'收费 20 元'],[8,'收费 20 元'],[9,'收费 20 元'],[10,'收费 50 元，并下发警告信']]) {
    const q = '学生未带卡第'+count+'次收费多少钱';
    const r = c.run(`decide(${JSON.stringify(q)})`);
    assert.equal(r.state,'grounded',q);
    assert.equal(r.localOnly,true,q);
    assert.equal(r.citations.join(','),'FAQ-008/answer:0,FAQ-008/answer:1',q);
    assert.ok(r.answer.startsWith('按同一学期内宿舍未带卡登记次数，第 '+count+' 次'+charge+'。'),q);
  }
  for (const q of ['学生未带卡登记收费规则','宿舍未带卡登记的收费规则？','宿舍未带卡的收费规则？','寝室未带卡登记的扣费标准是什么？','未带卡几次开始罚款？','学生未带卡6次以上收费多少','宿舍忘带卡第9次以上收费多少']) {
    const r = c.run(`decide(${JSON.stringify(q)})`);
    assert.equal(r.state,'grounded',q);
    assert.match(r.answer,/第 7 至 9 次每次 20 元；第 10 次起每次 50 元，并下发警告信/u,q);
  }
  for (const q of ['忘带卡第7次收费可以用校园卡余额抵扣吗','教学楼学生没带卡第7次要收费吗','宿舍忘带卡第7次能报销吗',
    '忘带卡第7次收费，能延期缴交吗','宿舍忘带卡第0次要收费吗','忘带卡第7次要交钱，丢卡怎么办',
    '宿舍未带卡登记的收费规则，扣费后能退款吗？','教职工宿舍未带卡登记的收费规则是什么？']) {
    const r = c.run(`decide(${JSON.stringify(q)})`);
    assert.notEqual(r.state,'grounded',q);
    assert.ok(!r.answer && !r.citations?.length,q);
  }
  c.run("setFee('收费规则（一学期统计）：前5次免费；第6至8次每次25元；8次以上每次55元并下发警告信。')");
  assert.match(c.run("decide('宿舍忘带卡第9次收费多少').answer"),/^按同一学期内宿舍未带卡登记次数，第 9 次收费 55 元/u);
  c.run("setFee('收费规则（一学期统计）：前6次免费；第7至8次每次20元；9次以上每次50元并下发警告信。')");
  assert.equal(c.run("decide('学生未带卡第9次收费多少钱').state"),'need');
  c.run("setFee('收费规则：前6次免费，具体以公告为准。')");
  assert.equal(c.run("decide('学生未带卡第7次收费多少钱').state"),'need');
});

test('an exact reviewed phrasing is visible in either ordinary search direction', () => {
  const c = searchApp();
  c.run(`
    const approved=makeItem('SYN-APPROVED','服务台业务','向服务台申请延长借用时间。');
    approved.phrasings=['用完能晚点还吗'];
    const unrelated=makeItem('SYN-OTHER','晚点还物品','用完能晚点还吗？以下是展厅的展品说明。');
    BANK=makeBank(unrelated, approved);
  `);
  for (const mode of ['fwd','rev']) assert.equal(c.run(`searchRun('请问，用完能晚点还吗？','${mode}')[0]?.item.id`),'SYN-APPROVED');
});

test('each dorm card clause must be a supported registration or fee question', () => {
  const c = searchApp();
  c.run(`
    const dorm=makeItem('FAQ-008','宿舍未带卡登记及收费规则','宿舍岗亭核验学生身份，登记后方可放行。');
    dorm.answer.push({text:'收费规则：前6次免费，第7次每次20元。'});
    BANK=makeBank(dorm);
    const decide = q => qaDecide(q, qaEvidence(q));
  `);
  for (const q of [
    '进宿舍怎么登记，忘带卡要不要收费',
    '进宿舍怎么登记，忘了带校园卡要不要交钱？',
    '没带卡进宿舍怎么登记还要交钱吗',
    '学生卡没带，进寝室怎么登记，还有这次要收钱吗？',
    '进宿舍怎么登记以及忘带卡会不会扣费',
  ]) {
    const result=c.run(`decide(${JSON.stringify(q)})`);
    assert.equal(result.state,'grounded',q);
    assert.equal(result.citations?.join(','),'FAQ-008/answer:0,FAQ-008/answer:1',q);
  }
  for (const q of [
    '进宿舍怎么登记，忘带卡扣费后可以报销吗',
    '进宿舍怎么登记，忘带卡能否分期付钱',
    '进宿舍怎么登记，忘带卡收费后可以退款吗',
    '进宿舍怎么登记，忘带卡收费能用公交卡抵扣吗',
    '进宿舍怎么登记，忘带卡能找朋友代付钱吗',
    '忘带卡进宿舍可以分期付钱吗',
    '忘带卡进宿舍怎么登记，还能开收费凭证吗',
    '忘带卡进宿舍要钱吗，退款渠道',
    '进宿舍怎么登记，忘带卡要钱吗，银行卡支付',
  ]) {
    const result=c.run(`decide(${JSON.stringify(q)})`);
    assert.equal(result.state,'need',q);
    assert(result.clarify,q);
    assert(!result.answer,q);
    assert(result.evidence.length>0,q);
  }
});

test('specific follow-up phrasing selects diagnosis, route-specific lost property and expired renewal evidence', () => {
  const c = searchApp();
  c.run(`
    const card=makeItem('SYN-CARD','校园卡失效排查流程','校园卡失效分三层排查：门禁权限与账户状态。');
    card.steps=[{text:'根据故障原因补卡或更新权限。'}];
    const shuttle=makeItem('SYN-BUS','失物招领联系','前滩-宿舍班车失物招领：电话12345678。');
    shuttle.steps=[{text:'班车失物：联系班车调度或ECNU班车值班人员。'}];
    const residence=makeItem('SYN-R','居住证办理流程','有效期到期前应办理线上续证。',['居住证过期失效后需重新办理。']);
    const noise=makeItem('SYN-N','宿舍噪音处置','处置顺序：请值班人员提醒。');
    BANK=makeBank(card,shuttle,residence,noise);
    const decide=q=>qaDecide(q,qaEvidence(q));
  `);
  assert.equal(c.run("decide('校园卡刷着没反应，是先查权限还是去补卡').citations?.join(',')"),'SYN-CARD/answer:0,SYN-CARD/steps:0');
  assert.equal(c.run("decide('班车遗失雨伞怎么联系失物处').evidence[0]?.pointId"),'steps:0');
  assert.equal(c.run("decide('班车失物招领电话').state"),'need');
  assert.equal(c.run("decide('宿舍班车失物招领电话').evidence[0]?.pointId"),'answer:0');
  assert.equal(c.run("decide('居住证失效了还能办线上续期吗？').citations?.[0]"),'SYN-R/special:0');
  assert.equal(c.run("decide('居住证还没失效怎么续期').citations?.[0]"),'SYN-R/answer:0');
  assert.equal(c.run("decide('寝室隔壁晚上一直放歌，我该找谁处理？').citations?.[0]"),'SYN-N/answer:0');
});

test('lost-card fee-count questions require the matching card report status', () => {
  const c = searchApp();
  c.run(`
    const fees=makeItem('SYN-087','未带卡收费','未带卡达到收费标准后须登记。',['遗失校园卡已挂失不计入未带卡扣费次数。']);
    const replacement=makeItem('SYN-088','校园卡补办','丢卡后先挂失再补办。');
    BANK=makeBank(replacement,fees);
    const checkCard=(q)=>qaDecide(q,qaEvidence(q));
  `);
  const decision = c.run("checkCard('学生卡挂失后，忘带还记一次收费吗？')");
  assert.equal(decision.state, 'grounded');
  assert.equal(decision.evidence[0].pointId, 'special:0');
  assert.equal(decision.evidence[0].itemId, 'SYN-087');
  for (const q of ['还没挂失，未带卡算进扣费次数吗？','已挂失，未带卡收费累计几次？']) {
    if (q.startsWith('已')) c.run('BANK=makeBank(replacement);');
    const missing = c.run(`checkCard(${JSON.stringify(q)})`);
    assert.equal(missing.state, 'need');
    assert.equal(missing.evidence.length, 0);
  }
  assert.equal(c.run("searchFocusedRule('校园卡挂失后如何补办？')"), null);
  assert.equal(c.run("searchFocusedRule('宿舍未带卡怎么收费？已挂失还算在次数里吗？')"), null);
});

test('an ambiguous transport contact asks for the campus service', () => {
  const c = searchApp();
  c.run(`
    BANK=makeBank(
      makeItem('SYN-087','对口派出所及交警联系方式','户籍业务咨询电话可向户籍窗口查询。'),
      makeItem('SYN-088','班车联系方式','校园班车咨询请联系模拟交通服务台。')
    );
  `);
  const q = '交通服务咨询电话怎么查';
  const query = JSON.stringify(q);
  const result = c.run(`qaDecide(${query},qaEvidence(${query}))`);
  assert.equal(result.state, 'need');
  assert.ok(result.evidence.every(e => e.itemId === 'SYN-088'));
  assert.match(result.clarify, /班车.*停车/);
  assert.equal(c.run("searchFocusedRule('校园班车路线及联系方法')"), null);
  assert.equal(c.run("searchFocusedRule('交通事故联系交警')"), null);
});

test('clinic lookups bind the address, district and requested service to the same source', () => {
  const c = searchApp();
  c.run(`
    BANK=makeBank(
      makeItem('SYN-090','医疗机构联系方式','国际生就医医院：前滩门诊（示范西路200号）；急诊（示范东路350号）。'),
      makeItem('SYN-091','动物伤门诊','黄浦犬伤处置门诊：示例医院动物致伤门诊，地址示范东路350号，电话021-00000123。'),
      makeItem('SYN-092','疫苗接种点','浦东狂犬疫苗接种点：模拟医院，地址示范南路279号，电话021-00000456。'),
      makeItem('SYN-093','咨询电话','示范东路3500号是测试办公点。')
    );
    const clinic=(question)=>qaDecide(question,qaEvidence(question));
  `);
  for (const [question, id] of [
    ['请问黄浦区示范东路３５０号是什么门诊？','SYN-091'],
    ['黄浦被狗咬了去哪个门诊？','SYN-091'],
    ['浦东狂犬疫苗接种门诊电话','SYN-092'],
    ['国际生就医门诊在哪里？','SYN-090'],
    ['ＳＹＮ－０９１','SYN-091']
  ]) {
    const q=JSON.stringify(question);
    const d=c.run(`clinic(${q})`);
    assert.equal(d.state,'grounded',question);
    assert.equal(d.evidence[0].itemId,id,question);
    assert.equal(c.run(`searchRun(${q},'fwd')[0]?.item.id`),id,question);
  }
  for (const [question,id] of [
    ['被狗咬了去哪个门诊','SYN-091'],
    ['狂犬疫苗在哪打','SYN-092']
  ]) {
    const d=c.run(`clinic(${JSON.stringify(question)})`);
    assert.equal(d.state,'need');
    assert.match(d.clarify,/哪个区/);
    assert.equal(d.evidence[0].itemId,id);
  }
  for (const question of [
    '黄浦狂犬疫苗在哪里接种？','静安被狗咬了去哪个门诊？',
    '静安区示范东路 ３５０ 号是什么门诊？','示范东路3500号是什么门诊'
  ]) {
    const d=c.run(`clinic(${JSON.stringify(question)})`);
    assert.equal(d.state,'need',question);
    assert.equal(d.evidence.length,0,question);
    assert.equal(c.run(`searchRun(${JSON.stringify(question)},'fwd').length`),0,question);
  }
  assert.equal(c.run("searchFocusedRule('被狗咬了多久需要接种狂犬疫苗？')"),null);
  assert.equal(c.run("searchFocusedRule('国际生医院就诊怎么申请保险理赔？')"),null);
  assert.equal(c.run("searchFocusedRule('浦东哪里接种狂犬疫苗').rank('浦东示例医院不接种狂犬疫苗。')"),0);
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

test('money and its applicable conditions must be quoted from cited paragraphs', () => {
  const c = searchApp();
  c.run(`
    const money=[
      {itemId:'SYN-01',pointId:'answer:0',text:'活动收费为20元。申请费为50–200元。押金为人民币1万元。前6次免费；第7次每次收费20元。'},
      {itemId:'SYN-02',pointId:'answer:0',text:'另一项服务收费99元。'}
    ];
    const parse = answer => qaParseModelAnswer(answer+'\\n引用：SYN-01/answer:0',money);
  `);
  for (const answer of ['活动收费为 **２０ 元**。','活动收费为¥20。','申请费为50元至200元。','押金为10,000元。','前6次免费；第7次每次收费20元。']) {
    assert.equal(c.run(`parse(${JSON.stringify(answer)})?.state`),'grounded',answer);
  }
  for (const answer of ['收费99元。','收费人民币99。','申请费为20–50元。','押金为1元。','押金为2万元。',
    '第1次每次收费20元。','第7次每次收费九十九元。','第7次免费。','每次收费20元。']) {
    assert.equal(c.run(`parse(${JSON.stringify(answer)})`),null,answer);
  }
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

test('wallet recharge requires source text about recharging that type of wallet', () => {
  const c = searchApp();
  c.run(`
    const bus={itemId:'SYN-073',score:8,strong:true,text:'校车首班发车时间请查看通知。'};
    const wallet={...bus,text:'电子钱包可在服务台充值。'};
    const askWith= (...evidence) => qaDecide('班车的电子钱包怎么充值？',evidence);
  `);
  assert.equal(c.run('askWith(bus).state'), 'need');
  assert.equal(c.run("askWith(bus,{...wallet,itemId:'SYN-074'}).state"), 'need');
  assert.equal(c.run("askWith({...wallet,text:'电子钱包不可充值。'}).state"), 'grounded');
  assert.equal(c.run('askWith(bus,{...wallet,supporting:true}).state'), 'grounded');
  assert.equal(c.run("qaDecide('校车首班什么时候发车？',[bus]).state"), 'grounded');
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

test('forecasts match the people counted, not incidental references or aggregate totals', () => {
  const c = searchApp();
  c.run(`
    const byAudience = (question, ...texts) => qaDecide(question, texts.map((text,i) => ({
      itemId:'SYN-061',pointId:'answer:'+i,score:9,strong:true,text
    })));
  `);
  for (const [question, texts, expected] of [
    ['明年校庆会邀请多少校友', ['明年校庆预计邀请300位来宾。校友人数待定。'], 'need'],
    ['明年校庆会邀请多少校友', ['明年校庆预计邀请300位来宾。', '校友参加条件另行通知。'], 'need'],
    ['明年校庆会邀请多少校友', ['去年有50名校友，明年预计邀请300位来宾。'], 'need'],
    ['明年校庆会邀请多少校友', ['明年预计到访1500人。'], 'need'],
    ['明年会有多少名校友到场？', ['明年预计校友和来宾合计300人。'], 'need'],
    ['下学期会有多少新生入学？', ['下学期预计共有800名学生到校。'], 'need'],
    ['下学期会有多少学生到校？', ['下学期预计有120名新生到校。'], 'need'],
    ['下学期会有多少学生到校？', ['下学期预计有120名国际学生到校。'], 'need'],
    ['下学期会有多少外籍学生到校？', ['下学期预计共有800名学生到校。'], 'need'],
    ['明年校庆会邀请多少校友', ['明年校庆预计邀请80名校友。'], 'grounded'],
    ['下学期会有多少新生入学？', ['下学期预计有120名新生到校。'], 'grounded'],
    ['下学期会有多少外籍学生到校？', ['下学期预计有120名外籍学生到校。'], 'grounded'],
    ['明年典礼会来多少位来宾？', ['明年典礼预计邀请300位嘉宾。'], 'grounded'],
    ['明年校友见面会会来多少位来宾？', ['明年校友见面会预计邀请300位嘉宾。'], 'grounded'],
    ['明年会有多少名校友到场？', ['明年预计有50名校友，预计有300位嘉宾。'], 'grounded'],
    ['明年会有多少名校友到场？', ['明年预计有50名校友和300位嘉宾。'], 'grounded'],
    ['下个月访客会有多少人？', ['下月预计到访1500人。'], 'grounded']
  ]) {
    const result = c.run(`byAudience(${[question,...texts].map(JSON.stringify).join(',')})`);
    assert.equal(result.state, expected, question + ' / ' + texts.join(' '));
    if (expected === 'need') assert.match(result.clarify, /对应的是你问的那类人/);
  }
});

test('clear refusals with formatting, advice, or citations never become grounded answers', () => {
  const c = searchApp();
  c.run("const source=[{itemId:'SYN-061',pointId:'answer:0'}]");
  for (const text of [
    '知识库没有明确答案。\n引用：SYN-061/answer:0',
    '根据现有资料，暂未找到明确答案。建议联系主办方。\n引用：SYN-061/answer:0',
    '**资料中暂无明确答案。**\n可向服务台咨询。\n引用：SYN-061/answer:0',
    '**结论**\n这份资料中暂无明确答案。\n引用：SYN-061/answer:0',
    '资料未给出明确答案，但可向服务台核对。\n引用：SYN-061/answer:0',
    '**结论**：\n抱歉，资料里没有找到明确答案，建议联系服务台。\n引用：SYN-061/answer:0'
  ]) {
    const result = c.run(`qaParseModelAnswer(${JSON.stringify(text)},source)`);
    assert.equal(result.state, 'none', text);
    assert.equal(result.answer, '');
    assert.equal(result.citations.length, 0);
  }
  for (const text of [
    '可以先提交预约。资料没有说明节假日安排。\n引用：SYN-061/answer:0',
    '资料里没有找到节假日的明确安排，但日常可按原流程提交。\n引用：SYN-061/answer:0'
  ]) {
    assert.equal(c.run(`qaParseModelAnswer(${JSON.stringify(text)},source).state`), 'grounded', text);
  }
});

test('canonical phone queries and exact titles select the same source across modes', () => {
  const c = searchApp();
  c.run(`
    BANK = makeBank(
      makeItem('SYN-01','示例服务台联系方式','示例服务台电话：021-2345 6789。'),
      makeItem('SYN-02','其他业务流程','先联系服务台，电话以公告为准。')
    );
    const pick = q => [searchRun(q,'fwd')[0]?.item.id, searchRun(q,'rev')[0]?.item.id,
      qaDecide(q,qaEvidence(q)).citations?.[0]].join('|');
  `);
  for (const q of ['23456789','021-23456789','０２１－２３４５６７８９','+86 21 23456789','(021) 2345 6789','示例服务台联系方式']) {
    assert.equal(c.run(`pick(${JSON.stringify(q)})`),'SYN-01|SYN-01|SYN-01/answer:0');
  }
  assert.equal(c.run("pick('234567890')"),'||');
});

test('required conditions distinguish a parking limit, live seat availability and unrelated login eligibility', () => {
  const c = searchApp();
  c.run(fs.readFileSync('src/app.views.js', 'utf8'));
  c.run(`
    const garage = makeItem('SYN-G','车库管理','校内车库限高2米。');
    garage.phrasings = ['车库限高多少'];
    const shuttle = makeItem('SYN-B','校园班车服务','校园班车每日往返；每班限载30人。');
    const alumni = makeItem('SYN-A','校友入校流程','校友通过线上入口预约。');
    alumni.steps = [{text:'访问校友福利页面',links:[{u:'https://example.invalid/alumni',t:''}]}];
    const card = makeItem('SYN-C','Card Exchange制卡系统操作','制卡照片上传网址：https://example.invalid/upload。');
    BANK = makeBank(garage,shuttle,alumni,card);
    const decide = q => qaDecide(q,qaEvidence(q));
  `);
  for (const q of ['What is the parking garage height limit?','车库限高多少','167厘米的车能进车库吗']) {
    assert.equal(c.run(`decide(${JSON.stringify(q)}).citations[0]`),'SYN-G/answer:0');
  }
  for (const q of ['附近的车库限高多少','今天班车还有座吗','车库限高多少，能在门口办月票吗',
    '制卡照片上传网址是什么，能用非学校邮箱登录吗']) {
    assert.equal(c.run(`decide(${JSON.stringify(q)}).state`),'need',q);
  }
  assert.equal(c.run("decide('校友预约入校网址在哪里').citations[0]"),'SYN-A/steps:0');
  assert.equal(c.run("decide('制卡照片上传网址是什么').citations[0]"),'SYN-C/answer:0');
  assert.match(c.run("qaAnswerLinks(decide('校友预约入校网址在哪里').evidence)"),/href="https:\/\/example\.invalid\/alumni"/);
});

test('parking scope, replacement duration and shared-computer photo variants require the requested evidence', () => {
  const c = searchApp();
  c.run(fs.readFileSync('src/app.views.js', 'utf8'));
  c.run(`
    const garage = makeItem('SYN-G','车库管理','校内车库限高2米。');
    const card = makeItem('SYN-C','校园卡补办指南','办理时效：提交申请后2个工作日完成制卡。');
    card.answer.push({text:'2026年1月25日更新补卡指南；新卡存放2至3天。'});
    card.steps = [{text:'线上提交补卡申请。'},{text:'等待2个工作日制卡完成。'}];
    card.special = [{text:'丢失卡片需立即挂失，72小时内必须完成补卡。'}];
    const service = makeItem('SYN-S','Card Exchange制卡系统操作','制卡照片上传网址：https://example.invalid/upload。');
    BANK = makeBank(garage,card,service);
    const decide = q => qaDecide(q,qaEvidence(q));
  `);
  for (const q of ['校外停车场限高多少','不在校园里的车库限高多少','商场停车场有限高吗','云帆中心车库限高多少',
    '校内车库和酒店停车场的限高分别是多少']) {
    const result = c.run(`decide(${JSON.stringify(q)})`);
    assert.equal(result.state,'need',q);
    assert.match(result.clarify,/只确认了校内车库限高/u,q);
    assert.equal(result.evidence.length,0,q);
    for (const mode of ['fwd','rev']) assert.equal(c.run(`searchRun(${JSON.stringify(q)},'${mode}').length`),0,q);
  }
  for (const q of ['补卡要多久','补办校园卡要几天','How long does it take to replace a campus card?']) {
    const result = c.run(`decide(${JSON.stringify(q)})`);
    assert.equal(result.state,'grounded',q);
    assert.equal(result.citations[0],'SYN-C/answer:0',q);
    assert.match(result.answer,/提交申请后2个工作日/u,q);
  }
  for (const q of ['周末补卡要多久','能用公共电脑保存的照片上传吗','公用计算机里存储的图片能提交吗']) {
    const result = c.run(`decide(${JSON.stringify(q)})`);
    assert.equal(result.state,'need',q);
    assert.ok(result.clarify,q);
    assert.ok(!result.answer,q);
  }
  c.run("BANK = makeBank(makeItem('SYN-C','校园卡补办指南','1月25日更新指南。挂失后72小时内必须补卡。新卡存放2天。'))");
  assert.equal(c.run("decide('补卡要多久').state"),'need');
});

test('English production-time queries and post-production pickup cite different facts', () => {
  const c = searchApp();
  const gate = JSON.parse(fs.readFileSync('release/retrieval-gate-v2.9.25.json', 'utf8'));
  c.run(fs.readFileSync('src/app.views.js', 'utf8'));
  c.run(`
    const card = makeItem('FAQ-007','校园卡补办指南','办理时效：提交申请后2个工作日完成制卡。');
    card.answer.unshift({text:'从服务台咨询补卡。'});
    card.answer.push({text:'新卡制好后存放2至3天，再转自助服务机。'});
    card.steps = [{text:'线上提交补卡申请。'},{text:'按提示上传材料。'},{text:'等待2个工作日制卡完成。'},
      {text:'2天内前往服务台柜台领卡；超期至自助服务机取卡。'}];
    const rival = makeItem('FAQ-108','Campus Card Other Services','Other card replacement time');
    BANK = makeBank(card,rival);
    const decide = q => qaDecide(q,qaEvidence(q));
  `);
  for (const { question, expectedState, requiredLocalCitations } of gate) {
    const input = JSON.stringify(question);
    const decision = c.run('decide(' + input + ')');
    assert.equal(decision.state,expectedState,question);
    if (expectedState === 'need') {
      assert.ok(decision.clarify && !decision.answer,question);
      continue;
    }
    const [ref] = requiredLocalCitations;
    assert.ok(decision.localOnly,question);
    assert.equal(decision.citations[0],ref,question);
    assert.match(decision.answer, ref.endsWith('/steps:3') ? /2天内.{0,20}柜台领卡；超期.{0,20}自助服务机取卡/u : /提交申请后2个工作日完成制卡/u);
  }
  assert.equal(c.run("searchQueryText('credit card replacement time')"),'credit card replacement time');
  assert.equal(c.run("searchQueryText('how many working days to replace a campus card by mail')"),
    'how many working days to replace a campus card by mail');
  c.run("BANK = makeBank(makeItem('FAQ-007','校园卡补办指南','提交申请后2个工作日完成制卡。'))");
  assert.equal(c.run("decide('补卡完成后几天内要领取').state"),'need');
});

test('person answers scope both the answer and evidence preview to the requested fields', () => {
  const c = searchApp();
  c.run(`
    const org = makeItem('FAQ-039','示例组织岗位职责','资深值班员 Jia Sample：负责演练协调。');
    org.steps = [{text:'培训对接甲老师；排班对接乙老师。'}];
    const roster = makeItem('FAQ-121','示例人员联系',
      '工作人员：示例甲Jia Sample（Coordinator，13000000000 / 20000001，jia@example.invalid，A101）；示例乙Yi Sample（Advisor，20000002，yi@example.invalid，A102）；示例丙Bing Sample（Observer，20000003，bing@example.invalid，A103）。');
    QA_PERSON_EXTRA['示例甲'] = ['甲老师','示例顾问'];
    QA_PERSON_EXTRA['示例乙'] = ['乙老师','示例顾问'];
    BANK = makeBank(org,roster);
    const lookup = q => qaDecide(q,qaEvidence(q));
  `);
  for (const q of ['示例甲负责什么？', 'Sample Jia 的职责是什么？', '甲老师负责哪块业务？']) {
    const result = c.run('lookup(' + JSON.stringify(q) + ')');
    assert.ok(result.localOnly);
    assert.match(result.answer, /演练协调/);
    assert.match(result.answer, /培训对接甲老师/);
    assert.doesNotMatch(result.answer, /排班|示例乙|乙老师|2000000|@|A10/);
    assert.deepEqual(Array.from(result.citations), ['FAQ-039/answer:0','FAQ-039/steps:0']);
    assert.ok(result.evidence.every(e => !/排班|示例乙|乙老师|2000000|@|A10/.test(e.text)));
  }
  const phone = c.run("lookup('甲老师电话多少？')");
  assert.match(phone.answer,/13000000000.+20000001/);
  assert.doesNotMatch(phone.answer,/20000002|@|A10|演练/);
  assert.deepEqual(Array.from(phone.citations), ['FAQ-121/answer:0']);
  assert.doesNotMatch(phone.evidence[0].text,/示例乙|20000002|@|A10/);
  const office = c.run("lookup('示例甲办公室在哪里？')");
  assert.match(office.answer,/A101/);
  assert.doesNotMatch(office.answer,/@|20000001|A102|演练/);
  const mobile = c.run("lookup('示例甲手机号和邮箱是什么？')");
  assert.match(mobile.answer,/13000000000/);
  assert.match(mobile.answer,/jia@example\.invalid/);
  assert.doesNotMatch(mobile.answer,/2000000|yi@|A10/);
  for (const q of ['示例丙负责什么？','示例顾问的电话？','示例甲和示例乙的电话分别是什么？','示例甲的私人邮箱是什么？',
    '示例甲的微信号？','What is Sample Jia’s WhatsApp?','甲老师的生日？','示例甲的微信号和邮箱？',
    '示例甲的微信号，顺便问校友预约入校网址在哪？']) {
    assert.equal(c.run('qaEvidence(' + JSON.stringify(q) + ').length'),0,q);
    const result = c.run('lookup(' + JSON.stringify(q) + ')');
    assert.equal(result.state,'need',q);
    assert.ok(result.clarify,q);
    assert.equal(result.evidence.length,0,q);
  }
});

test('a scoped flight-permission question has a local answer from the approval paragraph', () => {
  const c = searchApp();
  c.run(`
    const policy = makeItem('FAQ-032','无人机校园飞行合规管理',
      '空域判定：前滩校区属于管制空域，无论机型大小，飞行前必须提交审批，按规定完成起飞和降落报备。');
    policy.answer.push({text:'未实名登记飞行可处200元以下罚款。'});
    BANK = makeBank(policy);
    const lookup = q => qaDecide(q,qaEvidence(q));
  `);
  for (const q of ['前滩校区无人机可以飞吗','学校能飞无人机吗','请问，前滩是管制空域吗，谢谢','前滩校区轻型无人机不用审批能飞吗','前滩校区是什么空域',
    '前滩校园无人机','前滩校区无人机飞行规则']) {
    const result = c.run('lookup(' + JSON.stringify(q) + ')');
    assert.equal(result.state,'grounded',q);
    assert.ok(result.localOnly,q);
    assert.match(result.answer,/管制空域.*审批/u,q);
    assert.doesNotMatch(result.answer,/罚款|200元/u,q);
    assert.deepEqual(Array.from(result.citations),['FAQ-032/answer:0'],q);
    assert.equal(result.evidence.length,1,q);
  }
  assert.match(c.run("lookup('前滩校区无人机可以飞吗').answer"),/^未经审批，不能直接飞/u);
  for (const q of ['前滩校区附近公园能飞无人机吗','世纪大道校区无人机可以飞吗','今天前滩校区无人机可以飞吗']) {
    const result = c.run('lookup(' + JSON.stringify(q) + ')');
    assert.equal(result.state,'need',q);
    assert.ok(result.clarify,q);
    assert.equal(result.evidence.length,0,q);
  }
  const fine = c.run("qaEvidence('无人机未实名登记会罚多少钱？')");
  assert.ok(fine.some(e => e.pointId === 'answer:1' && /罚款/.test(e.text)));
  c.run("BANK = makeBank(makeItem('FAQ-032','无人机校园飞行合规管理','无人机飞行前请查看天气。'))");
  assert.equal(c.run("lookup('前滩校区无人机可以飞吗').state"),'need');
  c.run("BANK = makeBank(makeItem('FAQ-032','无人机校园飞行合规管理','前滩校区不属于管制空域；大型无人机飞行前必须提交审批。'))");
  assert.equal(c.run("lookup('前滩校区无人机可以飞吗').state"),'need');
});

test('short visitor and terrace policy queries select the relevant rules and their complete sources', () => {
  const c = searchApp();
  c.run(`
    const campus = makeItem('SYN-C','访客预约','学生访客预约进校，登记后走模拟入口。');
    const dorm = makeItem('SYN-D','宿舍访客管理','预约前提：被访人为在册住宿学生，须有住宿权限。');
    dorm.answer.push(
      {text:'预约渠道：访客可线上预约，也可到岗现场登记。'},
      {text:'陪同要求：住户必须全程现场陪同。'},
      {text:'离场时限：访客须在23:00前离开。'},
      {text:'女生楼层的特殊规定详见其他条款。'});
    const terrace = makeItem('SYN-T','外露台与内露台门禁','外露台：全天上锁，仅工程等授权人员可进入。');
    terrace.answer.push(
      {text:'内露台：开放时段教职工可以刷卡，学生无权限。'},
      {text:'内露台锁闭时段：模拟点位22:00至07:00。'});
    BANK = makeBank(campus,dorm,terrace);
    const lookup = q => qaDecide(q,qaEvidence(q));
  `);
  for (const [question,id,points] of [
    ['学生访客进校宿舍','SYN-D',[0,1,2,3]],
    ['我想了解宿舍访客管理','SYN-D',[0,1,2,3]],
    ['能介绍一下宿舍访客管理吗','SYN-D',[0,1,2,3]],
    ['宿舍访客最晚几点走','SYN-D',[3]],
    ['朋友在寝室待到夜里，最迟要什么时候离场','SYN-D',[3]],
    ['访客在住宿楼的离开截止时间','SYN-D',[3]],
    ['By what time must visitors leave the dormitory?','SYN-D',[3]],
    ['学生访客进宿舍规定','SYN-D',[0,1,2,3]],
    ['访客进宿舍规定','SYN-D',[0,1,2,3]],
    ['外露台进出规则','SYN-T',[0]],
    ['内露台门禁规则','SYN-T',[1,2]],
    ['内外露台规则','SYN-T',[0,1,2]],
    ['内露台什么时候锁门','SYN-T',[2]]
  ]) {
    const q = JSON.stringify(question);
    const answer = c.run(`lookup(${q})`);
    assert.equal(answer.state,'grounded',question);
    assert.ok(answer.localOnly && answer.answer,question);
    assert.deepEqual(Array.from(answer.citations),points.map(index => `${id}/answer:${index}`),question);
    for (const direction of ['fwd','rev']) assert.equal(c.run(`searchRun(${q},'${direction}')[0]?.item.id`),id,question);
  }
  for (const q of ['学生访客进校','外露台进出规则，保洁员工能开门吗','宿舍访客能留宿吗']) {
    assert.equal(c.run(`searchFocusedRule(${JSON.stringify(q)})`),null,q);
  }
  assert.equal(c.run("searchTitleOwner('我想了解宿舍访客管理，能留宿吗')"), null);
  c.run('BANK = makeBank(campus,{...dorm,answer:dorm.answer.slice(0,3)});');
  assert.equal(c.run("lookup('学生访客进宿舍规定').state"),'need');
  assert.equal(c.run("lookup('外露台进出规则').state"),'need');
});

test('colloquial AED locations require the actual locations passage and campus scope', () => {
  const c = searchApp();
  c.run(`
    const aed = makeItem('SYN-AED','AED设备分布与应急操作','AED点位：教学楼大厅和宿舍楼入口。');
    aed.answer.push({text:'AED仅可用于模拟急救流程。'});
    BANK = makeBank(aed);
    const lookup = q => qaDecide(q,qaEvidence(q));
  `);
  for (const question of ['校区里哪几个地方装有自动体外除颤器','学校和宿舍的 AED 分别在哪些点',
    'Where are the AED units located around campus and in residence halls?']) {
    const result = c.run(`lookup(${JSON.stringify(question)})`);
    assert.equal(result.state,'grounded',question);
    assert.ok(result.localOnly,question);
    assert.match(result.answer,/教学楼大厅和宿舍楼入口/u,question);
    assert.deepEqual(Array.from(result.citations),['SYN-AED/answer:0'],question);
  }
  assert.equal(c.run("lookup('隔壁医院哪几个地方装有自动体外除颤器').state"),'need');
  assert.equal(c.run("aedLocationRule('校区里哪几个地方装有自动体外除颤器，还可以借回家吗')"),null);
  c.run('BANK = makeBank({...aed,answer:aed.answer.slice(1)});');
  assert.equal(c.run("lookup('校区里哪几个地方装有自动体外除颤器').state"),'need');
});

test('expired residence permits never imply school handling or payment', () => {
  const c = searchApp();
  c.run(`
    BANK = makeBank(makeItem('SYN-PERMIT','居住证办理流程','居住证有效期1年，到期前完成线上续证更新。',
      ['居住证过期未及时更新会失效，需重新走完整登记流程。']));
    const lookup = q => qaDecide(q,qaEvidence(q));
  `);
  assert.equal(c.run("lookup('居住证过了截止日需要重新办理吗').citations?.[0]"),'SYN-PERMIT/special:0');
  assert.equal(c.run("lookup('居住证还没过有效期怎么续签').citations?.[0]"),'SYN-PERMIT/answer:0');
  for (const question of ['居住证过有效期还能续吗，学校帮代办并承担费用吗',
    '居住证已经到期未续，学校能报销重新办理的支出吗']) {
    const result = c.run(`lookup(${JSON.stringify(question)})`);
    assert.equal(result.state,'need',question);
    assert.match(result.clarify,/代办或费用承担/u,question);
    assert.ok(!result.answer && !result.citations?.length,question);
  }
});

test('known sources do not authorize database facts about a different scope or a live condition', () => {
  const c = searchApp();
  c.run(`
    const pass = makeItem('SYN-PASS','访客预约', '普通访客使用访客系统申请。');
    const shuttle = makeItem('SYN-BUS','宿舍班车', '班车停靠模拟校区与宿舍。');
    BANK = makeBank(pass,shuttle);
    const lookup = q => qaDecide(q,qaEvidence(q));
  `);
  for (const [question, clarify] of [
    ['学生访客预约链接是哪一个，能用企业微信的组织账号登录吗', /企业微信/u],
    ['今天去宿舍的校车还剩哪些座位', /实时余座/u],
    ['朋友住在隔壁学校的宿舍，晚间访客什么时候必须离场', /所问学校/u],
    ['寝室的访客离场时间有没有针对跨年夜的延时例外', /延时例外/u]
  ]) {
    const result = c.run(`lookup(${JSON.stringify(question)})`);
    assert.equal(result.state,'need',question);
    assert.match(result.clarify,clarify,question);
    assert.ok(!result.answer && !result.citations?.length,question);
  }
});

test('equipment handoff requires the stated situation and exposes only matching clauses', () => {
  const c = searchApp();
  c.run(`
    const item = makeItem('SYN-OPS','失物招领处理路径',
      '围巾交模拟失物台。拾获充电宝不登记，直接交模拟甲；充电宝如一个月后仍无人认领，由模拟乙回收处理。非国标拖线板直接交模拟丙处理。');
    BANK=makeBank(item);
    const answer=q=>qaDecide(q,qaEvidence(q));
  `);
  for (const [q, include, omit] of [
    ['充电宝捡到了怎么处理？', /模拟甲/, /模拟乙|模拟丙/],
    ['请问，充电宝捡到了怎么处理，谢谢', /模拟甲/, /模拟乙|模拟丙/],
    ['我在校内捡到一个充电宝，需要登记吗？', /模拟甲/, /模拟乙|模拟丙/],
    ['充电宝无人认领怎么办？', /模拟甲.*一个月后.*模拟乙/, /模拟丙/],
    ['非国标拖线板怎么处理？', /模拟丙/, /模拟甲|模拟乙/],
    ['捡到充电宝怎么办，非国标拖线板交给谁？', /模拟甲[\s\S]*模拟丙/, /模拟乙/]
  ]) {
    const query = JSON.stringify(q);
    const result = c.run(`answer(${query})`);
    assert.ok(result.localOnly,q);
    assert.match(result.answer,include,q);
    assert.doesNotMatch(result.answer,omit,q);
    assert.doesNotMatch(result.evidence[0].text,/围巾/u,q);
    assert.deepEqual(Array.from(result.citations),['SYN-OPS/answer:0'],q);
    for (const mode of ['fwd','rev']) {
      const preview = c.run(`searchRun(${query},'${mode}')[0]?.best.text`);
      assert.match(preview,include,q);
      assert.doesNotMatch(preview,omit,q);
    }
  }
  for (const q of ['拖线板交给谁？','国标拖线板坏了怎么处理？','我的充电宝被偷了怎么办？',
    '宿舍拖线板起火怎么办？','非国标拖线板要登记吗？','捡到充电宝要登记吗，能不能自己拿走？']) {
    const result = c.run(`answer(${JSON.stringify(q)})`);
    assert.equal(result.state,'need',q);
    assert.ok(result.clarify,q);
    assert.equal(result.evidence.length,0,q);
  }
  c.run("BANK=makeBank({...item,answer:[{text:'资料缺少实际交接句。'}]});");
  assert.equal(c.run("answer('充电宝捡到了怎么处理？').state"),'need');
});

test('a unique title followed by a procedure request returns all steps in order', () => {
  const c = searchApp();
  const result = c.run(`
    const entry = {
      ...makeItem('SYN-1', '模拟办理事项', '模拟概况。'),
      steps: ['准备申报材料。', '填写申请表。', '核对并提交。', '保存回执。'].map(text => ({text}))
    };
    BANK=makeBank(entry);
    const answer = q => qaDecide(q,qaEvidence(q));
    answer('模拟办理事项的完整操作步骤是什么？');
  `);
  assert.equal(result.state, 'grounded');
  assert.equal(result.localOnly, true);
  assert.deepEqual(Array.from(result.citations), [0, 1, 2, 3].map(i => 'SYN-1/steps:' + i));
  assert.match(result.answer, /准备申报材料[\s\S]*保存回执/u);
  c.run("BANK=makeBank({...entry,steps:[]});");
  assert.equal(c.run("answer('模拟办理事项的完整操作步骤是什么？').state"), 'need');
  c.run("BANK=makeBank(entry,{...entry,id:'SYN-2'});");
  assert.equal(c.run("Boolean(searchProcedureRequest('模拟办理事项的完整操作步骤是什么？'))"), false);
  assert.equal(c.run("Boolean(searchProcedureRequest('模拟办理事项的完整操作步骤是什么，还能代办吗？'))"), false);
});

test('procedure matching retains the longest exact title before the suffix', () => {
  const c = searchApp();
  c.run(`
    const generic = {...makeItem('SYN-SYSTEM','模拟系统','入口。'),steps:[{text:'查看入口。'}]};
    const operating = {...generic,id:'SYN-OPERATE',title:'模拟系统操作',steps:[{text:'先登录。'},{text:'选择事项。'}]};
    BANK=makeBank(generic,operating);
  `);
  assert.equal(c.run("searchProcedureRequest('模拟系统操作步骤')?.doc.item.id"), 'SYN-OPERATE');
  assert.equal(c.run("searchProcedureRequest('模拟系统的操作步骤')?.doc.item.id"), 'SYN-SYSTEM');
  assert.equal(c.run("searchProcedureRequest('模拟系统操作步骤可以代办吗')"), null);
  c.run("BANK=makeBank(operating);");
  assert.equal(c.run("searchProcedureRequest('模拟系统的操作步骤')?.doc.item.id"), 'SYN-OPERATE');
  c.run("BANK=makeBank(generic,operating,{...operating,id:'SYN-DUP'});");
  assert.equal(c.run("searchProcedureRequest('模拟系统操作步骤')"), null);
});

test('reviewed intents require all pinned sources and leave additional conditions unanswered', () => {
  const c = searchApp();
  c.run(`
    const reviewedCard = {...makeItem('SYN-PILOT', '合成办理事项', '核验原件。'),
      steps: [{text:'提交申请。'},{text:'保存凭证。'}]};
    BANK = makeBank(reviewedCard);
    QA_INTENTS.rules = [{
      itemId: 'SYN-PILOT',
      required: [
        {pointId:'answer:0',sourceText:'核验原件。'},
        {pointId:'steps:0',sourceText:'提交申请。'},
        {pointId:'steps:1',sourceText:'保存凭证。'}
      ]
    }];
    QA_INTENT_QUERIES.set('假想业务怎么办', 0);
    const reviewedDecision = question => qaDecide(question, qaEvidence(question));
  `);
  const grounded = c.run("reviewedDecision('请问，假想业务怎么办？')");
  assert.equal(grounded.localOnly, true);
  assert.match(grounded.answer, /核验原件。[\s\S]*1．提交申请。[\s\S]*2．保存凭证。/u);
  assert.deepEqual(Array.from(grounded.citations), ['SYN-PILOT/answer:0','SYN-PILOT/steps:0','SYN-PILOT/steps:1']);
  for (const mode of ['fwd','rev']) {
    assert.equal(c.run(`searchRun('假想业务怎么办','${mode}')[0]?.item.id`), 'SYN-PILOT');
  }
  const extra = c.run("reviewedDecision('假想业务怎么办，还能代办吗？')");
  assert.equal(extra.state, 'need');
  assert.equal(extra.evidence.length, 0);
  assert.equal(extra.answer, undefined);
  c.run("BANK=makeBank({...reviewedCard, steps:[{text:'提交申请。'},{text:'取回三张凭证。'}]});");
  const changed = c.run("reviewedDecision('假想业务怎么办')");
  assert.equal(changed.state, 'need');
  assert.equal(changed.evidence.length, 0);
  assert.match(changed.clarify, /原文已更新/u);
});

test('reviewed clause templates preserve qualifiers and reject unverified additions', () => {
  const c = searchApp();
  c.run(`
    BANK = makeBank(makeItem('SYN-REVIEW', '本校模拟流程', '本校已核验人员交原件。'));
    QA_INTENTS.rules = [{itemId:'SYN-REVIEW', required:[{pointId:'answer:0', sourceText:'本校已核验人员交原件。'}]}];
    QA_INTENT_QUERIES.set('模拟事项怎么办', 0);
    QA_INTENTS.templates = [
      {parts:[['本校'],['已核验'],['','现在'],['要交什么','要提交哪些材料']], destination:0},
      {parts:[['本校'],['未核验'],['要交什么']], destination:'请先核验。'}
    ];
    const byQuestion = q => qaDecide(q, qaEvidence(q));
  `);
  const answer = c.run("byQuestion('麻烦帮我确认，本校已核验，现在要交什么？谢谢您')");
  assert.equal(answer.state, 'grounded');
  assert.deepEqual(Array.from(answer.citations), ['SYN-REVIEW/answer:0']);
  assert.equal(c.run("searchRun('本校已核验要提交哪些材料','rev')[0]?.item.id"), 'SYN-REVIEW');
  assert.equal(c.run("qaReviewedIntent('外校已核验要交什么')"), null);
  for (const [query, expected] of [
    ['本校已核验要交什么？可以用复印件吗？', /额外问到/u],
    ['本校未核验要交什么？能跳过这一步吗？', /先核验/u],
  ]) {
    const decision = c.run(`byQuestion(${JSON.stringify(query)})`);
    assert.equal(decision.state, 'need');
    assert.equal(decision.evidence.length, 0);
    assert.match(decision.clarify, expected);
  }
  c.run(`QA_INTENTS.templates.push({
    parts:[['本校'],['已核验'],['要交什么']], destination:'请确认资格。'
  });`);
  assert.match(c.run("byQuestion('本校已核验要交什么').clarify"), /多个业务场景/u);
});

test('explicit source requests resolve current IDs and titles without answering an extra clause', () => {
  const c = searchApp();
  for (const input of ['查看条目 ＳＹＮ－００１ 原文', '查看校园卡补办指南的知识库原文']) {
    const query = JSON.stringify(input);
    assert.equal(c.run(`searchRun(${query},'rev')[0]?.item.id`), 'SYN-001');
    assert.equal(c.run(`qaDecide(${query},qaEvidence(${query})).citations.join(',')`), 'SYN-001/answer:0');
  }
  for (const input of ['查看条目 SYN-999 原文', '查看校园卡补办指南的知识库原文，能不能用他人的卡？']) {
    const query = JSON.stringify(input);
    assert.equal(c.run(`searchRun(${query},'fwd').length`), 0);
    assert.equal(c.run(`qaDecide(${query},qaEvidence(${query})).state`), 'need');
  }
});

test('local phrase mapping requires the approved question, complete evidence and matching live text', () => {
  const c=searchApp();
  c.run(`
    const sample=makeItem('SYN-070','示例申请','申请人需本人到场。',['周末需预约。']);
    sample.phrasings=['示例怎么申请？','示例资料受限吗？'];
    QA_PHRASE_PLAN[sample.id]={0:['answer:0','special:0'],1:'internal'};
    DEFAULT_BANK=makeBank(sample);
    BANK=structuredClone(DEFAULT_BANK);
    const askMapped = q => qaDecide(q,qaEvidence(q));
  `);
  assert.equal(c.run("askMapped('请问，示例怎么申请？谢谢').citations.join(',')"), 'SYN-070/answer:0,SYN-070/special:0');
  assert.equal(c.run("askMapped('示例怎么申请，另外能跳过预约吗？').state"),'need');
  assert.equal(c.run("askMapped('示例资料受限吗？').evidence.length"),0);
  c.run("BANK.items[0].special[0].text='新条款'");
  assert.equal(c.run("askMapped('示例怎么申请？').state"),'need');
  c.run("BANK.items[0].phrasings.reverse()");
  assert.equal(c.run("qaMappedPhrase('示例怎么申请？')"),null);
});

test('excerpt offsets are code points and private section previews are withheld',()=>{
  const c=searchApp();
  c.run(`
    const entry=makeItem('SYN-080','业务示例','🎉示例甲；示例乙');
    entry.phrasings=['查看示例甲'];
    entry.answer.push({label:'管理',body:'密码：合成样本',text:'管理：密码：合成样本'});
    QA_PHRASE_PLAN[entry.id]={0:[['answer:0',1,4]]};
    DEFAULT_BANK=makeBank(entry);
    BANK=structuredClone(DEFAULT_BANK);
  `);
  assert.equal(c.run("qaMappedPhrase('查看示例甲').answer"),'示例甲');
  assert.equal(c.run("qaEvidence('查看示例甲')[0].text"),'示例甲');
  assert.equal(c.run("qaEvidence('业务示例的管理').length"),0);
  assert.equal(c.run("qaDecide('业务示例的管理',[]).state"),'need');
});

test('residence power separates apartment totals, individual devices, exclusions and emergencies', () => {
  const c=searchApp();
  c.run("QA_HANDBOOK.fireLocal=[{text:'local A'},{text:'local B'}]");
  const lookup=q=>c.run('qaPowerLookup('+JSON.stringify(q)+',searchPhraseKey('+JSON.stringify(q)+'),false)');
  assert.equal(lookup('请问，宿舍用电，谢谢！').power,'overview');
  assert.equal(lookup('学生公寓用电有什么要求').power,'overview');
  assert.match(lookup('寝室套间合计2000瓦合规吗').answer,/不符合/);
  assert.match(lookup('宿舍公区800瓦能用吗').answer,/未超过/);
  assert.match(lookup('宿舍公区800.01瓦能用吗').answer,/超过限值，禁止/);
  assert.match(lookup('宿舍能用700瓦的电热毯吗').answer,/禁止使用电热毯/);
  assert.ok(lookup('校外宿舍用电').clarify);
  assert.ok(lookup('宿舍公区用电可以免审批吗').clarify);
  assert.equal(lookup('宿舍拖线板起火怎么办'),null);
  assert.equal(lookup('宿舍访客是校外人员'),null);
});

test('new topic wrappers reuse only a unique title and keep extra conditions', () => {
  const c=searchApp();

  const lookup=q=>c.run('qaTopicRequest('+JSON.stringify(q)+')');
  assert.ok(lookup('麻烦介绍一下校园卡补办指南').citations[0].startsWith('SYN-001/'));
  assert.equal(lookup('麻烦介绍一下校园卡补办指南，另外可以免审批吗').state,'need');
  assert.equal(lookup('校外校园卡补办指南'),null);
  c.run("BANK = makeBank(...BANK.items, makeItem('SYN-006','校园卡补办指南','冲突来源'))");
  assert.equal(lookup('麻烦介绍一下校园卡补办指南'),null);
});
