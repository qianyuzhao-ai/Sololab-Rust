# Sololab-Rust

面向 macOS 的原生质感 AI Coding 工作台，通过标准 **ACP（Agent Client Protocol v1, JSON-RPC 2.0 over `stdio`）** 集中调用与管理本机安装的 Coding CLI（`agy`、`grok`、`codex`、`pi` 及自定义 ACP 引擎）。

## 核心特性

- **100% 标准 ACP 合规通信（零封号风险）**：所有会话均由本机官方 CLI 子进程或标准 ACP 桥接器驱动，不读取或提取任何私有 OAuth Token / Keychain 凭证。
- **原生 Chromium 浏览器**随 macOS 应用打包。每条聊天可以保留自己的预览标签，后台 Agent 能继续操作所属网页。工作台本身仍由 Tauri 和 WKWebView 渲染。
- **可视化安全网关与 Unified Diff 审查**：实时拦截 `session/request_permission` 权限请求，自动捕获文件写入快照生成 Unified Diff 并支持一键回滚。
- **CLI & ACP 环境健康中心**：自动提取 macOS 登录 Shell `$PATH`、一键执行 `initialize` 协议握手自检、应用专属目录隔离安装 `codex-acp` / `pi-acp`（不污染全局 `npm`）。

## 内置浏览器

在项目中点击「浏览器」，输入网址、开发服务器地址或搜索词。切换项目时，已有预览保持运行。新聊天首次访问网址会得到自己的标签，切回原聊天即可继续编辑。同一项目的普通标签共享网站数据，重启后保留网站允许保存的登录状态。独立标签使用临时存储，不记入项目历史和恢复列表。

地址栏可搜索项目内的书签和历史。按 ⌘D 添加书签，⌘F 查找页内文字，⇧⌘T 恢复最近关闭的标签页。在「书签与历史记录」里可以重新打开上次退出时的网页，「下载管理」支持暂停、继续和取消。

Agent 通过 [13 个浏览器 MCP 工具](docs/cli-adapters/browser-mcp.md)操作工作台中的同一页面。登录或人工确认时，可点击「接管浏览器」。使用期间无需安装 Chrome 或 agent-browser。详见[架构、构建和联调](docs/experiments/chromium-workbench.md)。

## 本地笔记

在左栏点「笔记」进入独立空间。每页都能写正文、挂子页和设置标签。用 `/` 插入块，输入 `[[` 连接另一页。`⌘⇧J` 将随手记录追加到今日笔记，任务中心汇总所有页面的清单。快捷键可在设置里更改。

点「在工作台打开」将同一页放到对话右侧。在消息里用 `@` 选中笔记，发送时会把该页的文本交给当前 Agent。支持 MCP 的会话还可以按需查找和编辑笔记。详见[使用和备份](docs/notes.md)与[笔记工具](docs/cli-adapters/notes-mcp.md)。

在「设置 → 记忆」独立管理跨会话偏好、常驻内容、写入模式和待确认建议。详见[记忆存储与升级](docs/cli-adapters/memory-mcp.md)。

`pnpm dev` 使用正式的本地 SQLite 笔记库。`pnpm dev:web` 的浏览器预览使用独立临时库，关闭开发服务器后清空。

## 本地会话

SoloLab 通过各 CLI 的 ACP 接口列出、恢复和继续会话。聊天内容与历史索引由 CLI 保存。工作区目录匹配的会话显示在对应项目下，其他会话显示在「最近」。移除项目或断开连接均保留 CLI 历史。

应用启动、窗口重新获得焦点、展开项目和完成对话后会同步列表，也可点击「最近」旁的刷新按钮。Codex 会话被其他客户端占用时，支持只读回放的适配器可先展示历史。关闭占用该会话的客户端后点击「重新连接」即可尝试续聊。

### 导出会话上下文

在侧栏右键点击会话，选择「导出为 JSON…」。导出进行中的会话会保留当时已收到的内容，`session.running` 表示是否仍在回复。文件可能包含笔记正文、记忆、附件、命令输出和文件差异，分享前请检查敏感信息。

按顺序读取 `turns`。每轮的 `input.text` 是用户消息，`entries` 包含回复、工具调用、提问及授权等记录。可用 `input.id` 关联 `terminals` 和 `fileChanges` 中的 `turnId`。CLI 提供用量时，`input.contextUsage` 记录上下文占用，`input.turnTokens` 记录该轮用量。

| `input.source` | 可分析的内容 |
| --- | --- |
| `acp_prepared` | `input.request.params.prompt` 按顺序列出 SoloLab 为 CLI 组装的文本和附件。 |
| `history_replay` | `input.replayText` 保留 CLI 回放的用户原文。重新加载后，只有 CLI 保留并返回的内容可供分析。 |
| `local_draft` | 只有本地输入记录，无法确认请求内容。 |

`input.contextSections` 从原文中提取 SoloLab 追加的笔记、记忆和 MCP 工具提示。缺少字段表示没有相应记录。SoloLab 通过 ACP 的 `session/prompt` 发送本轮输入，CLI 自行管理此前的历史和模型调用。一轮可能调用模型多次。导出文件无法还原 CLI 内部的系统指令、压缩过程或每次发往模型服务的完整请求。

## 自定义快捷键

进入「设置 → 快捷键」，搜索操作或按键，点击当前快捷键后按下新组合，Esc 取消录入。改动会自动保存在本机。已修改的操作可以单独恢复，也可以一键恢复所有默认值。快捷键按场景生效，例如候选列表展开时 Enter 默认选中候选项，列表关闭后默认发送消息。

## macOS 语音输入

语音输入模块使用 Xcode 或 Command Line Tools 提供的 Swift 编译器构建。

在「设置 → 语音输入」中配置 Google AI Studio API Key。密钥存入此 Mac 的登录钥匙串，可在同一页面更换或删除。点击聊天框中的麦克风开始听写，点击「完成录音」插入文字。首次使用需要允许麦克风访问。

开启「全局听写」后，在 SoloLab 的聊天框中使用快捷键与点击麦克风走同一流程，无需辅助功能权限。首次在其他应用使用时，请根据系统提示授权，再次聚焦目标输入框并重按快捷键。若更换构建后原授权失效，可从「语音输入 → 打开系统设置」移除旧条目并重新添加当前应用。

保持 SoloLab 运行，可以用 ⌘H 隐藏窗口。默认在目标输入框按 ⌃⌥D 开始，再按一次结束，Esc 取消。听写时请保持光标位置。焦点改变或检测到目标不支持写入时，可以选择复制结果。密码框不适用，部分自定义编辑器可能忽略模拟输入。

音频仅在听写时发送给 [Gemini Transcribe Live 1](https://aistudio.google.com/docs/live-api/live-transcribe)，可能产生 Google API 费用。SoloLab 不将录音保存到磁盘。单次听写约两分钟后自动停止，识别结果不会自动发送给 Agent。

## 仓库结构

- `crates/sololab-protocol`：ACP v1 协议结构、JSON-RPC 2.0 信封与归一化事件模型
- `crates/sololab-acp`：全双工 `stdio` 多路复用传输层、权限网关、受控 FS Diff 快照与终端托管池
- `crates/sololab-env`：macOS 登录环境变量补全、CLI 并发探测与隔离适配器安装器
- `crates/sololab-storage`：工作区、自定义 Agent 与偏好设置原子持久化
- `packages/shared-types`：跨宿主协议类型与 `HostBridge` 抽象接口
- `packages/ui`：浅深色主题、共享交互控件与核心会话/工具/权限/Diff UI 组件
- `apps/desktop`：macOS 桌面工作台应用（Tauri v2 + React 19 + Vite + Tailwind v4）
- `docs/architecture-plan.md`：详细架构设计与实施路线
- [笔记系统](docs/notes.md)与[块编辑器调研](docs/notes-editor-research.md)记录使用方法、规划、选型和本地验证结果。

## 设计系统

[DESIGN.md](DESIGN.md) 维护 SoloLab 的颜色、排版、间距、圆角、层级与动效。查看[组件说明](docs/components/README.md) 了解已有控件和校验流程。修改主题后运行 `pnpm ds:theme`，同步生成桌面端和 macOS 原生配色。运行 `pnpm ds:check` 检查代码和生成文件。

运行 `pnpm dev:web` 后，打开[设计系统预览](http://localhost:1420/kitchen-sink) 查看实际控件、键盘状态与浅深色对比度。预览只在开发环境加载，切换外观和菜单样式不会写入应用偏好。

## 本地开发与构建

macOS 桌面端仅支持运行 macOS 13.0 或更高版本的 Apple Silicon Mac。开发环境需要 Xcode 或命令行工具、Rust、Python 3、Node.js 24+ 和 pnpm。首次编译桌面宿主会自动下载并校验 arm64 版 CEF SDK，缓存在 `target/chromium/aarch64/`。纯前端开发和测试可独立运行。

```bash
# 安装前端工作区依赖
pnpm install

# 启动 macOS Tauri 桌面客户端（开发模式）
pnpm dev

# 运行全仓 Rust 编译检查与单元/真机 ACP 联调测试
pnpm check:rust
pnpm test:rust

# 构建前端与打包 macOS .app / .dmg
pnpm build
pnpm build:desktop
```
