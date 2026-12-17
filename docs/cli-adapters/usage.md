# 用量统计与订阅额度

macOS 菜单栏仅显示 SoloLab 图标。点击后可查看 Codex、Antigravity 和 Grok 的订阅额度，齿轮打开主窗口的「设置 → 用量统计」。设置还包含 Pi，支持先选 CLI 再选近 30 天内实际使用过的模型。

启动时后台并行读取三种菜单栏 CLI 的用量，菜单和设置共用缓存。展开时保留已有数据，按需刷新。面板在当前空间打开，支持其他应用的全屏空间。按 Escape 或点击外部收起，点击齿轮才会激活主窗口。

## 数据来源

| CLI | 账户信息 | 本机用量 |
| --- | --- | --- |
| Codex | 本地 `codex app-server` 的 `account/rateLimits/read` 和 `account/usage/read` | `$CODEX_HOME/{sessions,archived_sessions}` 中的 JSONL，默认根目录为 `~/.codex`。从 `turn_context` 取模型，按累计值变化去除重复的 `token_count`，合计单次用量。 |
| Antigravity | `agy usage --json` 的模型组与额度窗口 | `~/.gemini/antigravity-cli/brain/*/.system_generated/logs/transcript.jsonl` 的 `PLANNER_RESPONSE`。不同时扫描分块和全文副本。 |
| Grok | `grok usage --json` | `grok sessions list --all --limit 1000` 返回的会话 ID，再用 `grok usage <id>` 读取逐轮 `modelUsage`。每轮归入主模型，模型调用数单独统计。并发上限 4，逐会话查询总计最多 14 秒，截断时提示。 |
| Pi | 无统一的订阅额度接口 | 从 `PI_CODING_AGENT_SESSION_DIR` 或 `$PI_CODING_AGENT_DIR/sessions`（默认 `~/.pi/agent/sessions`）的 JSONL 读取助手用量。排除中止或错误的全零回复。按 `pi --list-models` 的提供商及模型匹配窗口大小，最近请求的上下文比例为估算值。 |

通过现有登录 shell PATH 解析本地可执行文件。账户查询使用 CLI 自身的登录状态，可能由 CLI 请求服务端。SoloLab 不读取账号密钥或钥匙串，不向前端返回对话正文、原始日志、账户 ID、路径或原生会话 ID。快照在进程内缓存 90 秒，手动刷新会绕过缓存，2 秒内的重复请求合并。

## 统计口径

- 设置页按本地日期统计今天及过去 29 天，菜单栏热图覆盖最近 280 天。本机使用记录包含其他工作目录，也可能来自先前登录的账号。账户累计、连续天数、额度与重置时间不跟随本机模型筛选。Codex 有账户日统计时优先用于热图，数据可能晚于本机记录。
- Codex 和 Grok 使用报告的输入总量，Antigravity 的缓存读取、Pi 的缓存读写合入输入。推理和缓存细项不再叠加到总量。Antigravity 按用户输入到首条模型响应间隔计算响应耗时。
- 仅采用 CLI 报告的美元费用。费用缺失时不推算套餐价格，未覆盖全部记录时不展示合计。菜单栏无费用时展示本机 Token 趋势。Grok 账户按量付费独立展示。
- 额度大于 50% 为绿色，20% 到 50% 为橙色，低于 20% 为红色。未报告的额度窗口或字段显示为横线，缺少重置时间时明确提示。
- 本机文件格式可能随 CLI 版本变化。历史缺失、会话被清理或目录不可读时，统计无法覆盖全部账户用量。

## 验证

运行 `pnpm test:rust` 和 `pnpm typecheck`。已安装并登录相应 CLI 且有本地历史时，可运行 `cargo test -p sololab-desktop live_usage -- --ignored --nocapture` 检查本机额度和用量采集。此测试不发送提示词。
