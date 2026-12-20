# 第一阶段验证 · 在 Tauri 中嵌入原生 Chromium

工作台试用包、按聊天保留标签和 Agent 联调结果见[第二阶段验证](chromium-workbench.md)。本页记录独立实验。

2026-12-20，在 Apple Silicon、macOS 27.3 上验证。

**建议进入小范围集成验证。** Tauri 的工作台和 CEF 的网页可以在同一个 macOS 窗口里并排运行。预览可以独立启动。自动化既能用现有的 agent-browser 连接，也能由宿主直接通过 CDP 操作页面。

[独立实验应用](../../apps/desktop/experiments/chromium)使用两个本地页面模拟项目 A、B。正式版的浏览器、聊天路由、MCP 工具和构建流程保持原样。该实验只验证两个预设页面，尚未接入真实的聊天或任意网址导航。

## 本地体验

从仓库根目录运行。需要 Apple Silicon Mac、Xcode 命令行工具、Rust、Python 3、Node.js 24+ 和项目指定的 pnpm。已安装工作区依赖时可略过第一行。

```sh
pnpm install
apps/desktop/experiments/chromium/build.sh
open target/chromium-lab/SoloLabChromiumLab.app
```

初次构建下载约 101 MiB 的 [CEF macOS arm64 minimal SDK](https://cef-builds.spotifycdn.com/index.html) 并校验固定 SHA-256。构建产物、本地签名的应用和测试输出都在 `target/chromium-lab/`。普通打开只需应用包，页面由内置回环 HTTP 服务提供，无需运行 Node、Chrome 或 agent-browser。

1. 在右侧的项目 A 输入一段中文，点击计数，向下滚动。
2. 切到项目 B，输入另一段文字，检查初始计数和滚动位置。再回到 A，确认原状态仍在。
3. 在工作台与网页之间切换输入焦点，试用输入法候选窗、文字拖选和触控板。拖动分隔线，双击可以恢复默认宽度。

## 三条验证路径

在桌面会话中运行以下命令。测试会短暂打开独立窗口，并向该窗口投递 AppKit 事件。运行期间请让测试控制这个窗口。

```sh
cd apps/desktop/experiments/chromium
node verify.mjs --native-only
node verify.mjs --cdp-only
node verify.mjs --capture
```

| 命令 | 验证内容 | 本机结果 |
| --- | --- | --- |
| `--native-only` | 宿主的 PATH 只含系统命令目录，禁用调试端口。等待两个页面都提交 React 表单，切换 A → B → A | 只挂载当前视图。五次从进程启动到两个表单就绪分别为 820、717、717、717、765 ms |
| `--cdp-only` | [直接调用 CDP](../../apps/desktop/experiments/chromium/cdp.mjs)，按无障碍树中的角色、名称定位控件，向两个目标并发发送输入和鼠标事件并分别截图 | A、B 收到各自的中文文字，计数分别是 1、2。全程没有使用 agent-browser |
| 默认或 `--capture` | [两个真实的 agent-browser CLI 会话](../../apps/desktop/experiments/chromium/verify.mjs)连接 CEF，按快照引用点击、填写、截图并检查焦点、切换和关闭 | 并发点击得到 1、2。B 关闭后，绑定 B 的请求返回 `tab_gone`，A 保持可操作 |

第三条路径要求 PATH 中的 agent-browser 支持 `--cdp` 和 `--pin-tab`，实测版本为 0.45.1。脚本使用临时 HOME 和独立套接字目录。三种模式分别写入 `target/chromium-lab/evidence/` 下的 `native.json`、`cdp.json` 和 `report.json`。两种自动化路径还会写入网页截图。可选的 `--capture` 使用 macOS 截取实验窗口，需要系统允许截屏。没有权限时去掉该参数即可。

本次测试使用 Tauri 2.13.1、Tao 0.38.0、CEF 156.0.35、Chromium 156.0.8078.149、Node.js 26.15.0。计时终点是原生宿主读到两个表单挂载后设置的页面标题，含轮询延迟。测量只覆盖本机调试构建和本地测试页，无法推算正式应用的可见首帧或网络加载速度。

## 页面、焦点与尺寸

| 项目 A 选中文字，计数为 1 | 窗口缩小后切到项目 B，后台填写的文字和计数 2 仍在 |
| --- | --- |
| ![左侧工作台和项目 A，右侧输入为中文a，计数 1](../images/chromium-lab-a.png) | ![缩小后的项目 B，右侧输入为后台预览 B，计数 2](../images/chromium-lab-b.png) |

- **左侧工作台由 WKWebView 渲染。**右侧通过 [CEF 的 parent_view](https://cef-builds.spotifycdn.com/docs/156.0/structcef__window__info__t-members.html) 创建 Alloy 模式的原生子视图。React 复用桌面端的 `usePaneWidth`，仅同步占位区域在窗口中的位置和大小。可见网页由 Chromium 直接绘制，不依赖截图流。
- **每页保留独立的浏览器实例和请求上下文。**两个页面使用相同主机、端口和不同路径。A 写入的根路径 Cookie 和 localStorage 在 B 均不可见。两个 CLI 会话先用 `--cdp <port> tab <targetId>` 选中已有页面，核对实际目标后对后续命令启用 `--pin-tab`。这个顺序在当前版本避免了首次连接时创建额外标签。
- **仅隐藏视图时，CDP 首次激活仍可能抢走键盘。**实验从窗口移除后台容器，保留其内部的 Chromium 实例。对可见页，工作台正在接收键盘输入时限制自动化发起的焦点变更。通过实际按键验证了首次连接 A 时仍可在工作台输入，首次连接后台 B 并填写后仍可在 A 输入。
- **中文输入、拖选和滚动均通过了事件测试。** AppKit 的 `NSTextInputClient` 收到标记文本和提交文本，网页依次收到组字开始、更新和结束事件。拖选得到完整中文字符串，滚动后 A 保留位置，B 不动。事件由程序投递，真实输入法候选窗和触控板惯性仍需人工体验。
- **后台页面可能延迟应用新尺寸。** 一次实测中，前台视口从 629 × 644 变为 529 × 644，再变为 529 × 524。后台页面在请求新帧前仍报告 529 × 644。请求后台截图后像素尺寸匹配新视口和屏幕倍率，切回后视口正确。自动化若依赖坐标，应先确认目标已完成布局。

## 进入正式应用前要解决的问题

1. **保留会话归属和接管机制。** 建议复用[现有 MCP 的规则](../cli-adapters/browser-mcp.md)，通过宿主按聊天绑定目标。可先用 [agent-browser 的 CDP 模式](https://agent-browser.dev/cdp-mode)复用快照引用和错误处理。纯 CDP 测试覆盖了基础动作，复杂页面的引用刷新、跨帧、等待策略和用户接管仍需单独验证。这次运行的是两个 CLI 会话，没有启动两个模型。
2. **限制调试端口的访问范围。** 正常启动不开放 CDP，只有同时传入 `--verify --cdp` 时才使用临时调试端口。两个目标共享一个调试端点，持有端点的客户端可以枚举其他页面。`--pin-tab` 防止意外改投其他页面，权限仍要由宿主校验。生产环境需要限制调试入口，并确定何时共享登录态。实验使用临时配置和模拟钥匙串，不能验证重启后的真实登录状态。
3. **验证宿主兼容性和空闲能耗。** [原生桥接代码](../../apps/desktop/src-tauri/chromium/runtime.hpp)依赖当前版本的 `TaoApp`、`TaoWindow` 和 AppKit 事件分发。仅靠调度通知时曾遇到空白页。现参考 [CEF 外部消息循环示例](https://github.com/chromiumembedded/cef/blob/ee5e2fa6b9f1e76853dbb0e88f866bbbca58ee78/tests/shared/browser/main_message_loop_external_pump.cc)保留 30 Hz 定时兜底，并在关闭后继续处理十轮清理任务。还需验证空闲能耗、多窗口、浮层遮挡、无障碍和版本升级。
4. **评估包体和分发流程。** 本机 CEF 框架占用约 331 MiB，实验应用约 359 MiB，已通过本地 ad hoc 签名校验。个别启动日志提示辅助进程无法取得 Resources 目录的沙箱扩展，测试页仍正常工作。正式签名、公证、安全更新、其他平台以及长期多标签资源占用都未验证。
