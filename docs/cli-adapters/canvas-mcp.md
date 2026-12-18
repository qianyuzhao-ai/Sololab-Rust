# SoloLab 画布 MCP

macOS 桌面宿主在真实 ACP 会话的 `session/new` 与 `session/load` 中提供名为 `sololab-canvas` 的 stdio 服务。适配器需要支持 [ACP 传入的 mcpServers](https://agentclientprotocol.com/protocol/session-setup)。服务由桌面应用自身以 `--canvas-mcp` 模式启动，按 [MCP stdio 传输](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) 每行处理一条 JSON-RPC 消息。不需要额外安装，也不写入用户的全局 MCP 配置。

## 使用

1. 更新后启动桌面应用，新建对话或重新连接历史会话。打开右侧工作台的「画布」标签页。
2. 在本次对话中要求 Agent 调用 `canvas_list`，再用 `frame_create` 并排生成多个单文件 HTML 方案。新建的 MCP 画板在总览中自动运行内嵌脚本，点击和拖动仍由画布处理。「播放」会聚焦画板、重新加载并开启页面交互，「停止」会重置页面。
3. 点击「设计」，选中一个静态元素。可以在对话中指定「用 element_update 将选中按钮的圆角改为 12px，保留其他属性」。在画板属性栏点击引用按钮也能准备草稿。
4. 画布的撤销、重做对工具和手动操作都有效。新建多版只需撤销一次。

旧画板没有记录来源，和手动导入的页面一样，默认静态预览。确认提示涉及的画板都可信后，点击「信任并预览全部」，选择会随画板保存。也可以在「编辑画板」里逐个设置「在画布预览时运行内嵌脚本」。更新画板会沿用原设置。「设计」仍只编辑静态 HTML 图层，建议让 Agent 将首屏写成 HTML 和 CSS，交互再用 JS 实现。

仅当前可写会话的活跃对话轮次可以访问当前项目下正在显示的画布。无项目会话使用独立画布空间。切换标签页、关闭右栏或切换到其他会话后，原会话的请求会失败。播放、打开源码弹窗、正在编辑输入框或无法可靠保存时，暂停接受新写入。不要将含有凭据的页面交给 Agent。

## 工具约定

| 工具 | 参数 | 返回或行为 |
| --- | --- | --- |
| `canvas_list` | 空对象 | 当前版本、画布信息、画板摘要、选中画板 ID 及设计模式选区，含标签、位置、计算样式 |
| `frame_read` | `frameId` | HTML 画板返回源码，React 画板返回组件引用、Props 和主题。均包含画布版本 |
| `frame_create` | `requestId`、`pages` 数组 | 可传 expectedRevision。每次追加 1–8 个画板，逐项给出 name、html，可选 width、height。默认为 390 × 844 |
| `frame_update` | `requestId`、`frameId`、`expectedRevision` 和要修改的字段 | 支持 route、links、duplicate、state。React 画板另支持 props、theme，不能传 html |
| `element_update` | `requestId`、`frameId`、`expectedRevision`、`elementId`、`styles` | React 图层还需 documentId，共用 JSX 需 shared=true。只修改仍被选中的元素。属性名取自 selectedElement.computed，值是带单位的 CSS 字符串，空字符串清除内联声明 |

### React 画板

先在桌面端右侧「画布」中手动导入可信项目的组件，详见[试用步骤](../design-canvas-plan.md#在本仓库试用)。`canvas_list` 用 `kind: "react"` 标记组件画板。先用 `frame_read` 取得 `source`、`props`、`theme` 和版本，再调用 `frame_update`。新传入的 `props` 是完整替换的 JSON 对象，需保留仍然需要的字段。`theme` 接受 `light` 或 `dark`。设置 `duplicate: true` 会并排创建新画板并选中，原画板保持不变。

在「设计」中选择 React 图层后，`canvas_list` 的 `selectedElement` 包含 `kind: "react"`、`readOnly`、文档标识 `documentId`、运行实例 `instance`、标签、简短文本和计算样式。可定位的节点另有 `source`，包含 `file`、`line`、`column`、`occurrence` 和 `count`。行列和序号从 1 开始。同一处 JSX 可以生成多个元素，实例序号随渲染顺序变化，重建或改 Props 后应重新读取。未定位的元素返回 `source: null`。图层文本来自预览内容，只作参考。

MCP 不提供本机编译工具，不接受组件路径或构建产物。对 `readOnly: false` 的 React 图层可调用 `element_update`。同时传入最新的 `documentId` 和实例 ID，若 `source.count > 1`，需明确传 `shared: true` 才会更新所有共用该处 JSX 的实例。只生成画板草稿，必须在界面审查确认后才可同步至项目。要从磁盘重新加载源码，在画板的「Props」内点击「重新构建」，或在设计视图手动开启「自动刷新」。

### HTML 画板

示例请求参数见下方。修改前须用实际返回的 ID 和版本替换示例值。

```json
{
  "requestId": "edit-02",
  "frameId": "frame-id",
  "elementId": 2,
  "expectedRevision": "revision-from-canvas-list",
  "styles": { "border-radius": "12px", "padding": "8px 16px" }
}
```

- 每个写操作使用新的 requestId。网络或进程重试应复用完全相同的请求。当前画布实例最多缓存 16 条成功写入，按会话与请求 ID 区分。重新打开、超出缓存或结果不确定时先检查画布，再决定是否追加。
- 手动编辑、工具写入、撤销和重做都会换发画布版本。发生冲突时重新读取，保留用户的新修改。选区变化后必须重新核对目标。所有写入仅影响画布本地副本。
- 单条 stdio 消息上限 2 MiB，HTML 字符串限制 524288 个 UTF-16 代码单元，画板宽高 100–4096。大批次请拆分。仅使用可信的 Agent 和页面。自动预览与播放使用相同的隔离 iframe，不授予同源权限，不加载外部脚本。
- 每个会话独立创建私有 Unix socket 目录和临时密钥，适配器从 ACP 配置接收，关闭会话后释放。MCP 不开放项目文件、终端、播放或任意脚本执行工具。模型预览、历史预读和只读回放不提供可写通道。
- 浏览器开发预览没有原生宿主。若 CLI 未加载会话级 MCP，仍可要求 Agent 回复独立 HTML 代码块，并在右侧手动导入。

### 多画布、状态和原型跳转

`canvas_list` 的 `canvas` 返回当前画布的 id、name 和 tokens。页面可用 `var(--brand)` 等 CSS 变量引用设计值。每次写入前核对画布，尤其是批量创建时，建议把最新 revision 作为 `frame_create.expectedRevision` 传入。省略时会追加到请求到达时可见的画布。

`frame_update` 支持以下互斥操作，名称、尺寸、路由和 React 参数可同时传入。

- `duplicate: true` 生成独立副本。
- `state: "share"` 生成共享状态。沿用原页面的源码和样式草稿，不能同时传 html。默认没有连线。具有同一 shareId 的画板会一起响应源码和样式修改。
- `state: "fork"` 将当前状态从共享组中分离，后续修改仅影响该画板。

`route` 指定起始哈希，空字符串清除。传入 `links` 时会替换当前画板的全部连线，空数组清除，最多 48 条。播放中按数组顺序匹配第一条。trigger 可用 click、submit 或 hash，前两者的 selector 是 CSS 选择器，后者是目标哈希。transition 可用 instant、fade 或 slide。目标必须是当前画布的另一个画板。

```json
{
  "requestId": "connect-01",
  "frameId": "source-id",
  "expectedRevision": "revision-from-canvas-list",
  "route": "#/start",
  "links": [
    { "trigger": "click", "selector": "#next", "target": "target-id", "transition": "slide" }
  ]
}
```
