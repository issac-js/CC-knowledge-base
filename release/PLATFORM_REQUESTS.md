# 应用「E118业务知识库」需要平台开通的三项能力

应用 ID：`wbapp_c671AdRa9izmrmbo7R72eu`
域名：`https://wbapp-c671adra9izmrmbo7R72eu.app.workbuddy.host`
申请目的：在现有静态知识库上，向指定内部人员提供「AI 问答」。原应用、域名、账号、数据库均保持不变。

当前状态（2026-11-20 实测）：

| 检查 | 结果 |
|---|---|
| `GET /.cloud/llm/models` | `403 {"message":"该应用未开通 AI 能力，请先在设置里开启。"}` |
| `POST /.cloud/llm/chat/completions` | 同上 403 |
| 云服务控制台 → 函数页 | 「本期不提供执行或编辑入口」，仅列出数据库函数 `e118_save_progress`、`e118_save_progress_v2` |
| 云服务控制台 → 权限页 | 「新增、编辑与删除能力暂未开放」 |
| 应用列表右键菜单 | 仅「复制发布链接 / 下线应用 / 删除应用」，无 AI 能力开关 |

## 需求 1：为该应用开通 AI 能力（必须）

- 期望：`cloud.llm.models.list()` 返回 200；`cloud.llm.chat.completions.create()` 可正常流式返回。
- 建议模型：`hy4flash-free`（免费档，日常问答足够）；更高精度可切 `glm-5.3` 或 `deepseek-v4.1-flash`。
- 需要告知：可用额度、是否按 token 计费、是否有并发限制。
- 验收：用合成问题（不含内部资料）调用成功即可。

## 需求 2：提供可按账号校验的服务端入口（必须）

目的：让「非授权账号」在服务端被拒绝，而不是只靠前端隐藏。

任选其一即可：

**方案 2a · 云函数**
- 能创建并部署一个 HTTP 函数，例如 `POST /functions/v1/qa-proxy`
- 函数内：校验调用方 token → 查名单表 → 转发到模型 → 流式返回
- 运行时需能访问模型网关与数据库

**方案 2b · 模型网关前置校验**
- 在 `/llm/*` 之前增加一层按应用自定义的白名单判断（例如读取表 `e118_qa_allowlist`）
- 命中名单放行，否则 403

**方案 2c · 允许自行部署服务端**
- 提供可挂载的运行时或代理入口，由我方部署校验逻辑

验收标准：用未授权账号的 token 直接请求模型接口，返回 403；授权账号返回 200。

## 需求 3：允许执行一次建表 SQL（必须）

云服务控制台权限页当前只读。需要平台代为执行 `release/qa-allowlist.sql`，内容：

```sql
create table if not exists public.e118_qa_allowlist (
  user_id    uuid primary key,
  enabled    boolean not null default true,
  note       text,
  created_at timestamptz not null default now()
);
alter table public.e118_qa_allowlist enable row level security;
create policy e118_qa_allow_read_own on public.e118_qa_allowlist
  for select to authenticated using (user_id = auth.uid());
```

- 表内只存用户 UUID 与内部备注，不含姓名、电话、题文。
- 只建 SELECT 策略，不建任何客户端写策略；名单由管理员维护。
- 验收：授权用户能查到自己的行；未授权用户查不到任何行。

## 影响说明

- 三项全部到位前，AI 问答入口在应用内保持关闭（`qaEnabled()` 返回 false），线上功能与现在完全一致。
- 已准备好：前端问答界面、证据检索、引用校验与段落定位、未授权拒绝、名单表 DDL、12 项合成测试。
- 只缺上述平台能力，接通后即可用现有 133 条完整库构建并发布。
