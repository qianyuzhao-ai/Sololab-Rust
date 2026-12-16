# Sololab-Rust 架构与实施计划（Monorepo 版）

## 1. 设计目标与合规红线

Sololab-Rust 是一款面向 macOS 的原生质感 AI Coding 工作台，将本机安装的多种 Coding CLI（`agy`、`grok`、`codex`、`pi` 等）通过统一的 **ACP（Agent Client Protocol v1）** 协议集中调度与管理。

### 账号安全与合规原则（Zero-Ban Architecture）
- **100% 标准 ACP 通信**：严格通过标准 ACP（JSON-RPC 2.0 over `stdio` NDJSON）与官方 CLI 或标准 ACP 适配器子进程通信。
- **零凭证触碰**：绝不读取、解密或提取任何 CLI 的本地密钥、OAuth Token、Cookie 或 Keychain 凭证。
- **零私有接口伪造**：绝不自行拼装或代理底层厂商私有 HTTP 请求；所有鉴权与请求均由用户本机官方 CLI 进程自行完成，行为与在 Zed / JetBrains IDE 中使用 ACP 完全一致，从根源上避免违反服务条款导致的封号风险。

---

## 2. 四大 Coding CLI 接入矩阵

基于 ACP v1 协议握手规范（`initialize` -> `session/new` -> `session/prompt`），四大目标 CLI 的标准接入方式如下：

| Agent | 本机 CLI | 原生 ACP 支持 | 标准 ACP 启动命令 | 协议特性与实现要点 |
| :--- | :--- | :--- | :--- | :--- |
| **AGY** | `agy` | 原生内置 | `agy acp` | 原生 `Antigravity ACP Server`，支持 `loadSession`、`resume`、`fork`、多模态上下文与附加目录 |
| **Grok** | `grok` | 原生内置 | `grok agent stdio` | 原生支持动态下发 `modes`（Agent / Plan / Ask）、`models` 与 `availableCommands`；启动阶段会在响应前穿插 `_x.ai/*` 通知，传输层需支持全双工乱序消息路由 |
| **Codex** | `codex` | 官方桥接器 | `codex-acp` | 通过 ACP 官方包 `@agentclientprotocol/codex-acp` 桥接本机 `codex app-server`，支持工作台内检测与一键隔离安装 |
| **Pi** | `pi` | 生态桥接器 | `pi-acp` | 通过 `pi-acp` 包将本机 `pi --mode rpc` 暴露为标准 ACP v1 `stdio` 服务，支持工作台内检测与一键隔离安装 |

> 除内置四大预设外，Agent 注册表同时支持 **Custom ACP Agent**（自定义可执行文件路径、启动参数与环境变量），任何遵循 ACP 标准的新 CLI 均可直接接入。

---

## 3. Monorepo 仓库结构设计

仓库采用 **Cargo Workspace + pnpm Workspace** 双工作区 Monorepo 架构。核心协议、ACP 客户端引擎、共享类型与 UI 组件库均与具体的客户端宿主壳（如 Tauri Desktop）完全解耦，便于独立测试、复用与多端演进。

```text
Sololab-Rust/
├── Cargo.toml                        # Rust Workspace 根配置（统一管理 workspace.dependencies）
├── pnpm-workspace.yaml               # 前端 Monorepo 工作区定义 (apps/*, packages/*)
├── package.json                      # 根级脚本编排（dev / build / check / test）
├── tsconfig.base.json                # 共享 TypeScript 编译基线
├── docs/
│   └── architecture-plan.md          # 架构设计与分阶段实施文档
│
├── crates/                           # 平台无关的纯 Rust 核心库（零 UI 框架 / 零 Tauri 耦合）
│   ├── sololab-protocol/             # 核心领域模型、ACP v1 消息结构、归一化会话事件与权限/Diff DTO
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs
│   │       ├── rpc.rs                # JSON-RPC 2.0 通用信封（兼容厂商扩展字段 _meta / _x.ai/*）
│   │       ├── acp.rs                # initialize / session/* / fs/* / terminal/* 协议结构
│   │       └── events.rs             # 面向客户端消费的统一事件流模型
│   │
│   ├── sololab-acp/                  # 全双工 ACP 核心引擎（基于 Tokio 异步运行时）
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs
│   │       ├── transport.rs          # stdio NDJSON 异步读写与 Request/Response/Notification 多路复用
│   │       ├── session.rs            # 会话生命周期管理（list / load / new / prompt / cancel / set_mode / set_model）
│   │       ├── permissions.rs        # session/request_permission 挂起/放行网关与会话级信任策略
│   │       ├── fs_guard.rs           # 受控 fs/read_text_file、fs/write_text_file 与写入前 Unified Diff 快照
│   │       └── terminal.rs           # 受控 terminal/create、output、wait_for_exit、kill、release
│   │
│   ├── sololab-env/                  # 本机环境探测与适配器受管安装
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs
│   │       ├── shell_path.rs         # 提取登录 Shell 真实 PATH（兼容 ~/.local/bin、homebrew、mise、nvm）
│   │       ├── detector.rs           # CLI 路径/版本探测与 ACP initialize 握手健康检查
│   │       └── installer.rs          # 隔离目录一键安装/升级 codex-acp 与 pi-acp (npm --prefix)
│   │
│   └── sololab-storage/              # 本地持久化层
│       ├── Cargo.toml
│       └── src/
│           ├── lib.rs
│           └── store.rs              # 工作区列表、Agent 启动参数与偏好持久化
│
├── packages/                         # 跨端可复用的前端基础包（通过抽象 Bridge 解耦宿主通信）
│   ├── shared-types/                 # 与 sololab-protocol 对齐的 TypeScript 类型与 HostBridge 接口契约
│   │   ├── package.json
│   │   └── src/
│   │       ├── index.ts
│   │       ├── protocol.ts           # 会话、流式块、工具调用、权限审批、文件 Diff 类型
│   │       └── bridge.ts             # 宿主通信抽象接口（Desktop 通过 Tauri IPC 实现，亦可替换其他传输实现）
│   │
│   └── ui/                           # 共享设计系统与核心工作台视图组件
│       ├── package.json
│       └── src/
│           ├── styles/
│           │   └── tokens.css        # OKLCH 语义色彩令牌、排版比例与微交互规范
│           └── components/           # 消息流块、折叠思维链、工具时间线、权限审批卡片、Unified Diff 视图
│
└── apps/                             # 具体客户端应用宿主
    └── desktop/                      # macOS 桌面客户端 (Tauri v2 + React 19 + Vite + Tailwind v4)
        ├── package.json
        ├── vite.config.ts
        ├── index.html
        ├── src/                      # 桌面端装配层、Tauri HostBridge 实现、窗口布局与快捷键绑定
        │   ├── main.tsx
        │   ├── App.tsx
        │   ├── bridge/
        │   │   └── tauriBridge.ts    # 基于 @tauri-apps/api 实现 HostBridge 接口
        │   ├── stores/
        │   │   └── workbenchStore.ts
        │   └── views/
        │       ├── Sidebar.tsx       # 多项目工作区与会话树
        │       ├── SessionStage.tsx  # 统一对话与执行舞台
        │       ├── Inspector.tsx     # 权限审批队列与文件变更 Diff 抽屉
        │       └── DoctorModal.tsx   # CLI & ACP 环境健康向导
        └── src-tauri/                # 轻量 Tauri 宿主壳（仅负责窗口管理与将 crates/* 暴露为 Commands/Events）
            ├── Cargo.toml
            ├── tauri.conf.json       # titleBarStyle: Overlay 原生红绿灯沉浸式标题栏
            ├── capabilities/
            └── src/
                ├── main.rs
                ├── lib.rs
                └── commands.rs
```

---

## 4. 模块依赖与分层拓扑

```mermaid
flowchart TD
    subgraph APPS["apps/ (宿主应用层)"]
        DESKTOP_UI["apps/desktop (React App)"]
        DESKTOP_TAURI["apps/desktop/src-tauri (Tauri v2 Host)"]
    end

    subgraph PACKAGES["packages/ (前端共享层)"]
        PKG_UI["@sololab/ui"]
        PKG_TYPES["@sololab/shared-types"]
    end

    subgraph CRATES["crates/ (Rust 核心层)"]
        C_ACP["sololab-acp"]
        C_ENV["sololab-env"]
        C_STORE["sololab-storage"]
        C_PROTO["sololab-protocol"]
    end

    DESKTOP_UI --> PKG_UI
    DESKTOP_UI --> PKG_TYPES
    PKG_UI --> PKG_TYPES

    DESKTOP_TAURI --> C_ACP
    DESKTOP_TAURI --> C_ENV
    DESKTOP_TAURI --> C_STORE
    DESKTOP_TAURI --> C_PROTO

    C_ACP --> C_PROTO
    C_ENV --> C_PROTO
    C_STORE --> C_PROTO
```

**分层约束**：
1. `crates/*` **严禁依赖 `tauri`**，保证核心引擎可在纯命令行测试、独立守护进程或任意 FFI 宿主中直接编译运行。
2. `packages/ui` **严禁直接调用 `@tauri-apps/api`**，所有操作均通过 `@sololab/shared-types` 中的 `HostBridge` 接口注入。

---

## 5. 核心子系统技术方案

### 5.1 登录 Shell 环境变量与隔离适配器管理（`sololab-env`）
- **macOS GUI `$PATH` 补全**：macOS 双击启动 `.app` 时系统默认不加载用户的 `~/.zshrc`，导致找不到 `~/.local/bin`、`/opt/homebrew/bin` 或 `mise`/`nvm` 路径。`shell_path.rs` 在启动时执行 `$SHELL -ilc 'env'` 解析完整 `PATH` 并注入子进程环境。
- **无污染适配器安装**：当检测到本机尚未安装 `codex-acp` 或 `pi-acp` 时，`installer.rs` 支持通过本机 `npm install --prefix <AppDataDir>/adapters @agentclientprotocol/codex-acp pi-acp` 将桥接器安装在应用专属沙盒目录，不污染系统全局 npm 环境。

### 5.2 全双工乱序容错的 ACP 传输层（`sololab-acp`）
- **三路异步分发**：
  1. **Response（含 `id` + `result`/`error`）**：匹配挂起的请求表，唤醒对应的 `oneshot::Sender`；
  2. **Agent Callback Request（含 `id` + `method`）**：针对 `session/request_permission`、`fs/read_text_file`、`fs/write_text_file`、`terminal/*`，投递至独立 Tokio 任务处理并异步写回 JSON-RPC 响应，避免阻塞 `stdout` 读取协程；
  3. **Notification（仅 `method` 无 `id`）**：解析 `session/update`（文本流、思维链、Plan 更新、工具状态、可用斜杠命令）并转换为统一的 `WorkbenchEvent` 广播给上层宿主。
- **子进程组清理**：管理子进程生命周期，会话销毁或应用退出时优雅终止对应 ACP 进程及派生的终端子进程。

### 5.3 权限拦截网关与文件变更 Diff 审查
- **可视化权限网关（`permissions.rs`）**：拦截 `session/request_permission`，记录待决审批项并向前端广播审批选项（`Allow Once` / `Allow Always` / `Reject`）；支持会话级策略记忆与键盘快捷审批。
- **双重文件变更捕获（`fs_guard.rs`）**：
  - 对走 ACP `fs/write_text_file` 回调的写入，先校验工作区目录边界，再自动拍摄写入前快照计算 Unified Diff；
  - 对部分在自身工具内直接修改磁盘的 CLI，辅以工作区轻量 `git diff` 增量快照，确保所有代码改动均可在右侧审查面板统一审阅与一键回滚。

### 5.4 macOS 原生质感视觉规范（`@sololab/ui` + `apps/desktop`）
- **克制且真实的原生层级**：摒弃蓝紫霓虹渐变、毛玻璃堆砌与 Emoji 装饰；采用 OKLCH 冷灰中性色语义令牌，浅色模式使用 `rgba(0,0,0,0.08)` 细边框，深色模式遵循 macOS 原生面板明度阶梯，默认跟随系统深浅色并支持手动切换。
- **精细排版与零布局抖动**：正文采用 macOS 系统字体栈 (`-apple-system` / `SF Pro Text`)，代码、终端输出与 Diff 视图采用等宽字体 (`SF Mono` / `JetBrains Mono`)；耗时、Token 计数与行号变更启用 `font-variant-numeric: tabular-nums`；交互态保持字重恒定，杜绝 Hover 抖动。

---

## 6. 分阶段实施路线与验证标准

### 阶段一：Monorepo 基础工程搭建
- 建立根级 `Cargo.toml` Workspace 与 `pnpm-workspace.yaml`；
- 初始化 `crates/{sololab-protocol,sololab-acp,sololab-env,sololab-storage}`、`packages/{shared-types,ui}` 与 `apps/desktop`（含 Tauri v2 macOS Overlay 标题栏配置）。

### 阶段二：Rust 核心 Crates 实现与单元测试
- 在 `sololab-protocol` 与 `sololab-acp` 中完成全双工 JSON-RPC 传输层、会话控制、权限挂起网关、受控文件读写（含 Diff 生成）与终端管理；
- 在 `sololab-env` 与 `sololab-storage` 中完成 macOS PATH 解析、四大 CLI 探测、隔离适配器安装器与本地工作区持久化；
- 编写并通过 `cargo test --workspace` 单元测试（覆盖乱序通知穿插、权限异步放行、Unified Diff 生成）。

### 阶段三：前端共享层与 macOS 桌面工作台界面
- 在 `@sololab/shared-types` 与 `@sololab/ui` 中沉淀设计令牌、HostBridge 契约及消息流 / 思维链 / 工具卡片 / 权限卡片 / Diff 查看器组件；
- 在 `apps/desktop` 中装配三栏工作台（左侧多项目与会话树、中间流式多 Agent 舞台与动态 Mode/Model/Slash 菜单 Composer、右侧权限审批与变更审查抽屉）。

### 阶段四：CLI & ACP 环境健康中心（Doctor & Onboarding）
- 实现四大 CLI（`agy`、`grok`、`codex`、`pi`）与自定义 ACP Agent 的健康面板；
- 支持一键 `initialize` 协议握手自检、`codex-acp` / `pi-acp` 应用内一键隔离安装与 CLI 官方登录指引。

### 阶段五：全仓构建与本机真机 ACP 联调
- 执行 `cargo check --workspace`、`cargo test --workspace` 与 `pnpm -r build` 确保全仓零编译与类型错误；
- 使用 `sololab-acp` 针对本机已就绪的 `agy acp` 与 `grok agent stdio` 运行真实子进程 `initialize -> session/new` 集成验证，确保开箱即用。
