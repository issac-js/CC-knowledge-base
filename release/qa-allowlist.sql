-- E118 知识库 · AI 问答授权名单
-- 用途：控制谁能使用「AI 问答」。仅存 UUID 与备注，不含姓名、电话、题文。
-- 执行前提：平台已开放「函数」或服务端 RLS 策略写入能力；当前控制台只读（见 docs/KNOWLEDGE_QA.md）。
-- 执行顺序：建表 → 开 RLS → 建策略 → 插名单。

-- 1) 表
create table if not exists public.e118_qa_allowlist (
  user_id    uuid primary key,
  enabled    boolean not null default true,
  note       text,
  created_at timestamptz not null default now()
);

comment on table public.e118_qa_allowlist is 'E118 知识库 AI 问答授权名单；一行一个用户，不含个人身份信息';
comment on column public.e118_qa_allowlist.note is '内部备注，例如「指挥中心夜班」「EHS 对接」；不要写姓名与电话';

-- 2) RLS
alter table public.e118_qa_allowlist enable row level security;

-- 3) 策略：本人只能读自己那一行；没有任何客户端写入权限
drop policy if exists e118_qa_allow_read_own on public.e118_qa_allowlist;
create policy e118_qa_allow_read_own
  on public.e118_qa_allowlist
  for select
  to authenticated
  using (user_id = auth.uid());

-- 不建 insert/update/delete 策略：名单只能由服务端或管理员在控制台维护。

-- 4) 授权（示例，执行前替换为真实 user_id；从 auth.users 里取）
-- insert into public.e118_qa_allowlist (user_id, note) values
--   ('00000000-0000-0000-0000-000000000000', '指挥中心-值班');
-- on conflict (user_id) do update set enabled = true, note = excluded.note;

-- 5) 撤销授权
-- update public.e118_qa_allowlist set enabled = false where user_id = '...';

-- 6) 自检（以某个用户身份执行时应只返回自己）
-- select user_id, enabled from public.e118_qa_allowlist;
