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
  if (!passage) return null;
  const entry = qaHandbookEntry(passage.entry);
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
  const key = searchPhraseKey(raw);
  const plain = key.replace(QA_HANDBOOK_PREFIX, '');
  const scoped = plain !== key;
  const rule = qaHandbookRule(plain);
  if (rule && (!rule.handbookOnly || scoped)) return rule;

  const guard = QA_HANDBOOK_GUARDS.find(candidate => (!candidate.handbookOnly || scoped) && candidate.re.test(plain));
  if (guard) return guard;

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
  return { ...qaExcerpt(evidence, answer), handbook: true };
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
