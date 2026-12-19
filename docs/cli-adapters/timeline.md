# 正式对话时间线

采用单栏时间线。执行时让操作、解释、差异和待处理请求按发生顺序出现。双栏会压缩代码阅读宽度，焦点布局会在审批时隐藏上下文，因此正式界面只保留时间线。回复不显示提供方标志或模型名。输入器保留模型选择，侧栏保留会话来源。

## 两套适配，共用展示

[会话宿主](../../crates/sololab-acp/src/session.rs)根据启动会话时的 provider 协商能力和解析扩展。[SessionStage](../../apps/desktop/src/views/SessionStage.tsx)把活动会话的 provider 交给 [MessageStream](../../packages/ui/src/components/message/MessageStream.tsx)。[时间线适配器](../../packages/ui/src/components/message/adapters.ts)负责工具分类、正文保留和审查文案。自定义提供方走通用 ACP 规则。

| 决策 | Codex | agy |
| --- | --- | --- |
| 正文边界 | 接收可选的 phase 和 _meta.codex.phase。保留阶段答复，折叠进度说明。缺少标记时优先保留含标题、围栏代码或表格的正文，普通中间文字仍可展开 | 按消息 ID 和相邻关系合并增量。有最终答复时，对 step-N 的单行短进度说明做保守折叠，保留多行、链接和长正文 |
| 计划 | 处理 ACP 步骤快照和清空，显示「执行计划」 | 识别 update_steps 及受限的 steps 形状，显示「任务清单」。失败的调用显示错误，保留上一版清单 |
| 工具 | 优先识别 MCP 标志、网页搜索和 Guardian。命令支持 terminal_output_delta 增量、terminal_exit 退出码和信号 | 有终端关联或结构化命令参数时展示命令行。run_command 读取 rawOutput.exit_code。其余 execute 保留工具参数和结果 |
| 审查 | Guardian 单列，用户授权仍由权限请求触发 | 读取 antigravity.autoReview 的 decision 和 trigger.type，兼容布尔 approved。转人工时保留审批入口 |
| 缺少能力 | 没有终端增量就使用已有文本及状态。没有 phase 不保证准确区分所有阶段答复 | 没有审查字段就省略标记。没有结构化表单就保留原文 |

## 回合规则

- 每轮只维护一份计划，第一次出现时定位，后续更新原位替换。连续成功的本地读取和搜索可合并。失败、审批、提问和媒体保留独立位置。
- 工具按 toolCallId 更新。文本快照替换旧值，只有显式输出增量才追加。单条增量日志保留最近约 100 万个字符，超出时提示截断。
- 执行中的单路径编辑有已完成状态和关联快照时原位显示差异。增删合计不超过 16 行时默认展开。多路径或无法关联的快照放在本轮汇总。收起执行过程后差异仍可定位。回滚沿用原宿主校验，仅面向有写入快照的可操作会话。
- 等待审批或表单时保留交互入口。只读时不提供提交和回滚操作。停止、错误、未出现终稿或末尾仍有工具活动时保留过程。
- 桥接器未提供的字段不由 UI 推断。当前未新增 Markdown 计划、独立子会话和结构化压缩的能力协商。回放可用内容受 CLI 历史记录及宿主过滤规则限制。

## 回归验证

[消息分组测试](../../packages/ui/tests/conversation.test.mjs)和[桌面浏览器回放](../../apps/desktop/tests/browser/stream.mjs)覆盖两种提供方的计划更新、过程折叠、工具分类、命令输出、审批与文件定位。浏览器测试模拟宿主事件，真实 CLI 的各版本仍可能返回不同的字段。

## 真实会话验证

用 Codex CLI 0.177.4、codex-acp 2.16.1 和 agy 1.6.1 分别启动独立的 ACP 会话，使用正式 AcpSessionManager，关闭自动批准。两个临时项目包含相同的 list.mjs 和 test.mjs。要求先复现缺失列表时的错误，修改实现后验证正常列表、空数组、undefined 和 null 四种输入。两个会话都返回 end_turn。独立运行 node test.mjs 也都得到 PASS: 4 checks。

| 观察点 | Codex | agy |
| --- | --- | --- |
| 过程 | 115 个正文增量，两个正文消息。没有 phase 或结构化计划 | 19 个正文增量，6 个步骤消息。update_steps 发出 9 次计划快照。同一份清单原位更新 |
| 执行 | 组合读取两个文件的 cat 命令也标为 execute。折叠行使用桥接器给出的短标题，详情保留完整 shell 命令 | 两次独立 read_file。两次 run_command 都是 completed，进程退出码分别为 1 和 0 |
| 交互 | 这轮未请求权限 | 请求测试、修改文件、再次测试共三次，各允许一次。pending 工具行由审批卡临时代替 |
| 历史 | 先返回终态工具，再用独立增量帧补输出和退出码 | 直接返回完成工具、内容及 rawOutput。审批请求不重放 |

修复后用原生会话 ID 重新执行 session/load，将真实回放结果送入桌面控制器。两边均只出现一组执行过程和一份只读差异，失败测试可独立展开。这轮主要验证读写、测试和审批，未覆盖网络重试。归档只记录行为与版本，原始会话帧不进入仓库。

## 专项实测与回放

通过 ACP v1 stdio 分别连接上述两个 CLI，向新会话注入同一个本地 MCP 服务。用同一份测试数据比较实时通知和原生 `session/load`，再将实测事件交给 Rust 转换层和桌面时间线回放。两边都返回了 MCP 标记、只读子代理从 note.txt 取得的标记和命令输出。原生表单回答后均正常结束。

| 场景 | Codex | agy |
| --- | --- | --- |
| MCP | 开始帧有 `_meta.is_mcp_tool_call`。完成帧只有同一 ID 和 `rawOutput.result.content` 等结果字段。历史帧合并了两者。优先展示 ACP 内容，缺失时提取结果，避免重复 | `name=call_mcp_tool`，`kind=execute`。用 ServerName 和 ToolName 标明服务和工具，保留参数与文本结果 |
| 子代理 | 当前握手下是普通工具。按到达顺序显示 started、wait、completed。启动调用结束只代表启动成功。等待帧即使 receiverThreadIds 为空也能识别 | `invoke_subagent` 的 Role 和 Prompt 在 rawInput 中。显示角色，可展开任务参数。该调用本身没有返回子代理内部轨迹 |
| 自动审查 | 通过 agent 模式触发 Guardian。单独的 guardian_assessment 工具返回低风险批准，依据 `rawOutput.review.status` 展示决定。回放未返回该审查，不补造 | 普通操作未收到 autoReview。申请沙盒外访问本地回环服务时，pending 帧和权限请求均返回 escalated。通过正式宿主确认一次后，命令退出码为 0。后续运行与完成帧未重复携带审查信息 |
| 原生表单 | `call_*` 文本紧邻异步 elicitation。仅在单题与选项完全一致时去掉重复文本。按 user_note 和 questionId 将备注配回原题，原样提交 question_0 和 question_0_note。历史为问题文本和引用式用户回答 | ask_question 的 pending 帧与表单共享 toolCallId。提交选项 ID 和可选的 q1_other。历史只有已完成工具和正文，不再次要求填写 |

## MCP 主动提问对照

本地 stdio 服务提供 choose_palette 工具，调用期间向客户端发送含必填枚举 palette 的 `elicitation/create`。检查 MCP 初始化能力、服务收到的答复和 ACP 客户端收到的反向请求。两端均向 MCP 服务声明了 form 和 url 能力。

| CLI 与模式 | ACP 客户端 | MCP 服务 |
| --- | --- | --- |
| Codex 完全访问，never | 无表单请求 | decline |
| Codex 工作区读写，on-request | 收到表单。携带或省略 mode=form 均通过 | 独立客户端回传 blue，正式 AcpSessionManager 回传 green |
| Codex 自动审核，on-request | 收到表单 | accept，回传 blue |
| agy default | 收到工具执行审批，允许一次后没有表单 | cancel |
| agy auto | 独立客户端和正式宿主均没有收到表单 | cancel |

以上只覆盖本机版本及此次 stdio 表单。完全访问模式沿用用户设置。需要 MCP 表单时可选择工作区读写或自动审核。agy 的 cancel 在进入桌面端之前产生，不把它显示成用户主动拒绝。
