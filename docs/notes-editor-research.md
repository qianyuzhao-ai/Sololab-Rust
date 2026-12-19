# SoloLab 笔记编辑器调研

2026-12-20 · 桌面端采用 BlockNote 0.58.0。见[第三轮集成结果](#第三轮--桌面工作台和独立-sqlite-库)及[笔记系统使用说明](./notes.md)。前两轮保留选型时的判断和测量环境。

## 第一轮 · 隔离选型

2026-12-19 在独立目录运行各候选编辑器，当时桌面应用尚未接入。

**建议先用 BlockNote Core + React 做交互原型，保留直接使用 Tiptap 的方案。** 最主要的理由是完整块操作和 Agent 按 ID 修改都是核心需求。BlockNote 已经提供块树、手柄、菜单、块级变更事件，原型可以集中验证窄栏与中文输入。它的长文挂载成本在本轮测试中最高。如果替换菜单后仍需要大量改写块选择与拖拽，或者频繁打开长文造成明显等待，就用同一组用例复测 Tiptap，再决定是否切换。

先不锁定生产依赖、付费扩展或永久存储格式。三款编辑器都能保留块 ID，也都无法单靠文本替换解决同一块的并发编辑。

## 候选比较

| 候选与本轮版本 | 能直接利用的能力 | SoloLab 仍需承担的工作 |
| --- | --- | --- |
| BlockNote 0.58.0 | [块树与 ID](https://www.blocknotejs.org/docs/foundations/document-structure)、[按块操作](https://www.blocknotejs.org/docs/foundations/manipulating-content)、[变更事件](https://www.blocknotejs.org/docs/reference/editor/events)、[侧边手柄](https://www.blocknotejs.org/docs/react/components/side-menu)和[命令菜单](https://www.blocknotejs.org/docs/react/components/suggestion-menus)。 | 适配现有 UI，验证跨层级多选、框选、拖拽和键盘移动。定义标签、引用与任务字段，控制长文挂载成本。 |
| Tiptap 3.35.3 | [UniqueID](https://tiptap.dev/docs/editor/extensions/functionality/uniqueid) 可以给指定节点分配标识。[Drag Handle](https://tiptap.dev/docs/editor/extensions/functionality/drag-handle) 支持嵌套定位。[命令链](https://tiptap.dev/docs/editor/api/commands)可以合并为一次事务。 | 选择哪些节点对应业务块，定义列表项与正文的关系，组合插入菜单、连续块选择、拖放和变更提取。可对节点结构做更细控制。 |
| Lexical 0.54.0 | [BlockIdExtension](https://lexical.dev/docs/api/modules/lexical_extension/BlockIdExtension) 能保存并查找块 ID。[NodeState](https://lexical.dev/docs/concepts/node-state) 可序列化自定义状态。 | [运行时 NodeKey](https://lexical.dev/docs/concepts/key-management) 不持久化。BlockIdExtension 在[此版本源码](https://github.com/meta/lexical/blob/v0.54.0/packages/lexical-extension/src/BlockIdExtension.ts)中仍标为实验性。需要组装块交互，并单独设计外部更新与[历史记录](https://lexical.dev/docs/concepts/history)的关系。 |

BlockNote [基于 Tiptap 和 ProseMirror](https://www.blocknotejs.org/)。直接用 Tiptap 可以少一层块结构，也会接手这层的交互工作。两者存在共同的底层输入路径，换到 Tiptap 未必能消除 WebKit 组字问题。Lexical 值得保留为不同底层实现的对照，当前还没有充分理由为它额外实现整套块交互。

### 许可和依赖边界

- [BlockNote 许可说明](https://www.blocknotejs.org/pricing)将核心的 MPL-2.0 和 XL 的 GPL-3.0 或商业许可分开。多栏、官方 AI 集成和部分导出器属于 XL。首轮原型只使用核心和 React 绑定，Agent 调用走 SoloLab 的工具接口。若将来需要 XL 或改动上游源文件，发布前单独核对分发条件。
- [Tiptap 开源仓库](https://github.com/ueberdosis/tiptap/blob/main/LICENSE.md)和 [Lexical](https://github.com/meta/lexical/blob/main/LICENSE) 使用 MIT 许可。Tiptap 的[官方 Notion 式模板](https://tiptap.dev/docs/ui-components/templates/notion-like-editor)另有生产使用条件。下文只测开源组件。
- [桌面端](../apps/desktop/package.json)使用 React 19 与 Vite。[BlockNote 自定义 UI 示例](https://www.blocknotejs.org/examples/ui-components/custom-ui)允许用 `BlockNoteViewRaw` 替换默认菜单。建议沿用 [SoloLab 设计系统](../DESIGN.md)和 `@sololab/ui`，把编辑器作为独立模块按需加载。先验证替换成本，再选择 UI 绑定。

## 实测结果

### 中文输入期间，外部修改能否安全落到文档里

[Tauri 在 macOS 上使用系统 WKWebView](https://v2.tauri.app/reference/webview-versions/)。使用独立 WKWebView，调用原生 `NSTextInputClient.setMarkedText` 输入尚未确认的 `pin`，在光标位于「第0段｜记录」时模拟外部更新，再用 `insertText` 确认「拼」。用例检查实际发生了组字开始和结束事件。三款编辑器各运行三种情况，结果一致。

| 外部操作 | 观察到的正文 | 结论 |
| --- | --- | --- |
| 把第三段替换为「外部修改」 | 第一段为「第0段拼记录…」，第三段已更新 | 在这个用例中，不同块可同时保留。 |
| 强行替换正在组字的第一段 | 第一段变为「外部修改拼」 | 整段替换打断了原输入位置。三款都重现。 |
| 暂缓同段写入，确认输入后比对原文 | 第一段为「第0段拼记录…」，检测到冲突 | 过期写入未执行，用户输入保留。 |

**建议在编辑器和存储两端各做一次检查。** 编辑器记录正在组字或还有本地草稿的块，暂缓会影响该块的替换、删除和祖先移动。等待组字结束且最终文本已进入编辑器状态，再校验版本。存储端用事务核对预期版本，冲突时保留草稿并返回最新内容供重新编辑。只监听 `compositionend` 或仅比较字符串都不足以处理完整协作。

这里用原文比较模拟版本检查，尚未连接 SQLite、MCP 或真实模型。原生接口模拟也不能覆盖真实拼音候选窗、选词键、听写、取消组字和切换窗口，仍需在实际桌面端验证。

### 局部修改、撤销和重开

1. **用户改 A，Agent 改 B，用户按一次撤销。** BlockNote 与 Tiptap 使用 ProseMirror 的 [`addToHistory: false`](https://github.com/ProseMirror/prosemirror-history/blob/master/src/history.ts) 标记外部事务，A 恢复而 B 保留。Lexical 使用 `HistoryExtension` 和自定义 `agent` 标签，先撤销了 B。自定义来源标签本身未隔离历史。本轮未实现 Lexical 的自定义历史策略。
2. **一次改标题和嵌套待办。** BlockNote 的一次 `transact` 产生一组变更，只有 `title` 和 `task` 两个更新。光标保留在 `other`。表格、代码块和粗体内容经 JSON 重建仍一致。两个变更来源均为 `local`，应用必须另外记录操作者与请求 ID。
3. **修改中间段后重建。** 所有规模、所有候选均逐段比对原 ID、正文和顺序。每次只改动目标段，序列化再创建编辑器后校验通过。该测试使用显式初始 ID，未覆盖跨页复制产生的冲突。
4. **补充抽查。** 在 Playwright WebKit 27.2 和 Chromium 161，三者在段中插入中文和表情后按 Enter 拆段，前段保留原 ID，后段得到新 ID。按 Backspace 合并后原 ID 仍在。另用 React 19.3.1 挂载 BlockNote，关闭默认菜单，更新相邻段后可在原段继续输入。这两项独立抽查未包含在下方原生脚本中。

用户撤销输入和用户要求「恢复 Agent 上一次修改」需要分开。后者应按请求找回受影响块的旧值，并先核对这些块是否已有后续编辑。整页回滚可能误删用户后续补充的内容。

### 长文档

Apple M3 Max，macOS 27.3，独立 WKWebView，视图宽 480 px，正文宽 460 px。使用生产模式打包的编辑器核心和同一组短中文段落。每个规模轮换三次编辑器顺序。挂载计时从构造编辑器到读取布局，另行检查末段已渲染。每轮按 ID 替换中间段 12 次，跳过前两次，合并 30 次计时。序列化单独测量取得原生 JSON 并调用 `JSON.stringify` 的耗时。

| 编辑器 | 挂载 100 段 | 挂载 1,000 段 | 挂载 5,000 段 | 5,000 段局部更新中位数 / P95 | 5,000 段整页序列化中位数 |
| --- | ---: | ---: | ---: | ---: | ---: |
| BlockNote | 7 ms | 25 ms | 157 ms | 3 / 3 ms | 3 ms |
| Tiptap | 3 ms | 8 ms | 33 ms | 1 / 2 ms | 1 ms |
| Lexical | 3 ms | 12 ms | 52 ms | 2 / 2 ms | 3 ms |

表中挂载值为三次的中位数。P95 取 30 个样本升序排列的第 29 个。短任务受毫秒计时精度影响。测量使用连续事件循环任务，更新包含强制读取布局，未等待实际绘制。后台调度会影响数字，另一次使用定时器间隔的离屏测试中，5,000 段的更新中位数分别达到 16、9、9 ms。不能将表中数值当成键入到屏幕显示的延时。

三种配置的功能量和查找方式有差别。BlockNote 用 `updateBlock`，Tiptap 用 StarterKit、UniqueID 和顶层扫描，Lexical 用 RichText、History 和 BlockId 扩展。未加载完整菜单、React 页面、图片、第三方代码高亮、SQLite 或进程通信。这个结果适合比较原型起点，不能给完整产品排性能名次。应避免每次输入都重建编辑器、序列化全页再跨进程传输。

## 第二轮 · BlockNote 交互原型

[原型与运行方法](../apps/desktop/proto/notes/README.md)使用 BlockNote Core、React 和 Ariakit 0.58.0。独立空间和工作台保留同一编辑器实例。导航、表单、提示、标签与按钮使用 SoloLab 控件，块手柄和浮层暂用上游实现。桌面生产依赖保持原样。

[独立笔记空间 · 浅色](./images/notes-workspace.png) · [Agent 记忆与子页 · 深色](./images/notes-pages.png) · [工作台右栏 · 深色](./images/notes-collaboration.png)

- 顶层页和子页共用一种数据结构。页面用 `parentId` 指向上级，顶层为 `null`。正文下的子页列表和左栏读取同一关系，正文中的 `[[` 链接独立维护。已在两种浏览器验证父页可编辑、连续嵌套、整支移动、禁止循环与刷新恢复。
- 在 Chromium 和 WebKit 中把右栏缩到 320 px，拖动第一段到后面，检查块 ID 集合不变，再撤销并确认顺序恢复。切换布局后可以接着编辑。
- 工作台直接在普通消息里用 `@` 选笔记。行内引用保存页面 ID，选中后改名、切换右栏或继续引用其他笔记，都能定位到原页。提交时等 SQLite 保存完成，再按修订号解析已引用的页面。本地 Agent 可以用[读取命令](../apps/desktop/proto/notes/README.md#本地-agent-读取)获取消息和正文，浏览器中不显示整篇正文副本。
- 在 macOS WKWebView 中用原生文本输入接口验证了中文检索。在 `@` 后输入尚未确认的 `xue`，候选列表暂时收起。确认「学」后，首项为「学习笔记」，对话中没有新消息。
- 用自定义行内节点保存目标页 ID。输入 `[[` 新建链接，点击可进入目标页并沿反向链接返回。任务中心直接更新原块的完成状态。快速捕获验证了今日笔记不存在和正在编辑两种情况。
- 默认待办框在无障碍扫描中缺少名称且点击目标偏小。原型在创建块节点时关联任务文字，并扩大点击区域。独立空间和窄栏首屏的 axe 扫描通过。
- 在单独的 macOS WKWebView 中加载原型，用原生文本输入接口输入 `pin` 并提交「拼」。隐藏窗口下用 `requestAnimationFrame` 触发保存时，界面已更新，SQLite 修订号仍为 0。改为在组字结束后的下一次事件循环读取编辑器，复测修订号变为 1，库中只写入了最终汉字。仍需人工测试真实输入法候选窗。
- 本轮验证覆盖本机 Agent 读取接口。当前 SQLite 以整库快照保存，尚未连接正式会话模型，也没有验证生产宿主中的多 Agent 并发、离屏写入、长期存储或恢复。

**阶段判断**　保留 BlockNote 作为首选。窄栏拖拽、块标识和局部写入可行。进入生产集成前，优先验证宿主离屏修改能否与中文输入、撤销历史和持久化保持一致。单纯切换编辑器仍需解决这些问题。

## 第三轮 · 桌面工作台和独立 SQLite 库

[桌面笔记组件](../apps/desktop/src/views/notes/)采用 BlockNote Core、React 和 Ariakit 0.58.0，打开时按需加载。导航和表单沿用 SoloLab 控件，块编辑和浮层使用编辑器绑定。普通消息仍使用原有 Tiptap 编辑器，只在消息中新增按页面 ID 引用的行内节点。两张截图使用临时 SQLite 和示例会话生成，未接触真实笔记或向外部服务发送消息。

[浅色独立空间](./images/notes-desktop.png) · [深色工作台和右栏](./images/notes-inspector.png)

- **编辑器生命周期**　固定 React Portal 的挂载节点，在独立空间和右栏之间移动外层元素。浏览器在重新挂载容器时会重置滚动距离，因此切换前记录首个可见块及其相对位置。对 55 段长文测试了两个方向的切换，Chromium 和 WebKit 都保持原段落，测得偏移变化小于 2 px。另验证了编辑器 DOM 身份、320 px 右栏、撤销与重做、层级折叠、跳转和重新载入。当前只维持一个活动笔记编辑器。
- **原生中文输入**　在 macOS WKWebView 的 `NSTextInputClient` 中先设置 `du shu`，停留超过自动保存间隔，再确认「读书」。切换到任务中心再返回，SQLite 读回「读书」。在消息里输入 `@`，设置尚未确认的 `xue`，候选收起，提交「学」后「学习笔记」恢复为首项。测试走原生组字接口，未覆盖所有第三方输入法的候选窗。
- **数据与索引**　[存储层](../crates/sololab-storage/src/notes/)按页和块保存原生结构，更新位置、搜索文本、待办完成时间和引用关系。任务勾选、图片粘贴、在线备份与空目录恢复均有测试。远程链接只保存 URL。
- **协作**　[笔记 MCP](./cli-adapters/notes-mcp.md)不依赖 WebView 或活动工作区。独立 stdio 进程验证四个工具。另用本地 ACP 测试进程验证普通会话收到选中页的文字，没有同名页和子页的正文。外部 CLI 对 MCP 的行为仍取决于对应适配器。
- **并发**　同一页按版本提交。能按稳定 ID 判断为互不重叠的修改会自动合并，冲突时对照草稿和已保存版本。外部更新会重新挂载编辑器，清空当前页面的本地撤销栈。后续可评估保留选区和局部历史的代价。

复跑 `pnpm test:web`、`pnpm test:rust` 和 `pnpm test:a11y`。只验证笔记浏览器用例也可在仓库根目录运行以下命令。

```sh
node --test --test-name-pattern 'long notes restore|a deleted @ note|parallel revisions|notebook checklists|global notes keep|inline @ notes' apps/desktop/tests/browser/menus.test.mjs
```

## 持续验证的场景

| 场景 | 推荐做法与通过条件 |
| --- | --- |
| 窄栏与独立空间 | 按[现有右栏尺寸](../apps/desktop/src/views/usePaneWidth.tsx)在 320 px、468 px 和宽屏验证手柄、菜单、表格、中文选词与多块拖放。跨边缘拖动不能误投到对话区。切换入口保留未保存内容与阅读位置。独立空间没有 Agent 面板。 |
| 离屏读写 | 会话注入和请求去重可参考[画布 MCP](./cli-adapters/canvas-mcp.md)。笔记工具应按全局页和块 ID 寻址。关闭右栏后仍可读写，切换项目不能改变已发出请求的写入目标。避免要求常驻一个隐藏编辑器才能写入今日笔记。 |
| SQLite 与编辑器边界 | 用带格式版本的块数据保留原生结构，页和块的标识、父子次序与修订号应可独立访问。[BlockNote 的原生 JSON](https://www.blocknotejs.org/docs/foundations/supported-formats)适合无损往返。给 Rust 和 TypeScript 共用同一组 JSON 样本，检查未识别的块能否原样保留，禁止有损 Markdown 往返。 |
| 同一份事实 | 任务中心、双向链接和标签读取同一批原块。快速捕获和 Agent 写入按请求去重。先验证更新嵌套任务、原块移动、重命名、拆分、合并和删除后的索引一致性。 |
| 恢复 | [SQLite Online Backup API](https://www.sqlite.org/backup.html)可作为数据库快照候选。外部附件需单独纳入清单和备份。还原到空目录，验证正文、附件、引用、任务与记忆可读。 |
| 真实协作 | 让用户和两个 Agent 同时修改不同块及同一块。验证过期写入不会覆盖草稿，撤销人的修改不回滚其他人，恢复某批 Agent 修改时能识别后续冲突。 |

### 何时重新评估选型

用同一篇包含列表、任务、表格、图片和代码的学习笔记，验证真实中文输入、原生块操作、重开和离屏更新。若 BlockNote 能用公开接口满足这些条件，保留首选。若主要障碍来自其块结构或 UI 接管成本，转向 Tiptap 比对。若问题由两者共有的输入层引起，再重点复测 Lexical。

## 复跑原生实验

从仓库根目录在 macOS 的 zsh 或 bash 中执行。需要 Swift 6、macOS SDK、Node.js 24 或更高版本及 npm。下列命令只在新临时目录安装依赖。固定直接依赖，传递依赖由当时的 npm 注册表解析。脚本位于[实验目录](./experiments/notes-editor/)，输入数据均为合成文本。

```sh
(
set -e
work=$(mktemp -d)
cp docs/experiments/notes-editor/{probe.mjs,index.html,webview.swift} "$work/"
cd "$work"
printf '%s\n' "$work"
echo '{"private":true,"type":"module"}' > package.json
npm install --ignore-scripts --no-fund --no-audit --save-exact \
  @blocknote/core@0.58.0 esbuild@0.25.12 \
  @tiptap/core@3.35.3 @tiptap/starter-kit@3.35.3 @tiptap/extension-unique-id@3.35.3 \
  lexical@0.54.0 @lexical/extension@0.54.0 @lexical/rich-text@0.54.0 @lexical/history@0.54.0
node_modules/.bin/esbuild probe.mjs --bundle --minify --conditions=production \
  --define:process.env.NODE_ENV='"production"' --outfile=probe.js
swiftc -swift-version 6 webview.swift -o webview
./webview --edits
./webview --input
./webview > timings.jsonl
node --input-type=module <<'JS'
import { readFileSync } from "node:fs";
const rows = readFileSync("timings.jsonl", "utf8").trim().split("\n").map(line => JSON.parse(line));
const median = values => {
  values.sort((a, b) => a - b);
  const i = Math.floor(values.length / 2);
  return values.length % 2 ? values[i] : (values[i - 1] + values[i]) / 2;
};
for (const [key, group] of Object.entries(Object.groupBy(rows, row => row.name + "/" + row.n))) {
  const edits = group.flatMap(row => row.edits);
  const saves = group.flatMap(row => row.saves);
  if (group.length !== 3 || edits.length !== 30 || saves.length !== 30) throw Error(key);
  const editMedian = median(edits);
  console.log(key, median(group.map(row => row.mountMs)), editMedian, edits[28], median(saves));
}
JS
)
```

`--edits` 报告撤销结果、嵌套更新及光标位置。`--input` 输出三种组字场景的结果，其中 `same` 用来观察未做保护的行为。默认运行性能测试并在初始化、定点更新或重载校验失败时退出。最后九行按候选和段落数列出挂载中位数、更新中位数、更新 P95 和序列化中位数，单位为毫秒。临时目录路径会在安装前打印。
