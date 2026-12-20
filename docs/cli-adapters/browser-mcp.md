# 内置浏览器与 CLI

桌面端在 macOS 等 Unix 平台的可写会话中提供 `sololab-browser`。打开或恢复会话时，宿主通过 ACP 的 `session/new` 或 `session/load` 传入 stdio MCP 服务。模型预览、历史预读和只读回放不启用浏览器操作。升级后请重新连接已有 CLI 会话。

下文介绍常规版的 agent-browser 引擎。[原生 Chromium 试用包](../experiments/chromium-workbench.md)沿用相同的 13 个 MCP 工具，直接操作工作台中的页面。原生模式下，Agent 只看得到当前聊天的标签，控制台和网络诊断仅覆盖绑定的标签。

## 从对话使用浏览器

安装好 `agent-browser` 和 Chrome 后，可以请 Agent 打开网页、填写普通表单或排查页面错误。当前对话首次打开网页时会使用自己的标签页。如果当前页是未绑定的空白页，可以直接复用。对话也能通过 `browser_tabs` 选择一个尚未绑定的现有标签页。

右侧工作台会跟随当前对话的打开、交互、标签页变更和接管请求。关闭侧栏后，本轮不会反复弹出。查询状态和读取快照不抢焦点。调试抽屉的操作流保留最近 32 个 MCP 操作的工具名、对话、标签、阶段、时间和耗时，另有浏览器自身的命令流。

**需要登录或验证时**，点击工具栏的“接管浏览器”，或者让 Agent 调用 `browser_handoff`。完成后点击“交还控制权”。

- 接管作用于当前工作区的共享浏览器。宿主阻止新的自动操作，等待正在执行的操作结束，用户仍可操作网页。独立隔离会话单独运行。
- Agent 请求接管时，侧栏显示原因，可以停止该任务。40 秒内交还会让该调用重新获取绑定页的快照。超时或任务取消后仍由用户控制，交还后需要告知 Agent 继续。
- 接管期间排队的操作会作废。恢复后应重新读取快照，确认再执行，避免重复点击和提交。

**向对话添加网页上下文时**，在右侧选中已连接的网页，然后在消息框输入 `@` 并选择一项。仅输入名称不会读取页面。确认预览后内容会加入当前草稿，发送前可以移除。

| 入口 | 预览内容 |
| --- | --- |
| 选中元素 | 在页面上点选，或读取网页中已聚焦的元素。包含选择器、精简 HTML、标签、位置和计算样式，局部截图默认关闭。按 Esc 退出点选。 |
| 当前网页 | 当前页面的无障碍树，沿用调试抽屉的“仅可交互元素”选项。 |
| 浏览器截图 | 可见区域截图。按住 Shift 点击工具栏的截图按钮可截取整页。 |
| 控制台错误 | 最近的错误、警告和未捕获异常。也可从 Console 抽屉引用全部级别的近期日志。 |
| 失败的网络请求 | HTTP 错误和连接失败摘要。Network 抽屉也支持按网址过滤后引用。 |

页面、标签或对话切换后，过期的抓取结果会被丢弃。元素点选由用户触发，使用固定的页面查询脚本。关闭浏览器安全设置中的脚本执行权限后，点选不可用。表单字段和包含字段的容器不会附带局部截图或输入值。网页正文、截图和日志仍可能包含私密信息，请在添加前检查。

## CLI 接入

| CLI | 浏览器工具入口 |
| --- | --- |
| Codex、agy、Grok | 通过 ACP 的 `mcpServers` 发现服务。 |
| Pi | `pi-acp` 0.0.36 接收服务列表，但没有转交给 Pi。SoloLab 通过 `PI_ACP_PI_COMMAND` 为本次进程加载一个小型扩展，调用 Pi 的 `registerMcpServer` 注册同一服务。在 Pi 1.10.0 上验证了工具发现。 |
| 自定义 ACP 适配器 | 需要支持传入的 stdio MCP 服务。 |

Pi 兼容层仅在内置 Pi 会话中启用，保留用户自定义的 `PI_ACP_PI_COMMAND`。启动脚本和扩展保存在 SoloLab 的托管命令目录，会话配置经子进程环境传递，扩展读取后会清除该环境变量。不会修改用户或项目的 `mcp.json`。自定义启动器、缺少注册接口的 Pi 版本或禁用 MCP 时，仍可使用原有的 `agent-browser` 命令。

## 工具约定

| 工具 | 输入与结果 |
| --- | --- |
| `browser_status` | 安装、连接、接管状态和本对话的标签页。 |
| `browser_open` | `url` 仅接受无内嵌凭据的 HTTP(S) 网址。 |
| `browser_tabs` | `action` 可选 `list`、`new`、`switch`、`close`。新建可带 `url`，切换和关闭需给出 `tabId`。只能关闭本对话拥有的标签页，至少保留一页。 |
| `browser_snapshot` | `interactive` 可选。最多返回 48,000 个字符，并标记是否截断。 |
| `browser_click`、`browser_fill` | `selector` 为上次快照的引用或 CSS 选择器。填写时另传 `text`。登录凭据应由用户接管后输入。 |
| `browser_press`、`browser_scroll` | 分别传 `key` 和 `direction`，滚动可指定 1 到 5,000 像素的 `pixels`。 |
| `browser_wait` | 传入 `selector`，最多等待 8 秒。 |
| `browser_screenshot` | 以 MCP 图片内容返回可见区域的 PNG，限 5 MiB。 |
| `browser_console`、`browser_network` | 可设 `errorsOnly`。最多返回 30 条控制台日志和 10 条异常，或 40 条请求摘要。 |
| `browser_handoff` | 传入简短的 `reason`，等待用户交还浏览器。 |

### 范围和限制

- 每个服务通过桌面程序的 `--browser-mcp` 入口连接独立的本地 Unix socket，仅在对应对话有活动轮次时可调用。工具参数不接受工作区名、浏览器会话名、任意脚本或额外 CLI 选项。
- 同一工作区的对话共用浏览器配置、登录态和诊断缓冲区。宿主按稳定的 Chrome `targetId` 绑定标签页，并串行执行切换和操作。切换标签或交还控制权后，如果工具仍在使用旧的 `@e1` 等引用，宿主会返回新快照，让 Agent 重新选择元素。标签页消失后会提示重新选择，断开对话连接后释放绑定。旧版 `agent-browser` 若缺少 `targetId` 需升级。
- Console 和 Network 覆盖这个浏览器会话的**所有标签页**。请求摘要省略请求头、正文、查询参数和片段。日志会过滤常见敏感字段，无法保证识别全部私密数据。页面内容和日志均应作为外部数据处理。
- 托管的 `agent-browser` 命令沿用 `AGENT_BROWSER_SESSION` 共享工作区浏览器，接管期间拒绝启动新命令。直接运行的外部二进制、其他启动器和已经发出的操作不受该拦截保护。Shell 路径也没有 MCP 的对话级标签绑定。

## 验证

```sh
cargo test -p sololab-desktop --test browser_mcp
cargo test -p sololab-desktop --lib browser:: -- --include-ignored
cargo test -p sololab-env browser::
node --test apps/desktop/tests/browserReveal.test.mjs apps/desktop/tests/browser/browser-tools.test.mjs
```

第二条命令需要本机的 `agent-browser` 和 Chrome，使用临时会话和环回 HTTP 页面。前端交互测试使用 Chromium 与 WebKit，在 Tauri IPC 边界模拟宿主。
