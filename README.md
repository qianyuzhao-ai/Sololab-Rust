# Sololab-Rust

面向 macOS 的原生质感 AI Coding 工作台，通过标准 **ACP（Agent Client Protocol v1, JSON-RPC 2.0 over `stdio`）** 集中调用与管理本机安装的 Coding CLI（`agy`、`grok`、`codex`、`pi` 及自定义 ACP 引擎）。

## 核心特性

- **100% 标准 ACP 合规通信（零封号风险）**：所有会话均由本机官方 CLI 子进程或标准 ACP 桥接器驱动，不读取或提取任何私有 OAuth Token / Keychain 凭证。
- **双工作区 Monorepo 架构**：`crates/*` 纯 Rust 核心引擎与 `packages/*` 前端共享组件库彻底解耦宿主壳，体积精简（Tauri v2 macOS 原生 `WKWebView`）。
- **可视化安全网关与 Unified Diff 审查**：实时拦截 `session/request_permission` 权限请求，自动捕获文件写入快照生成 Unified Diff 并支持一键回滚。
- **CLI & ACP 环境健康中心**：自动提取 macOS 登录 Shell `$PATH`、一键执行 `initialize` 协议握手自检、应用专属目录隔离安装 `codex-acp` / `pi-acp`（不污染全局 `npm`）。

## 本地会话

SoloLab 通过各 CLI 的 ACP 接口列出、恢复和继续会话。聊天内容与历史索引由 CLI 保存。工作区目录匹配的会话显示在对应项目下，其他会话显示在「最近」。移除项目或断开连接均保留 CLI 历史。

应用启动、窗口重新获得焦点、展开项目和完成对话后会同步列表，也可点击「最近」旁的刷新按钮。Codex 会话被其他客户端占用时，支持只读回放的适配器可先展示历史。关闭占用该会话的客户端后点击「重新连接」即可尝试续聊。

## 仓库结构

- `crates/sololab-protocol`：ACP v1 协议结构、JSON-RPC 2.0 信封与归一化事件模型
- `crates/sololab-acp`：全双工 `stdio` 多路复用传输层、权限网关、受控 FS Diff 快照与终端托管池
- `crates/sololab-env`：macOS 登录环境变量补全、CLI 并发探测与隔离适配器安装器
- `crates/sololab-storage`：工作区、自定义 Agent 与偏好设置原子持久化
- `packages/shared-types`：跨宿主协议类型与 `HostBridge` 抽象接口
- `packages/ui`：OKLCH 语义色彩令牌与核心会话/工具/权限/Diff UI 组件
- `apps/desktop`：macOS 桌面工作台应用（Tauri v2 + React 19 + Vite + Tailwind v4）
- `docs/architecture-plan.md`：详细架构设计与实施路线

## 本地开发与构建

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
