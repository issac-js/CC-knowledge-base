# 2.0.0-rc.1 本地交付验收

交付状态：本地候选构建与测试完成，提供WorkBuddy导入包、源码包和增量SQL；尚未写入WorkBuddy平台草稿或发布，未执行生产SQL。当前会话只提供本地执行和环境配置工具，没有WorkBuddy项目编辑/部署接口。

## 通过

- `python tools/check.py`：Python/JS语法、完整拼接脚本语法、固定依赖SHA-256、两份HTML一致性；18项核心回归全部通过。
- `tests/browser.cjs`：18项HTTP Chromium流程全部通过，包含首次答案不可变、重复提交幂等、改判、订正去重、FSRS明确评级、辅助作答、刷新持久化、回忆自评、延迟复测、情境草稿刷新恢复、分卡、导入XSS阻断、完整备份、历史回看、390px无横向溢出和进度不变量；无未捕获页面异常。测试拦截所有非本机请求，不访问生产服务。
- `tests/sync-sql.cjs`：在独立PGlite 0.3.14实例执行实际增量SQL，验证初始插入、精确时间戳更新、重复/过期写入拒绝、按用户RLS隔离和匿名拒绝。
- 浏览器：预装Playwright 1.62.1 + `/usr/bin/chromium`；CI定义另用固定Playwright 1.58.2，该CI尚未在GitHub执行，不声称已通过远端CI。
- 原始相反语义示例仍可有高文字覆盖，但标记待复核，自动成绩不记正确、FSRS保守Again；不宣称规则已理解所有语义。首页不再把累计词面分直接作为掌握证据。
- SDK和FSRS来自官方npm tarball，下载时验证SHA-512 integrity，构建时验证文件SHA-256；离线构建不再依赖浮动@dev标签。

## 未验证与发布前提

- `file://` 被云浏览器管理员策略拒绝，不计通过。结构仍为内联单文件，发布前须在允许本地文件的浏览器复核。
- 未验证真实WorkBuddy账号、Origin、生产RPC返回契约、跨设备登录同步或真实iOS Safari；本次未调用模型。
- 线上必须先安装 `release/sync-v2.sql` 并在隔离账号验收。旧客户端仍可能使用旧RPC；切换时需关闭旧标签并备份。未执行生产停用/迁移。
- 新记录是个人自评与规则参考，未取得真实学习效果或岗位能力验证。完整内部题库不在交付包，样例库8条保持不变。

## 复现

```bash
python tools/check.py
PLAYWRIGHT_MODULE=/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright CHROMIUM_PATH=/usr/bin/chromium node tests/browser.cjs
PGLITE_MODULE=/tmp/cc-sql-check/node_modules/@electric-sql/pglite node tests/sync-sql.cjs
python tools/package_release.py
```

环境专用依赖路径仅用于复现本次结果；CI在runner临时目录安装独立测试工具。应用运行本身不依赖这些路径。
