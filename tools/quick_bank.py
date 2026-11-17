"""Local source-memory compiler. Never calls a model, changes input, or publishes data.

The overlay/report can contain private source material: keep them on the authorized
machine. Coverage means source-paragraph mapping, not expert semantic approval.
"""
import argparse
from collections import defaultdict
from copy import deepcopy
from decimal import Decimal
import hashlib
import json
from pathlib import Path
import random
import re
import tempfile

try:
    from .plain_quiz import practice_ready,language_issues,recall_ready
except ImportError:
    from plain_quiz import practice_ready,language_issues,recall_ready

SECTIONS = {'answer':'答案要点', 'steps':'操作步骤', 'special':'例外与注意'}
NUM = re.compile(r'\d{1,2}:\d{2}|\d+(?:\.\d+)?\s*(?:(?:个)?(?:分钟|小时|公里|平方米|毫升|厘米|秒|天|日|周|月|年|人|名|次|米|层|处|台|元|%|单|号|楼|岁|倍|码)|个)')
CONSTRAINT = re.compile(r'必须|不得|禁止|仅限|只能|需|应当|不得|不可|须|一律')
LIMIT = 512


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))


def text(value, limit=4000):
    if not isinstance(value, str):
        return ''
    # Match the browser's UTF-16 slice and trim. Unpaired surrogates are rejected
    # when writing, rather than silently changing source content.
    return value.encode('utf-16-le', errors='surrogatepass')[:limit*2].decode('utf-16-le', errors='surrogatepass').strip().strip('\ufeff').strip()


def normalize_item(raw):
    if not isinstance(raw, dict) or not re.fullmatch(r'[A-Za-z0-9_-]{1,32}', str(raw.get('id',''))) or raw['id'] in ('__proto__','constructor','prototype'):
        raise ValueError('Invalid source item ID')
    out={'id':raw['id'],'title':text(raw.get('title','未命名'),60),'question':text(raw.get('question','')),'topic':str(raw.get('topic',''))}
    for section in SECTIONS:
        out[section]=[]
        for b in raw.get(section,[]) or []:
            s=text(b if isinstance(b,str) else (b.get('text') or b.get('body') or '') if isinstance(b,dict) else '')
            if s:out[section].append({'text':s})
    return out


def source_text(item):
    return compact({'question':item['question'],**{k:[b['text'] for b in item[k]] for k in SECTIONS}})


def points(item):
    return [{'id':f'{section}:{i}','section':section,'index':i,'text':b['text']} for section in SECTIONS for i,b in enumerate(item[section])]


def token(s):
    return hashlib.sha256(s.encode('utf-8')).hexdigest()[:12]


def ordered_options(correct, wrong, seed):
    values=[]
    for v in [*correct,*wrong]:
        if v and v not in values:values.append(v)
    random.Random(seed).shuffle(values)
    return ([{'id':chr(65+i),'text':v,'reason':''} for i,v in enumerate(values)], [chr(65+i) for i,v in enumerate(values) if v in correct])


def fragment(s):
    match=NUM.search(s)
    if match:return match.start(),match.end()
    # 取最后一个 6–20 字的完整子句作为挖空，避免整句变空或从标点开头
    parts=[p for p in re.split(r'[，,。；;：:]', s) if p.strip()]
    for p in reversed(parts):
        c=norm_opt(p)
        if 6<=len(c)<=20:
            i=s.rfind(c)
            if i>=0:return i,i+len(c)
    end=len(s.rstrip('。；;.!！?？'))
    start=max(0,end-14)
    cut=max(s.rfind(ch,0,start) for ch in '，。；、：:')
    if cut>=0 and cut+1<end:start=cut+1
    while start<end and s[start] in ' 　，。；、：:':start+=1
    while 0<start<end and s[start-1].isdigit() and s[start].isdigit():start-=1
    while start<end<len(s) and s[end-1].isdigit() and s[end].isdigit():end+=1
    if end-start<4:start=max(0,end-4)
    return start,end

def norm_opt(s):
    return (s or '').strip(' 　，。；、：:.,;!?！？')

def usable_fragment(s, target):
    s=norm_opt(s)
    if not s or s==target or len(s)<4 or len(s)>60:return False
    if target in s or s in target:return False
    return not re.match(r'^[）)】\]」』”"\'，。；]', s)

def choices_for(target, pool, seed, local=()):
    clock=re.fullmatch(r'(\d{1,2}):(\d{2})',target)
    if clock:
        h,mi=int(clock[1]),int(clock[2])
        cands=[]
        for dh,dm in [(1,0),(-1,0),(0,30),(2,0)]:
            t=(h*60+mi+dh*60+dm)%(24*60)
            v=f'{t//60:02d}:{t%60:02d}'
            if v!=target:cands.append(v)
        return list(dict.fromkeys(cands))[:3]
    match=re.fullmatch(r'(\d+(?:\.\d+)?)(.*)',target)
    wrong=[]
    if match:
        n=Decimal(match[1]);unit=match[2]
        wrong=[f'{n+offset:g}{unit}' for offset in (1,2,5)]
        # 同单位、同量纲的真实数字优先，比机械加减更像真实干扰项
        same=[s for s in local if NUM.fullmatch(s or '') and s!=target]
        random.Random(seed).shuffle(same)
        wrong=[*same[:1],*wrong]
    else:
        want_constraint=bool(CONSTRAINT.search(target))
        local_same=[norm_opt(s) for s in local if usable_fragment(s,target) and bool(CONSTRAINT.search(s))==want_constraint]
        global_same=[norm_opt(s) for s in pool if usable_fragment(s,target) and bool(CONSTRAINT.search(s))==want_constraint]
        random.Random(seed+'|local').shuffle(local_same)
        random.Random(seed+'|global').shuffle(global_same)
        wrong=[*local_same,*global_same]
    for fallback in ['（原文此处为空）','（原文没有此项内容）','（此处未列出任何要求）']:
        if fallback not in wrong and fallback!=target:wrong.append(fallback)
    return list(dict.fromkeys(wrong))[:3]



def spans_for(s, cap=3):
    spans=[(m.start(),m.end()) for m in NUM.finditer(s)]
    if not spans:
        a,b=fragment(s)
        if b<=a:return []
        spans=[(a,b)]
    out=[]
    for a,b in spans:
        if any(not (b<=x or a>=y) for x,y in out):continue
        out.append((a,b))
        if len(out)>=cap:break
    return out

def make_question(qid,kind,prompt,options,correct,point_ids,plain,steps,change,memory):
    return dict(id=qid,kind=kind,question=prompt,options=options,correct=correct,pointIds=point_ids,mode='source_memory',plain=plain,steps=steps,change=change,memory=memory)


def generate_item(item, distractor_fragments):
    ps=points(item)
    if not ps:raise ValueError('Source item has no answer/step/exception paragraphs: '+item['id'])
    groups={}
    for p in ps:groups.setdefault(p['text'],[]).append(p)
    qs=[]
    local_pool=[]
    for alias in ps:
        for clause in re.split(r'[。；\n]', alias['text']):
            c=norm_opt(clause)
            if 6<=len(c)<=60 and c not in local_pool:local_pool.append(c)
    local_pool=local_pool[:80]
    for aliases in groups.values():
        p=aliases[0];s=p['text']
        name=f'{SECTIONS[p["section"]]}第{p["index"]+1}条'
        ids=[a['id'] for a in aliases]
        spans=spans_for(s)
        if not spans:continue
        for si,(start,end) in enumerate(spans):
            if end-start>=max(4,len(s)-3) and len(s)>8:
                end=len(s.rstrip('。；;.!！?？'))
                start=max(0,end-6)
                while start<end and s[start] in ' 　，。；、：:':start+=1
            target=s[start:end]
            left=s[max(0,start-70):start];right=s[end:min(len(s),end+70)]
            snippet=left+target+right
            full=len((left+right).strip(' 　，。；;.!！?？:：'))<4
            blank=left+'____'+right
            seed=item['id']+'|'+p['id']+'|'+str(start)+'|'+s
            opts,correct=ordered_options([target],choices_for(target,distractor_fragments,seed,local_pool),seed)
            for o in opts:
                o['reason']=f'应选：这处原文写的是「{target}」。' if o['id'] in correct else f'不选：它不是这处空缺的原文；应填「{target}」。其他场合是否适用需要另核对。'
            if not full:
                qs.append(make_question('G-S-'+token(seed),'single',f'「{item["title"]}」{name}，空缺处原文是什么？\n原文片段：“{blank}”',opts,correct,ids,
              f'这题记住原文中的「{target}」，连同前后条件一起看。',
              ['先看本题来自哪一条原文。',f'把选项放回空缺，原文应为「{snippet}」。','核对数字、否定与条件；本题只判断原文写法，不用别条规则代替。'],
              '原文、适用条件或版本有变化时，要重新核对。本题不能证明会处理所有情境。',f'记住「{target}」，也记住它的适用条件。'))
            if si:continue  # 一段只保留一道逐字判断题，其余段落要点用填空覆盖
            same=int(token(seed)[-1],16)%2==0
            other=next(o['text'] for o in opts if o['id'] not in correct)
            shown=snippet if same else left+other+right
            answer=['A'] if same else ['B']
            jsopts=[{'id':'A','text':'正确','reason':('应选：与本题给出的原文片段相同。' if same else f'不选：该处原文是「{target}」，这里被替换了。')},
                    {'id':'B','text':'错误','reason':(f'应选：该处原文是「{target}」，所示句子与原文不一致。' if not same else '不选：这次所示片段与原文相同。')}]
            qs.append(make_question('G-J-'+token(seed),'judge',f'原文核对：「{item["title"]}」{name}中，下面的片段是否与原句逐字一致？\n“{shown}”',jsopts,answer,ids,
              '这题核对原句有没有被换词或改数字，不是在推断实际处置是否可行。',
              [f'对照本题原文片段：「{snippet}」。',f'重点核对「{target}」及前后条件。','逐字相同选正确；被替换选错误。合理的其他表述仍需另行复核。'],
              '换成判断实际行动是否合理的题目时，需要结合事实、权限和有效规则，不能只比文字。',f'先找原文，再核对「{target}」。'))
    # Two original paragraphs per multi-choice, plus distractors explicitly absent
    # from this cited section. Single-paragraph items legitimately have no multi.
    for section in SECTIONS:
        unique=list(dict.fromkeys(b['text'] for b in item[section]))
        for offset in range(0,len(unique),2):
            group=unique[offset:offset+2]
            if len(group)<2:continue
            candidates=[s for s in distractor_fragments if s not in unique and all(s not in u and u not in s for u in unique)]
            candidates=list(dict.fromkeys(candidates))[:2]
            for fallback in ['本段原文没有列出任何内容。','本题无需对照指定原文。']:
                if len(candidates)<2 and fallback not in unique:candidates.append(fallback)
            seed=item['id']+'|'+section+'|'+str(offset)
            # Clip only by excluding unsuitable long paragraphs, never truncate a rule.
            if any(len(s)>1000 for s in group):continue
            opts,correct=ordered_options(group,candidates,seed)
            for o in opts:o['reason']='应选：这是本条指定部分原文列出的内容。' if o['id'] in correct else '不选：本条指定部分未列出这句话；不表示它在任何其他场合都错误。'
            ids=[p['id'] for p in ps if p['section']==section and p['text'] in group]
            qs.append(make_question('G-M-'+token(seed),'multi',f'对照「{item["title"]}」的「{SECTIONS[section]}」，下面哪些内容在这一部分原文中列出？（多选）',opts,correct,ids,
              '只勾选指定部分明确列出的内容；不能把别的条目当作本段原文。',
              ['先确认本题指定的是答案、步骤还是例外。','逐项回看原文，勾选本段明确列出的句子。','选全且不多选。其他来源的内容不自动适用于这里。'],
              '如果换了条目或指定部分，应重新核对；本题不判断所有合理替代方案。','先找对原文部分，再逐项核对。'))
    if len(qs)>LIMIT:raise ValueError('Item requires more than 512 questions; split source item first: '+item['id'])
    return {'sourceText':source_text(item),'questions':qs}


def normalized_bank(bank):
    if not isinstance(bank,dict) or not isinstance(bank.get('items'),list) or not bank['items']:
        raise ValueError('Source bank is empty or invalid')
    items=[normalize_item(raw) for raw in bank['items']]
    if len({i['id'] for i in items})!=len(items):raise ValueError('Source IDs must be unique')
    return items


def generate(bank):
    items=normalized_bank(bank)
    fragments=list(dict.fromkeys(p['text'][slice(*fragment(p['text']))] for item in items for p in points(item)))
    return {'v':1,'generator':'literal-source-memory-v1','items':{i['id']:generate_item(i,fragments) for i in items}}


def question_valid(q, valid_points):
    if not isinstance(q,dict) or not re.fullmatch(r'[A-Za-z0-9_-]{1,32}',str(q.get('id',''))):raise ValueError('Invalid question ID')
    kind=q.get('kind');opts=q.get('options',[]);correct=q.get('correct',[])
    if kind not in ('single','multi','judge') or not 2<=len(opts)<=6:raise ValueError('Invalid question kind/options')
    ids=[o.get('id') for o in opts]
    if len(set(ids))!=len(ids) or any(not re.fullmatch('[A-F]',str(i)) for i in ids):raise ValueError('Invalid option IDs')
    for o in opts:
        for field,limit in [('text',1000),('reason',1200)]:
            if not isinstance(o.get(field),str) or not o[field].strip() or len(o[field])>limit:raise ValueError('Invalid option teaching')
    if len({o['text'] for o in opts})!=len(opts) or not correct or len(set(correct))!=len(correct) or any(i not in ids for i in correct):raise ValueError('Invalid correct answers')
    if kind=='multi' and not 2<=len(correct)<len(opts) or kind!='multi' and len(correct)!=1:raise ValueError('Answer count does not match kind')
    if kind=='judge' and [o['text'] for o in opts]!=['正确','错误']:raise ValueError('Invalid true/false options')
    for field,limit in [('question',1200),('plain',1200),('change',1200),('memory',400)]:
        if not isinstance(q.get(field),str) or not q[field].strip() or len(q[field])>limit:raise ValueError('Question teaching missing or too long')
    if not isinstance(q.get('steps'),list) or not 2<=len(q['steps'])<=6 or any(not isinstance(s,str) or not s.strip() or len(s)>1000 for s in q['steps']):raise ValueError('Invalid reasoning steps')
    if q.get('mode')=='practical':
        if not isinstance(q.get('reviewed',False),bool):raise ValueError('reviewed must be a boolean')
        if q.get('reviewed') and language_issues(q):raise ValueError('Practical question needs rewriting: '+','.join(language_issues(q)))
    mapped=q.get('pointIds',[])
    if not isinstance(mapped,list) or any(i not in valid_points for i in mapped):raise ValueError('Question maps nonexistent source paragraph')


def apply_overlay(bank,overlay=None, require_coverage=False, require_practical=False, editorial=False):
    items=normalized_bank(bank);out=deepcopy(bank)
    if overlay is not None and (not isinstance(overlay,dict) or overlay.get('v')!=1 or set(overlay.get('items',{}))!={i['id'] for i in items}):raise ValueError('Quick overlay membership differs from source bank')
    rows=[]
    for raw,item in zip(out['items'],items):
        packs=[p for p in [raw.get('quickQuiz'),(overlay or {}).get('items',{}).get(item['id'])] if p]
        by_id={}
        for pack in packs:
            if pack.get('sourceText')!=source_text(item):raise ValueError('Quick overlay source changed; review required: '+item['id'])
            for q in pack.get('questions',[]):
                old=by_id.get(q.get('id'))
                if old and not ((old.get('mode')==q.get('mode')=='source_memory' and str(q.get('id','')).startswith('G-')) or (editorial and q.get('mode')=='practical')):raise ValueError('Duplicate authored question ID: '+item['id'])
                by_id[q.get('id')]=q
        qs=list(by_id.values())
        if len(qs)>LIMIT or len({q.get('id') for q in qs})!=len(qs):raise ValueError('Too many or duplicate question IDs: '+item['id'])
        ps=points(item);valid_points={p['id'] for p in ps}
        for q in qs:question_valid(q,valid_points)
        mapped={pid for q in qs for pid in q.get('pointIds',[])}
        missing=sorted(valid_points-mapped)
        practical=[q for q in qs if practice_ready(q)]
        practical_mapped={pid for q in practical for pid in q.get('pointIds',[])}
        practical_missing=sorted(valid_points-practical_mapped)
        if require_practical and (not ps or not practical or practical_missing):raise ValueError('Reviewed practical coverage incomplete: '+item['id'])
        if require_coverage and (not ps or not qs or missing):raise ValueError('Source paragraph coverage incomplete: '+item['id'])
        if qs:raw['quickQuiz']={'sourceText':source_text(item),'questions':qs}
        rows.append({'recallQuestions':sum(recall_ready(q) for q in qs),'practicalQuestions':len(practical),'practicalMappedPoints':len(practical_mapped),'pendingPracticalPointIds':practical_missing,'id':item['id'],'topic':item['topic'],'sourcePoints':len(ps),'mappedPoints':len(mapped),'unmappedPointIds':missing,'questions':len(qs),'kinds':{k:sum(q['kind']==k for q in qs) for k in ('single','multi','judge')}})
    report={'recallItems':sum(r['recallQuestions']>0 for r in rows),'recallQuestions':sum(r['recallQuestions'] for r in rows),'practicalQuestions':sum(r['practicalQuestions'] for r in rows),'practicalItems':sum(r['practicalQuestions']>0 for r in rows),'practicalMappedPoints':sum(r['practicalMappedPoints'] for r in rows),'items':len(items),'itemsWithQuestions':sum(r['questions']>0 for r in rows),'sourcePoints':sum(r['sourcePoints'] for r in rows),'mappedPoints':sum(r['mappedPoints'] for r in rows),'questions':sum(r['questions'] for r in rows),'meaning':'Literal source-paragraph mapping, not expert semantic approval or competence','rows':rows}
    return out,report


def write_json(path,value):
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    name=None
    try:
        with tempfile.NamedTemporaryFile('w',encoding='utf-8',prefix='quick.',dir=path.parent,delete=False) as tmp:
            name=tmp.name;tmp.write(compact(value)+'\n')
        Path(name).replace(path)
    finally:
        if name and Path(name).exists():Path(name).unlink()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input',required=True);parser.add_argument('--output',required=True);parser.add_argument('--report',required=True);parser.add_argument('--expected-count',type=int)
    args=parser.parse_args();paths=[Path(p).resolve() for p in [args.input,args.output,args.report]]
    if len(set(paths))!=3:raise SystemExit('Input, overlay and report must use different paths')
    try:
        bank=json.loads(paths[0].read_text(encoding='utf-8'))
        if args.expected_count is not None and len(bank.get('items',[]))!=args.expected_count:raise ValueError('Source item count differs from expected count')
        overlay=generate(bank);_,report=apply_overlay(bank,overlay,True)
        write_json(paths[1],overlay);write_json(paths[2],report)
        print('PASS local source-memory compilation: %d items, %d questions, %d/%d source paragraphs mapped; private input unchanged'%(report['items'],report['questions'],report['mappedPoints'],report['sourcePoints']))
    except (ValueError,KeyError,TypeError,UnicodeError) as e:raise SystemExit(str(e))

if __name__=='__main__':main()
