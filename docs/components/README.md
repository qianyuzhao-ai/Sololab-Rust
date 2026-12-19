# 组件功能说明

按组件记录用户操作、界面状态、能力依赖和验收场景。文档描述目标行为，已接入的能力以客户端和对应 CLI 适配器为准。

| 组件 | 说明 |
| --- | --- |
| [Prompt 输入框](prompt.md) | 新聊天、上下文引用、指令、附件、输入与发送、任务控制、异常恢复 |
| [Message 消息流](message.md) | 对话阅读、流式生成、执行与授权、成果交付、中断恢复和历史定位 |

## 共享控件

新页面先从 [DESIGN.md](../../DESIGN.md) 选择角色，再查 [ui 目录](../../packages/ui/src/ui) 中同名的 `*.meta.ts`。元数据记录用途、示例、替代的 HTML 元素、标签长度和可调整的布局属性。

- 设置项使用 `SettingsGroup` 和 `SettingRow`，用 `htmlFor` 关联表单控件。独立开关选 `Switch`，互斥选项选 `SegmentedControl` 或 `NativeSelect`。
- 页面操作选 `Button`，多选筛选选 `Chip`，侧栏导航选 `NavigationItem`。用 `size`、`variant` 调整层次，额外位置与间距放在容器。
- 搜索使用 `SearchField`，提供可访问名称和清空行为。图标按钮也需要可访问名称。
- 选择列表和模态菜单打开时，背景中被 Radix 隐藏的内容同时暂停交互。已有的 `inert` 区域和实时播报区域保留各自的状态。侧栏项目与会话支持右键和 Shift+F10，按 Escape 返回原来的行。菜单唤起的确认框关闭后，焦点回到仍在页面上的操作入口。
- CSS、TypeScript 合并规则和 macOS 截图翻译、听写浮窗的 Swift 样式由 `pnpm ds:theme` 生成。新增颜色需同时定义两套外观，补充文字与底色对比度配对。
- `pnpm ds:check` 读取设计文件和元数据，检查源码、组件调用和生成文件。静态检查能分析字面量、常量和常用组合写法。运行时数据、任意函数返回的样式和第三方渲染仍需目测。
- Codex 的 `apply_patch`、Claude Code 的编辑工具可触发仓库内的 PostToolUse 钩子。首次使用时在客户端确认信任。终端写入和未启用钩子的编辑也要运行全量检查。

## 设计系统预览

运行 `pnpm dev:web`，访问 [工作台组件](http://localhost:1420/kitchen-sink#components) 或 [外观设置](http://localhost:1420/kitchen-sink#together)。自定义端口时保留路径 `/kitchen-sink`。预览页不会保存示例数据，生产构建不包含这个入口。

- 顶部可切换跟随系统、浅色和深色。色彩区读取浏览器实际渲染的文字与背景，半透明侧栏以工作区底色作为模拟背景。字体区显示字体栈首选项和实际字号、字重与行高。
- 动效只在点按播放时演示。图标区从产品源码读取 Lucide 导入和最常见的显式尺寸。组件区展示正常、禁用、等待、错误、空结果与可操作浮层，最后一节与正式设置页共用 `AppearanceSettings`。
- 新增共享控件后，在 [预览目录](../../apps/desktop/src/kitchen-sink) 从 `@sololab/ui` 导入并写出示例，`Cell` 的 `name` 使用元数据中的主组件名称。复合组件已在内部渲染的部件随主组件覆盖。校验会拒绝只有导入、没有 JSX 的示例。页面和正式业务代码遵守相同的样式约束。
- `pnpm test:web` 会通过 Vite 加载真实主题、图标与元数据，渲染组件区并核对示例。改动交互后，分别在宽窗和窄窗测试键盘导航、焦点恢复、悬停、缩放以及系统的减少动态效果偏好。

## 本地验证

运行 `pnpm dev` 启动桌面端，打开项目文件夹并使用可用的 CLI 验证对话。发送时附件内容会交给当前 CLI，请先确认文件可以共享。

- `pnpm ds:test` 验证主题、组件约束、编辑钩子和基线行为。`pnpm test:web` 运行前端逻辑测试。
- `pnpm test:a11y` 使用 Chromium 和 WebKit 检查菜单、子菜单、选择列表和侧栏确认框。首次运行先执行 `pnpm --filter @sololab/desktop exec playwright-core install --only-shell chromium webkit`。测试会自动启动独立的 Vite 服务，侧栏使用模拟项目数据。
- `pnpm typecheck` 和 `pnpm build` 检查前端类型和生产构建。
- `node --test packages/ui/tests/conversation.test.mjs` 验证轮次划分、工具聚合和附件读取，使用支持直接运行 TypeScript 的 Node 版本。
- `pnpm test:rust` 验证 ACP 图像内容块、临时 Git 项目分支选择和工作区既有逻辑。
