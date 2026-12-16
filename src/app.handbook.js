// The handbook is a separate source collection, outside the practice bank and model context.
const QA_HANDBOOK = /*PRIVATE_QA_HANDBOOK*/{};
const QA_HANDBOOK_ENTRIES = new Map((QA_HANDBOOK.entries || []).map(entry => [entry.id, entry]));
const QA_HANDBOOK_PASSAGES = new Map((QA_HANDBOOK.passages || []).map(p => [p.ref, p]));
const QA_HANDBOOK_PATTERNS = (QA_HANDBOOK.rules || []).flatMap(rule =>
  (rule.patterns || []).map(pattern => ({ rule, re: new RegExp('^(?:' + pattern + ')$', 'u') })));
const QA_HANDBOOK_GUARDS = (QA_HANDBOOK.guards || []).map(guard =>
  ({ ...guard, re: new RegExp('^(?:' + guard.pattern + ')$', 'u') }));
const QA_HANDBOOK_PREFIX = /^(?:(?:按照?|根据|依据|查看|请看|查|打开))?(?:2026年?秋季学生行为准则|2026秋季手册|2026版手册|学生行为准则|社区行为准则|学生手册|行为手册|fall2026communitystandardshandbook|手册)(?:中|里|上|关于)?/u;

function qaHandbookEntry(id) {
  return QA_HANDBOOK_ENTRIES.get(id);
}

function qaHandbookEvidence(ref) {
  const passage = QA_HANDBOOK_PASSAGES.get(ref);
  if (!passage || !passage.text?.trim()) return null;
  const entry = qaHandbookEntry(passage.entry);
  if (!entry) return null;
  return { itemId: entry.id, title: entry.title, pointId: passage.point,
    locator: passage.locator, sec: 'answer', text: passage.text, score: 100, strong: true, handbook: true };
}

function qaHandbookSource(ref) {
  if (typeof ref === 'string') return qaHandbookEvidence(ref);
  const source = qaParagraphs().find(p => qaEvidenceKey(p) === ref.ref && p.text === ref.text);
  return source && { ...source, score: 100, strong: true };
}

function qaHandbookRule(key) {
  const exact = QA_HANDBOOK.phrases[key];
  if (Number.isInteger(exact)) return QA_HANDBOOK.rules[exact];
  if (key.length > 140) return null;
  const matches = new Set(QA_HANDBOOK_PATTERNS.filter(route => route.re.test(key)).map(route => route.rule));
  if (matches.size > 1) return { clarify: '这句话对应多个手册场景，请补充身份、地点或办理事项。' };
  return matches.values().next().value;
}

function qaHandbookLookup(question) {
  if (!QA_HANDBOOK_ENTRIES.size) return null;
  const raw = String(question).normalize('NFKC');
  const key = searchPhraseKey(raw).replace(/^(?:(?:我)?想问(?:一下|下)?|麻烦问一下|请帮我查一下)/u,'');
  const plain = key.replace(QA_HANDBOOK_PREFIX, '');
  const scoped = plain !== key;
  // Normalization for text matching drops decimal points and a minus sign.
  // Route numeric questions through the raw-value check before any text-only rule.
  const numericPower = /(?:宿舍|公寓|寝室)/u.test(plain) && /[0-9](?:w|瓦)/u.test(plain);
  const rule = numericPower ? null : qaHandbookRule(plain);
  if (rule && (!rule.handbookOnly || scoped)) return rule;

  const guard = QA_HANDBOOK_GUARDS.find(candidate => (!candidate.handbookOnly || scoped) && candidate.re.test(plain));
  if (guard) return guard;

  const power = qaPowerLookup(raw,plain,scoped);
  if (power) return power;
  const overview = qaHandbookTopic(plain, scoped);
  if (overview) return overview;
  const name = plain.replace(/^(?:查看|打开|查)/u, '').replace(/(?:原文|全文)$/u, '');
  const entry = (QA_HANDBOOK.entries || []).find(row =>
    row.lookup === name || row.titleKey === name || (scoped && row.topicKey === name));
  if (entry) return { entry: entry.id, overview: true, refs: entry.refs.slice(0, 1) };

  for (const separator of raw.matchAll(/[，,；;。？！?!\n]|另外|顺便问|同时想问|以及/gu)) {
    if (!searchPhraseKey(raw.slice(separator.index + separator[0].length))) continue;
    const first = searchPhraseKey(raw.slice(0, separator.index));
    const prior = qaHandbookRule(first.replace(QA_HANDBOOK_PREFIX, ''));
    if (prior && (!prior.handbookOnly || QA_HANDBOOK_PREFIX.test(first))) {
      return { entry: prior.entry, clarify: '手册有前一项的依据。请把附加条件单独提问，以便核对适用范围。' };
    }
  }
  if (!scoped) return null;
  return { clarify: '请补充手册里要查的业务、地点或对象。你也可以在普通检索打开「学生行为准则（2026 秋）」目录。' };
}

function qaHandbookDecision(question) {
  const match = qaHandbookLookup(question);
  if (!match) return null;
  const evidence = (match.refs || []).map(qaHandbookSource).filter(Boolean);
  if (match.clarify) return { state: 'need', evidence, clarify: match.clarify, handbook: true };
  if (!evidence.length || evidence.length !== match.refs.length) {
    return { state: 'need', evidence: [], clarify: '必需原文有变化，请核对手册及对应岗位依据。', handbook: true };
  }
  const answer = match.overview
    ? '这是 2026 秋季手册中该主题的首段。点开出处可查看该主题的收录段落与页码。\n' + evidence[0].text
    : match.answer;
  return { ...qaExcerpt(evidence, answer), handbook: true, power:match.power };
}

function qaHandbookSearch(question) {
  const match = qaHandbookLookup(question);
  if (!match) return null;
  const entry = qaHandbookEntry(match.entry);
  if (!entry) return [];
  const passage = (match.refs || []).map(ref => QA_HANDBOOK_PASSAGES.get(ref)).find(Boolean)
    || QA_HANDBOOK_PASSAGES.get(entry.refs[0]);
  return [{ item: entry, fields: {}, score: 100, best: { f: 'answer', text: passage.summary } }];
}

function qaHandbookCatalogHTML() {
  if (!QA_HANDBOOK_ENTRIES.size) return '';
  return '<details class="card"><summary>学生行为准则（2026 秋）</summary>'
    + '<div class="chips" style="margin-top:12px">'
    + [...QA_HANDBOOK_ENTRIES.values()].map(entry =>
      '<button type="button" class="chip chip-btn" data-open="' + esc(entry.id) + '">'
        + esc(entry.topic) + '</button>').join('')
    + '</div></details>';
}

function qaHandbookDrawerHTML(entry) {
  const contents = entry.refs.map(ref => {
    const p = QA_HANDBOOK_PASSAGES.get(ref);
    const source = QA_HANDBOOK.sources[p.source];
    return '<div class="block"><div class="block-h">' + esc(p.locator)
      + '</div><p class="tiny muted">' + esc(source.title)
      + (source.effective ? ' · ' + esc(source.effective) + ' 生效' : '')
      + '</p><ul class="bullets"><li data-pt="' + esc(p.point) + '"><span>'
      + esc(p.text) + '</span></li></ul></div>';
  }).join('');
  const related = entry.related.filter(id => itemById(id)).map(id =>
    '<button type="button" class="chip chip-btn" data-open="' + esc(id) + '">'
      + esc(id + ' ' + itemById(id).title) + '</button>').join('');
  return '<div class="reveal"><p class="small muted">Fall 2026 Community Standards Handbook · 附件快照</p>'
    + contents + (related ? '<div class="chips">' + related + '</div>' : '')
    + '<p class="small" style="margin-top:12px"><a href="' + esc(QA_HANDBOOK.officialURL)
    + '" target="_blank" rel="noopener">核对官网现行版本</a></p></div>';
}

// Only neutral wrappers are removed. Never erase a location, exception or number.
function qaTopicWords(key) {
  return key.replace(/^(?:麻烦介绍|我想(?:了解|问问|查)|想了解|麻烦(?:帮我)?(?:查|讲)|请(?:帮我)?(?:介绍|查|说)|帮我(?:查|介绍)|能否介绍|介绍|讲讲|说说)(?:一下|下)?/u, '')
    .replace(/(?:有哪些规定|有什么规定|是怎么规定的|怎么规定的|有哪些要求|有什么要求|有哪些注意事项|要注意什么|具体规定|相关规定|是怎样的|是啥|是什么|讲一下|怎么说|有哪些|呢)$/u,'');
}

const QA_FIRE_ID = 'HB-FAQ-042';
const QA_FIRE_REF = QA_FIRE_ID + '/ev.fire.';
const QA_FIRE_PRODUCTS = [
  ['apartment', '电暖器|电暖气|电热毯|电热垫|空调|冰箱|电烤架|电热炉|烤面包机|吐司机|烤箱|明火设备|电热丝设备'],
  ['lighting', '卤素灯|卤素照明设备'],
  ['local', '电饭锅|电饭煲|电水壶|热水壶|电磁炉|面包机'],
  ['check', '吹风机|电吹风|咖啡机|微波炉|洗衣机|电风扇|空气炸锅|台灯|设备|电器']
];
const QA_FIRE_TERMS = new RegExp(QA_FIRE_PRODUCTS.flatMap(([,names])=>names.split('|'))
  .filter(name=>name!=='设备').join('|'), 'u');
const QA_FIRE_PRODUCT = new RegExp('^(?:可以|允许|能不能|能|可不可以|可否)?(?:带入|使用|带|用|放|装)?(?:的)?('
  + QA_FIRE_PRODUCTS.map(([,names]) => names).join('|') + ')(?:可以|允许|能不能|能|可不可以|可否)?(?:带入|使用|带|用|放|装)?(?:吗|么|行不行)?$', 'u');

function qaPowerLookup(raw, plain, scoped) {
  if (!QA_HANDBOOK.fireLocal) return null;
  // An omitted residence is only inferred for a general suite limit,
  // never when deciding whether a named appliance or site is permitted.
  if (/^套间(?:内)?(?:电器)?总功率(?:限制|上限|要求|是多少)?$/u.test(plain)) plain='学生宿舍'+plain;
  if (!/宿舍|寝室|公寓/u.test(plain)) return null;
  const intro = '按 2026 秋季手册，校内学生宿舍适用以下规定。\n';
  const apt = '套间内所有房间的电器功率**合计须低于 2,000 W**，不能按每间房分别计算。';
  const common = '宿舍公共空间禁止使用**超过 800 W** 的高功率电器。';
  const caution = '功率达标也须核对禁用品类和现场规定。';
  const categories = '禁用电暖器、电热毯或电热垫、空调、冰箱、烤架、电热炉、烤面包机、烤箱等明火或电热丝设备，以及卤素照明设备。';
  const outlet = '禁止插线板串联，禁止把电器接在楼层走廊插座上。';
  const local = QA_HANDBOOK.fireLocal;
  const need = clarify => ({entry:QA_FIRE_ID, clarify, refs:[]});
  const reply = (intent, refs, answer) => ({
    entry:QA_FIRE_ID, power:intent, refs:refs.map(r => typeof r === 'string' ? QA_FIRE_REF + r : r), answer
  });
  if (/起火|着火|失火|火灾|冒烟|烧焦|触电|漏电|爆炸|救援|报警|紧急|充电器|充电宝|电动自行车|电瓶车|报修|维修|失物|捡到|拾获|非国标|交给谁/u.test(plain)) return null;
  const key = qaTopicWords(plain)
    .replace(/有(?:啥|什么|哪些)(?:限制|要求|规定)$/u, '规定')
    .replace(/(?:上限|限制)是多少(?:瓦)?$/u, '上限')
    .replace(/(?:不能|不得|不应)超过多少(?:瓦)?$/u,'上限')
    .replace(/禁用电器清单$/u,'禁用电器')
    .replace(/(?:能用|允许使用|可以使用)多大功率的电器$/u,'电器功率上限');
  const subject = /^(?:本校|校内|学校|学生|璟耀)?(?:宿舍楼?|寝室|学生公寓|校内公寓|公寓)(?:里|内)?(?:的)?/u;
  const location = key.replace(/^(?:在|能否在|能在|可以在|允许在)/u,'');
  const text = location.replace(subject,'')
    .replace(/^(?:的|里)/u,'').replace(/(?:呢|啊)$/u,'');
  const fire = /违禁电器|禁用设备|禁用品类|用电|电器|功率|瓦数|多少瓦|插线板|排插|拖线板|插座|插排|串联|电热|电饭|[0-9](?:w|瓦)|吹风机/u;
  const school = subject.test(location);
  if (!fire.test(key) && !QA_FIRE_TERMS.test(key)) return null;
  if (/校外|外校|其他学校|别的学校|自租|出租|酒店|教工|教职工|家属|租房|外面的/u.test(key)) {
    return need('这些用电条款适用于校内学生宿舍。所问地点请向当地管理方核实。');
  }
  if (!school) {
    const reversed = /^(.+?)(?:能不能|允许|能|可以)?(?:带到|带进|在)(学生公寓|公寓|寝室|宿舍)(?:可以|能不能|能|允许)?(?:使用|用)?(?:吗)?$/u.exec(key);
    if (reversed && QA_FIRE_PRODUCT.test(reversed[1])) {
      return qaPowerLookup(raw, reversed[2]+reversed[1], scoped);
    }
    return need('请说明是否为校内学生宿舍、使用位置和电器种类。');
  }
  if (!text) return null;
  if (/^公寓/u.test(location) && !scoped)
    return need('请确认是校内学生公寓还是校外住宅。手册条款只适用于校内学生宿舍。');
  if (/另外|顺便|免检|审批|或许|例外|豁免|补贴|报销|处罚|罚款/u.test(key))
    return need('手册的用电规定无法确认附加条件，请单独核实。');
  if (/^(?:消防与用电|用电(?:安全)?(?:管理)?(?:要求|规则|规定|规范|须知|注意事项|政策|守则)?|安全用电|电器(?:使用)?(?:规定|要求|规范|须知)?)$/u.test(text)) {
    const refs = ['apartment','common','lighting','strips','hallway'];
    const lines=[intro + apt, common, categories, outlet, caution];
    if (text==='消防与用电') {
      refs.push('inspection');
      lines.push('公共安全部会定期检查和维护宿舍消防设备。住户须配合检查，发现隐患须及时整改。');
    }
    if (!scoped) {
      refs.push(...local);
      lines.push('**E118 岗位要求**另列电饭煲、电水壶、电磁炉等为禁用品。人走断电，插线板不过载，不在床上充电。');
    }
    return reply('overview',refs,lines.join('\n'));
  }
  if (/^(?:用电(?:限制|上限)|(?:电器|用电)?(?:的)?(?:功率|瓦数)(?:限制|上限|规定|要求|是多少|多少|限制是多少)?|(?:用电)?(?:最大|最多)?(?:能用|允许)?多少瓦)$/u.test(text)) {
    return reply('limits',['apartment','common'],intro+apt+'\n'+common+'\n'+caution+
      '手册还禁止电暖器、电热毯、电热垫、空调、冰箱及明火或电热丝设备等。');
  }
  if (/^(?:(?:禁用|禁止使用|禁止|不能使用|不能用|不能带|不让用|不允许使用|不可以用)(?:的|哪些|什么)?(?:大功率)?电器|(?:哪些|什么)(?:大功率)?电器(?:是禁用的|禁用|不能用|不能带|不允许使用|不能使用)|禁用电器有哪些|电器禁用清单|禁用品类|禁用设备|违禁电器|电器黑名单)$/u.test(text)) {
    const refs=['apartment','lighting','strips','hallway'];
    const lines=[intro+categories, outlet];
    if (!scoped) {
      refs.unshift(...local);
      lines.unshift('**E118 岗位要求**',...local.map(p=>p.text));
    }
    return reply('types',refs,lines.join('\n'));
  }
  if (/^(?:插线板|插排|排插|拖线板)(?:可以|能|能不能)?(?:串联|串接|接插线板|接排插)(?:吗)?$/u.test(text))
    return reply('strips',['strips'],intro+'**禁止插线板串联**。');
  if (/^(?:楼层)?走廊(?:的)?插座(?:可以|能|能不能)?(?:接电器|用|使用)(?:吗)?$/u.test(text))
    return reply('hallway',['hallway'],intro+'禁止把电器接在楼层走廊的插座上。');

  const zone = /^(公共区域|公共空间|公共区|公区|套间内?|整套|套房|整个套间)(?:的)?/u.exec(text);
  const area = !zone ? '' : zone[1].startsWith('公') ? 'common' : 'apartment';
  const rest = text.slice(zone?.[0].length || 0);
  const isTotal = /总(?:功率|共)|合计|加起来|一共/u.test(rest);
  if (area === 'common' && isTotal) return need('公共空间条款针对单台电器，未给出公共空间的合计限值。');
  if (area==='common' && /^(?:电器|设备)?(?:功率)?(?:超过|大于)(?:800|八百)(?:w|瓦)(?:允许|可以|能用|允许使用|可以用|可以使用|行)(?:吗|么)?$/u.test(rest)
      && !/[.。+<>-]/u.test(raw.normalize('NFKC').replace(/[。]$/u,''))) {
    return reply('common',['common'],intro+common);
  }
  const unit = /(\d+)(?:w|瓦)/u;
  const numbers = [...raw.normalize('NFKC').toLowerCase().replace(/(\d),(?=\d{3}(?!\d))/gu,'$1')
    .matchAll(/(\d+(?:\.\d+)?)\s*(?:w|瓦)/gu)];
  let device = rest;
  let watts;
  if (unit.test(rest)) {
    // Numeric comparisons must use the original decimal and sign, never normalized punctuation.
    if (numbers.length !== 1 || /[-+<>≤≥≈负零至到约~～]/u.test(raw.normalize('NFKC')) ||
        numbers[0][1].replace('.','') !== unit.exec(rest)[1] ||
        !/^\d{1,5}(?:\.\d{1,3})?$/u.test(numbers[0][1])) return need('请给出一个明确的功率数值和使用位置。');
    watts = Number(numbers[0][1]);
    device = rest.replace(/(?:正好|刚好|恰好|正好是|恰好是|刚好是)(?=[0-9])/u,'').replace(unit,'').replace(/的(?=电器|设备|电饭|吹风)/u,'');
  }
  const product = QA_FIRE_PRODUCT.exec(device)?.[1];
  if (product && !['电器','设备'].includes(product)) {
    const type = QA_FIRE_PRODUCTS.find(([,names])=>names.split('|').includes(product))[0];
    if (type === 'local') {
      if (scoped) return need('手册没有单凭总功率批准该设备。请另查 E118 宿舍禁用电器规定。');
      return reply('device',[local[0],'apartment'],'按 **E118 宿舍禁令**，'+product+'属于禁用电器。手册的套间总功率条款不代表单项许可。');
    }
    if(type !== 'check') return reply('device',[type],intro+'宿舍**禁止使用'+product+'**。');
    if (area!=='common') return {
      ...need('请核对设备类别、使用位置及宿舍现行通知。套间合计限值不能单独证明该设备获准。'),
      refs:[QA_FIRE_REF+'apartment',QA_FIRE_REF+'common']
    };
  }
  if (area==='common' && watts===undefined && product)
    return reply('common',['common'],intro+common+'请核对该设备额定功率。'+caution);
  if (area && watts !== undefined && (product || /^(?:电器|用电)?(?:总功率|合计|一共|加起来|总共)?(?:是|为|用|能用|可以用|使用|达到)?(?:可以|能用|可以用|行|合规|超标|符合规定)?(?:吗|么)?$/u.test(device))) {
    if (area==='apartment') {
      if (!isTotal) return need('请确认这是套间所有房间的电器合计功率，还是单台设备功率。');
      return reply('total',['apartment'],intro+apt+'\n'+watts+' W '+(watts<2000 ? '低于合计限值。'+caution : '**不符合**合计要求。'));
    }
    return reply('rating',['common'],intro+common+'\n'+watts+' W '+(watts>800?'**超过限值，禁止使用**。':'未超过这一限值。'+caution));
  }
  if (area && /^(?:电器|用电|设备)?(?:的)?(?:总)?(?:功率|瓦数|用电)(?:限制|上限|规定|要求|是多少|多少|限制是多少|怎么算|是多少瓦)?$|^(?:电器|设备)?(?:最多|最大)?(?:能用|允许|可以用|可以|能)?多少瓦$/u.test(rest)) {
    return reply(area,[area],intro+(area==='common'?common:apt)+caution);
  }
  return need('请说明使用地点、具体电器及功率。现有规定无法确认附加条件或例外。');
}

// Compose a scoped summary only from rules with verified references. Keep explicit
// requests for original text, and keep the handbook separate from unscoped SOPs.
const QA_HANDBOOK_TOPICS = new Map([
    ['寝室访客','宿舍访客'],['宿舍来访','宿舍访客'],['校园卡挂失','校园卡挂失与申请'],
    ['忘带校园卡','未出示校园卡'],['吸烟规定','禁烟'],['校园无人机','无人机'],
    ['限制区域','受限区域与露台'],['寝室噪音','宿舍噪音'],['体育馆访客','体育场馆访客'],
    ['快递领取','外卖包裹'],['电动车电池','车辆与便携电池'],['国际生事务','国际学生事务'],
    ['学生纪律程序','学生行为程序'],['保密支持与报告','支持与报告渠道']
  ]);
function qaHandbookTopic(plain, scoped) {
  const key = qaTopicWords(plain);
  const topic = QA_HANDBOOK_TOPICS.get(key) || key;
  // Preserve front-desk answers and specific procedures on the unqualified route.
  if (!scoped && (topic==='宿舍访客' || topic==='宿舍噪音' ||
      ['校园卡挂失','忘带校园卡','校园无人机','快递领取'].includes(key))) return null;
  const entry = QA_HANDBOOK.entries.find(e=>e.topicKey === topic);
  if (!entry) return null;
  const rules = QA_HANDBOOK.rules.filter(r=>r.entry===entry.id && r.id!=='support.confidential-only');
  if (!rules.length) return null;
  const seen = new Map();
  if(entry.id==='HB-FAQ-007') seen.set('report','HB-FAQ-007/ev.card.report');
  for(const r of rules) for(const ref of r.refs) seen.set(typeof ref==='string'?ref:ref.ref,ref);
  return {entry:entry.id,refs:[...seen.values()],
    answer:(entry.id==='HB-FAQ-007'?'校园卡丢失或被盗，须**立即向公共安全部挂失**。\n':'') +
      rules.map(r=>r.answer).join('\n')};
}
