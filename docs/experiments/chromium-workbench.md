# 第二阶段 · 在 SoloLab 工作台试用原生 Chromium

2026-12-20 在 Apple Silicon Mac、macOS 27.3、Tauri 2.13.1、CEF 156.0.35 和 Chromium 156.0.8078.149 上验证。

**两个项目可以同时保留预览。** 在项目 A 填写表单，切到项目 B 打开另一个页面，再回到 A，原页面仍然运行。两个项目即便使用同一域名和端口，也有各自的浏览数据。后台聊天可以继续操作自己的标签，前台保持在用户正在查看的页面。

## 试用与回退

使用 Apple Silicon Mac、Xcode 命令行工具、Rust、Python 3、Node.js 24+ 和仓库指定的 pnpm。在仓库根目录运行以下命令，已安装依赖时可跳过第一行。

```sh
pnpm install
pnpm build:chromium
open "target/desktop-chromium/SoloLab Chromium.app"
```

初次构建下载并校验固定版本的 [CEF SDK](../../apps/desktop/src-tauri/chromium/sdk.sh)，与[第一阶段独立实验](chromium.md)共用缓存。试用包经过本机临时签名，包含工作台、Chromium 框架和辅助进程。常规的 `pnpm dev` 与 `pnpm build:desktop` 保留原引擎及原有构建依赖。

**试用包与常规版共用 SoloLab 的工作台数据。** 请先保存工作并退出正在使用的 SoloLab，避免两个进程同时写入项目和聊天配置。若只想验证功能，可以直接运行下方隔离测试。

- 在试用包中打开右侧浏览器。首次使用时才初始化 CEF，可直接输入搜索词或 HTTP(S) 地址。原生模式无需安装或检测 agent-browser，也无需启动系统 Chrome。
- 打开另一个项目或同一项目下的另一条聊天，再打开浏览器。右栏保留两个标签，切回聊天时可继续操作原网页。收起右栏会保留页面，关闭标签会销毁对应页面。
- 选择「设置 → 对话 → 原生 Chromium（实验）」并关闭开关，重启试用包后恢复原引擎。已设置自定义浏览器安全策略时，试用包自动使用原引擎。修改这类策略前应先切回原引擎。
- 如果无法进入设置，退出应用后可在终端执行以下命令。它仅影响本次启动。

```sh
SOLOLAB_CLASSIC_BROWSER=1 "target/desktop-chromium/SoloLab Chromium.app/Contents/MacOS/SoloLab Chromium"
```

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

## 复验

```sh
pnpm test:chromium
# 可选，在测试期间截取测试窗口
pnpm test:chromium --capture
```

[联调脚本](../../apps/desktop/experiments/chromium/workbench/verify.mjs)构建并启动独立测试包，使用临时 HOME、两个项目、三条聊天和本地 HTTP 页面。可重复的[本地 ACP 客户端](../../apps/desktop/experiments/chromium/workbench/agent.mjs)通过真实的 stdio MCP 进程调用全部 13 个工具，无需外部模型或登录。截图保存在 `target/desktop-chromium/smoke/evidence/`，首次截图可能需要 macOS 屏幕录制权限。默认验证直接检查 AppKit 视图挂载，无需截图权限。

| 场景 | 通过条件 |
| --- | --- |
| 先浏览，再发第一条消息 | 同一标签接受 Agent 的输入、按键、点击和截图，过期元素引用被拒绝 |
| 跨项目、同项目不同聊天 | 同源站点存储按项目隔离，同名标签各自保留，后台操作不改变前台页面 |
| 关闭、重载、新窗口 | 加载中可关闭，关闭后旧命令被拒绝，同址刷新后旧引用失效，用户触发的新窗口成为新标签 |
| 接管与布局 | 交还后可继续操作，⌘L 选中地址，右栏全屏和深色主题正常，设置与截图弹窗遮住原生视图 |
| 退出与回退 | 三个 Agent 进程可正常结束，原生流程未调用 agent-browser，重启后开关和自定义策略均能切回原引擎 |

## 试用范围

此包适合验证项目预览与常用表单操作。跨域 iframe、复杂登录弹窗、重启恢复网页、长时间多标签能耗和正式签名公证仍需单独验证。录屏、HAR 导出、快照对比和完整调试抽屉继续使用原引擎。当前结果覆盖本地测试网站和可重复的 Agent 操作，尚未评估外部模型对任意网站的完成率。
