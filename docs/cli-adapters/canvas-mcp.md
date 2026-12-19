# SoloLab 画布 MCP

macOS 桌面宿主在真实 ACP 会话的 `session/new` 与 `session/load` 中提供名为 `sololab-canvas` 的 stdio 服务。适配器需要支持 [ACP 传入的 mcpServers](https://agentclientprotocol.com/protocol/session-setup)。服务由桌面应用自身以 `--canvas-mcp` 模式启动，按 [MCP stdio 传输](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) 每行处理一条 JSON-RPC 消息。不需要额外安装，也不写入用户的全局 MCP 配置。

## 使用

1. 更新后启动桌面应用，新建对话或重新连接历史会话。打开右侧工作台的「画布」标签页。
2. 在本次对话中要求 Agent 调用 `canvas_list`，再用 `frame_create` 并排生成多个单文件 HTML 方案。新建画板在总览中显示静态首屏。单击画板选中，双击可信画板或选中后按 Enter 进入交互。按 Esc 停止播放并保留选区。
3. 修改画板前先用 `frame_read` 获取当前 HTML 和版本，再用 `frame_update` 提交完整的 HTML。画布工具只更改画布数据，不应用补丁到项目源码。

用户也可以直接[绘制流程、标注页面、粘贴或导入 HTML](../design-canvas.md)。新建的 HTML 画板会排在已有内容右侧。手动导入和旧版存档中的页面默认静态预览。仅在确认内容可信后启用脚本或播放。MCP 更新画板会沿用已有设置。

画布 MCP 只处理 HTML 画板。工具摘要不返回绘图对象。用户可将选中草图的几何数据和文字插入草稿，确认后再发送。绘图箭头可以吸附到画板，播放时的跳转须另行配置 `links`。

所有项目和无项目会话共用本机个人画布库。仅当前可写会话的活跃对话轮次可以访问正在显示的画布。工作区 ID 用于核对会话身份，不参与画布选择或存储。用户从左上角的「画布列表」切换画布，工具无法枚举或切换个人画布。切换标签页、关闭右栏或切换到其他会话后，原会话的请求会失败。绘图手势、文字编辑、播放、管理画布列表或编辑 HTML 期间，以及无法可靠保存时，暂停接受新写入。不要将含有凭据的页面交给 Agent。

## 工具约定

| 工具 | 参数 | 返回或行为 |
| --- | --- | --- |
| `canvas_list` | 空对象 | 当前版本、当前画布信息、HTML 画板摘要、单选画板 ID |
| `frame_read` | `frameId` | 返回 HTML 源码、画板信息和当前版本 |
| `frame_create` | `requestId`、`pages` 数组 | 可传 expectedRevision。每次追加 1–8 个画板，逐项给出 name、html，可选 width、height。默认为 390 × 844 |
| `frame_update` | `requestId`、`frameId`、`expectedRevision` 和要修改的字段 | 支持 name、html、width、height、route、links、duplicate、state |

### HTML 画板

示例请求参数见下方。修改前须用实际返回的 ID 和版本替换示例值。

```json
{
  "requestId": "edit-02",
  "frameId": "frame-id",
  "expectedRevision": "revision-from-canvas-list",
  "html": "<main><button style='border-radius:12px;padding:8px 16px'>继续</button></main>"
}
```

- 每个写操作使用新的 requestId。网络或进程重试应复用完全相同的请求。当前画布实例最多缓存 16 条成功写入，按会话与请求 ID 区分。重新打开、超出缓存或结果不确定时先检查画布，再决定是否追加。
- 编辑草图或画板、工具写入、撤销和重做都会换发画布版本。发生冲突时重新读取，保留用户的新修改。选区变化后必须重新核对目标。所有写入仅影响画布本地副本。
- 单条 stdio 消息上限 2 MiB，HTML 字符串限制 524288 个 UTF-16 代码单元，画板宽高 100–4096。大批次请拆分。仅使用可信的 Agent 和页面。自动预览与播放使用相同的隔离 iframe，不授予同源权限，不加载外部脚本。
- 每个会话独立创建私有 Unix socket 目录和临时密钥，适配器从 ACP 配置接收，关闭会话后释放。MCP 不开放项目文件、终端、播放或任意脚本执行工具。模型预览、历史预读和只读回放不提供可写通道。
- 浏览器开发预览可以本地绘图、添加和编辑 HTML。调用画布 MCP 需要桌面宿主和支持该服务的会话。

### 多画布、状态和原型跳转

`canvas_list` 的 `canvas` 返回当前画布的 id、name 和 tokens。页面可用 `var(--brand)` 等 CSS 变量引用设计值。每次写入前核对画布，尤其是批量创建时，建议把最新 revision 作为 `frame_create.expectedRevision` 传入。省略时会追加到请求到达时可见的画布。

`frame_update` 支持以下互斥操作，可同时传入名称、尺寸和起始路由。

- `duplicate: true` 生成独立副本。
- `state: "share"` 生成共享状态。沿用原页面的 HTML 源码，不能同时传 html。默认没有连线。具有同一 shareId 的画板会一起响应源码和样式修改。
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
