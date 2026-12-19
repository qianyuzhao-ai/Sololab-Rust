# 仓库贡献指南

## 项目结构与模块组织

本仓库采用 Rust 与 pnpm 双工作区。根目录 `Cargo.toml` 声明 Rust workspace：可复用 crate 位于 `crates/`，包括 `sololab-protocol`、`sololab-acp`、`sololab-env` 和 `sololab-storage`；Tauri 宿主位于 `apps/desktop/src-tauri/`。React 桌面端代码位于 `apps/desktop/src/`，跨应用 TypeScript 类型和 UI 组件分别位于 `packages/shared-types/` 与 `packages/ui/`。修改协议时，请同步检查 Rust 和 TypeScript 定义。架构说明及 CLI 适配文档放在 `docs/`。

## 构建、测试与本地开发

- `pnpm install`：安装 JavaScript 工作区依赖。
- `pnpm dev`：以开发模式启动 Tauri 桌面端；`pnpm dev:web`：仅启动 Vite 前端。
- `pnpm typecheck`：检查所有前端工作区包的类型。
- `pnpm check:rust`：检查整个 Rust workspace 的编译。
- `pnpm test:rust`：运行 workspace 中的 Rust 单元测试和集成测试。
- `pnpm build`：构建前端工作区包；`pnpm build:desktop`：构建并打包 Tauri 桌面端。

## 设计系统

- 修改界面前阅读根目录 `DESIGN.md` 和相关 `packages/ui/src/ui/*.meta.ts`。从 `@sololab/ui` 导入已有控件和复合部件。新增共享控件时一并提供同名元数据和用法示例，并在 `apps/desktop/src/kitchen-sink` 中渲染真实组件。
- 用语义角色表达颜色、字号和圆角，浅深主题共用类名。组件调用处的 `className` 和 `style` 只调整宽度、外边距与弹性布局。外观选用组件变体，其余布局放在父容器。
- 主题源文件为 `DESIGN.md`。更改后运行 `pnpm ds:theme`，一并提交生成的 CSS、TypeScript 与 Swift。运行 `pnpm ds:check`、`pnpm ds:test` 并检查浅深外观、键盘焦点、内容溢出和减少动态效果。
- 从仓库根目录运行 `pnpm ds:check` 可覆盖终端、批量脚本和未启用钩子的编辑。修复后随改动提交自动缩减的 `ds-baseline.json`。CI 通过 `pnpm ds:check --ci` 只读校验。
- 修改菜单或浮层交互后运行 `pnpm test:a11y`。首次运行时按 [组件说明](docs/components/README.md) 安装浏览器。

## 代码风格与命名

Rust 代码使用 `cargo fmt` 格式化，缩进为四个空格；模块和函数使用 `snake_case`，类型使用 `PascalCase`。TypeScript 遵循现有风格，缩进为两个空格；React 组件和类型使用 `PascalCase`，变量和函数使用 `camelCase`。React 组件放在名称清晰的 `.tsx` 文件中，共享协议定义维护在对应 package。当前未配置独立的前端格式化或 lint 命令，请沿用现有代码风格。

界面图标统一使用 Lucide（`lucide-react`）。新增或替换图标时，优先按所表达的操作、对象或状态查找语义最贴切的图标。同一含义在不同界面中尽量复用同一图标。

## 测试指南

Rust 使用内置测试框架，测试通常与代码一起放在各 crate 的 `src/lib.rs` 中。测试名称应描述所验证的行为；按改动范围覆盖协议序列化、ACP 传输与权限、环境探测或存储逻辑。修改 Rust 后运行 `pnpm test:rust`；修改 TypeScript 后运行 `pnpm typecheck`。使用 Node.js 24 或更高版本运行 `pnpm test:web` 验证前端逻辑。

## 提交与拉取请求

近期提交采用 Conventional Commit 前缀，例如 `feat:`、`fix:`，后接简洁说明；提交记录中常用中文描述。每个提交聚焦一项改动。拉取请求应说明用户可见变化或架构影响、列出相关验证命令，并在适用时关联 issue；涉及桌面 UI 的改动请附截图。

## 安全与配置

不要将凭据或机器专属配置提交到仓库。ACP 集成应通过本地 CLI 进程或标准协议桥接器工作，不要读取私有 OAuth Token 或 Keychain 凭据。新增适配器时，请在 `docs/cli-adapters/` 补充配置说明。
