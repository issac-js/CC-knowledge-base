"""Language/shape gate for explicitly reviewed business questions.
It rejects known bad templates; it does not certify meaning or correctness.
"""
import re

BAD_PROMPT = re.compile(r'逐字一致|原文片段|空缺处|空缺部分|第\s*[0-9一二三四五六七八九十]+\s*条|这一部分原文|____|原文核对|下面的片段|对照[「“]')
BAD_TEACHING = re.compile(r'逐字|把选项放回|原文写法|本处空缺|原文应为|本条指定部分未列出|这是本条指定部分|被替换了|只判断原文')
BAD_OPTION = re.compile(r'原文此处为空|原文没有此项|此处未列出|本题无需对照|本段原文没有')


def language_issues(q):
    errors=[]
    question=q.get('question','');focus=q.get('focus','');context=q.get('context','')
    if not isinstance(question,str) or not question.strip() or len(question)>90:errors.append('题干需为1–90字的独立问题')
    elif BAD_PROMPT.search(question):errors.append('题干仍在问原文位置/挖空/逐字比对')
    if not isinstance(focus,str) or not 2<=len(focus.strip())<=24:errors.append('缺少2–24字的单一重点')
    if not isinstance(context,str) or len(context)>200:errors.append('情境需不超过200字')
    teaching=[q.get('plain',''),q.get('memory',''),*q.get('steps',[]),*[o.get('reason','') for o in q.get('options',[])]]
    if any(BAD_TEACHING.search(str(t)) for t in teaching):errors.append('解析仍在比对字面，没有解释业务判断')
    if isinstance(context,str) and BAD_PROMPT.search(context):errors.append('情境仍依赖原文位置')
    for o in q.get('options',[]):
        if len(o.get('text',''))>160 or BAD_OPTION.search(o.get('text','')):errors.append('选项需简短且有实际含义')
    if q.get('kind')=='single':
        for o in q.get('options',[]):
            if o.get('id') in q.get('correct',[]) and len(o.get('text',''))>=2 and o['text'] in str(focus)+str(context):errors.append('重点标签或情境直接泄露答案')
    return list(dict.fromkeys(errors))


def practice_ready(q):
    return q.get('mode')=='practical' and q.get('reviewed') is True and not language_issues(q)


def recall_ready(q):
    return practice_ready(q) and q.get('kind')!='judge' and not re.search(r'以下|下列|哪个选项|哪一项|选出|选项|下面|上面',q.get('question',''))
