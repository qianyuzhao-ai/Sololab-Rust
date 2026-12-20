# 工作台内置 Chromium

macOS 桌面应用直接使用 Chromium Embedded Framework（CEF）。工作台支持手动浏览和 Agent 协作，无需额外安装浏览器、检测 agent-browser 运行环境或选择引擎。纯网页版没有原生宿主，会提示在桌面应用中打开。

## 日常使用

1. 在「订单管理」中打开「浏览器」，输入本地开发服务器地址。发送第一条消息前就能使用浏览器。
2. 切到「库存管理」。如果这条聊天还没有网页，原页面仍可见。再次点「浏览器」或直接在地址栏输入库存项目的网址，会给当前聊天创建独立的预览标签。
3. 回到订单聊天时可以继续使用原标签，表单、滚动位置和页面历史都保留。手动切换标签不会改变聊天。收起预览会保留网页，关闭标签才会释放页面。
4. 点击工具栏的「接管浏览器」可暂停当前项目的自动操作。需要只供自己使用的页面时，选择「浏览器设置 → 新建独立标签页」。独立页及其弹窗不向 Agent 开放。

## 实测结果

以下两张截图来自同一次隔离测试。两个本地项目使用同一 HTTP 服务，右栏的「今日订单」与「仓库库存」同时存在。

![库存聊天显示项目 B 的库存页，项目 A 的订单标签仍在](../images/chromium-workbench-stock.png)

在查看库存时，订单聊天在后台又保存了一次备注。切回订单后，页面显示「保存 3 次」，库存标签仍在。

![切回项目 A 可看到后台更新后的订单备注和保存次数](../images/chromium-workbench-returned.png)

## 网页与 Agent 如何协作

- **显示与输入。** 左侧工作台仍由 WKWebView 渲染，右栏由 [CEF 的原生子视图](../../apps/desktop/src-tauri/chromium/runtime.hpp)绘制。React [同步边界和遮挡状态](../../apps/desktop/src/views/useNativeViewport.ts)。切换标签时，只把选中的原生视图挂到窗口上。点选元素时会临时截取一帧，用完即清理。
- **标签归属。** [工作台](../../apps/desktop/src/stores/workbenchStore.ts)与[宿主](../../apps/desktop/src-tauri/src/browser/native/mod.rs)按项目、聊天和标签 ID 匹配页面。发第一条消息前已打开的未绑定页面，在新会话建立时归入该聊天。Agent 只能列出和操作自己聊天中的标签。已关闭的目标和刷新前的页面引用会失效。
- **站点数据。** 同一项目内的标签共享临时 Cookie 和 localStorage，页面内容、输入、滚动位置和历史分别保留。不同项目使用独立的 CEF 请求上下文。关闭某项目最后一个标签后重新打开，会创建新上下文。应用退出后不保留登录状态，不读取个人 Chrome 配置。
- **自动化。** Agent 沿用 [sololab-browser MCP](../cli-adapters/browser-mcp.md) 的 13 个工具。宿主通过 [CEF 内部 CDP 通道](../../apps/desktop/src-tauri/src/browser/native/cdp.rs)读无障碍树、生成元素引用、执行交互和截图。工作台不开放远程调试端口，直接从终端运行 agent-browser 无法控制这些标签。
- **人工接管。** 点击「接管浏览器」或由 Agent 请求接管后，项目内的自动操作暂停，用户仍可输入。交还控制权后 Agent 可获取新快照。控制台和网络诊断仅返回绑定标签的近期记录，网络摘要省略请求头、查询参数和正文。

## 调试与导出

展开调试抽屉可查看操作流、控制台、快照、网络、对比和诊断。控制台和网络记录仅来自当前标签。调试快照与 Agent 的元素引用分开管理。录屏、网络规则、HAR 和对比基线由宿主持有，切到其他聊天后仍关联原标签。

- 用户可以把网页元素、截图、快照和诊断信息插入对话草稿。按住 Shift 点击截图可获取整页图像。发送前请检查是否包含隐私信息。
- 在浏览器设置中导出 PDF 时会出现系统保存对话框。录屏使用 AVFoundation，把当前标签的画面保存为无声 H.264 MP4。停止录屏或关闭标签会结束写入。
- 网络面板支持按 URL 模式拦截、模拟响应和导出 HAR。HAR 仅记录开始采集后最近 2,000 条请求的摘要。录屏与 HAR 默认保存到下载目录。
- 在「对比」中先采集基线，再查看无障碍树或像素差异。像素比较需要相同的视口尺寸。「诊断」使用内嵌的 axe-core 和固定的性能采集脚本。脚本运行在 CDP 的隔离执行环境中。
- 域名和操作限制从浏览器设置保存后立即生效，范围见[工具约定](../cli-adapters/browser-mcp.md#范围和限制)。

## 开发和打包

目标系统为 macOS 13.0 或更高版本。需要 Xcode 或命令行工具、Rust、Python 3、Node.js 24+ 和仓库指定的 pnpm。Apple Silicon 和 Intel 使用各自的构建产物。

```sh
pnpm install
pnpm dev
# 构建 .app 和 .dmg
pnpm build:desktop
```

[构建脚本](../../apps/desktop/src-tauri/chromium/bundle.py)首次编译 macOS 宿主时下载并校验对应架构的 [CEF minimal SDK](https://cef-builds.spotifycdn.com/index.html)，锁定 CEF 156.0.35 和 Chromium 156.0.8078.149。归档大小约 101 MiB（arm64）或 112 MiB（x86_64），缓存位于 `target/chromium/<arch>/`。升级时应同步更新两种架构的归档和 SHA-256，复核最低系统版本、签名及辅助进程。

开发模式使用带有框架和辅助进程的本地应用目录，保留 Tauri 热更新和 Chromium 沙箱。发行构建由 Tauri 将版本化框架、五个 Helper、CEF 许可和第三方声明放入应用包。嵌套组件沿用 macOS 签名配置。首次打开网页才初始化 CEF。发布前需按分发渠道独立完成签名、公证和验收。

## 隔离验证

```sh
pnpm test:chromium
pnpm test:chromium --dev
pnpm test:chromium --release
pnpm test:chromium --release --intel
pnpm test:chromium --capture
```

[联调脚本](../../apps/desktop/tests/chromium/run.sh)构建带测试驱动的桌面包。驱动只用于隔离测试，不切换浏览器引擎。[验证程序](../../apps/desktop/tests/chromium/verify.mjs)使用临时 HOME、两个项目、三条聊天和环回 HTTP 服务。[本地 ACP 进程](../../apps/desktop/tests/chromium/agent.mjs)通过真实的 stdio MCP 调用全部 13 个工具，无需模型或登录。标准桌面构建不包含此测试入口。

默认运行调试包，`--dev` 启动独立 Vite 服务，验证开发二进制、应用目录启动流程和 React 严格模式，`--release` 检查发行包签名和运行。交叉编译 `--intel` 需要 `x86_64-apple-darwin` Rust 目标，在 Apple Silicon 运行还需要 Rosetta。`--capture` 仅截取测试窗口并检查不同项目和浅深模式的实际像素，需 macOS 截屏权限。截图位于 `target/desktop-chromium/smoke/evidence/`。默认验证检查 AppKit 视图挂载，无需截屏权限。

| 场景 | 通过条件 |
| --- | --- |
| 先浏览，再发第一条消息 | Agent 操作同一标签，填入中文并提交，过期引用被拒绝 |
| 手动输入网址、跨项目、同项目不同聊天 | 同源站点数据按项目隔离，原页面保持运行，后台操作不改变前台页面 |
| 关闭、重载、新窗口 | 加载中可关闭，关闭后旧命令被拒绝，同址刷新后旧引用失效，用户触发的新窗口成为新标签 |
| 接管与布局 | 交还后继续操作，⌘L 选中地址，右栏全屏、主题、调试抽屉和遮挡正常 |
| 调试与导出 | 请求模拟与阻断、敏感字段过滤、快照与图像差异、审计、性能和三种文件格式通过检查 |
| 权限与退出 | 域名限制覆盖导航、子资源和重定向，Agent 遵守读取限制，退出后测试进程正常结束，全程未调用外部浏览器命令 |

本地联调采用 Apple Silicon 和 Rosetta。真实 Intel 硬件、跨域 iframe、复杂第三方登录、长时间多标签能耗和外部模型对任意网站的操作成功率仍需另行验证。早期的[独立实验](chromium.md)用于单独检查输入和焦点行为。
