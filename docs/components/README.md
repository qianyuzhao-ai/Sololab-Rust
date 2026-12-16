# 组件功能说明

按组件记录用户操作、界面状态、能力依赖和验收场景。文档描述目标行为，已接入的能力以客户端和对应 CLI 适配器为准。

| 组件 | 说明 |
| --- | --- |
| [Prompt 输入框](prompt.md) | 新聊天、上下文引用、指令、附件、输入与发送、任务控制、异常恢复 |
| [Message 消息流](message.md) | 对话阅读、流式生成、执行与授权、成果交付、中断恢复和历史定位 |

## 本地验证

运行 `pnpm dev` 启动桌面端，打开项目文件夹并使用可用的 CLI 验证对话。发送时附件内容会交给当前 CLI，请先确认文件可以共享。

- `pnpm typecheck` 和 `pnpm build` 检查前端类型和生产构建。
- `node --test packages/ui/tests/conversation.test.mjs` 验证轮次划分、工具聚合和附件读取，使用支持直接运行 TypeScript 的 Node 版本。
- `pnpm test:rust` 验证 ACP 图像内容块、临时 Git 项目分支选择和工作区既有逻辑。
