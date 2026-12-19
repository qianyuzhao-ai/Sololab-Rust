import { layoutContract, type ComponentMeta } from "../component-meta";

export const dialogMeta = {
  ...layoutContract,
  component: "Dialog",
  parts: [
    "DialogTrigger",
    "DialogPortal",
    "DialogClose",
    "DialogOverlay",
    "DialogContent",
    "DialogHeader",
    "DialogFooter",
    "DialogTitle",
    "DialogDescription",
  ],
  description: "需要确认或一段独立任务时使用，提供标题与说明。",
  aliases: ["模态框", "对话框", "弹窗"],
  replaces: ["dialog"],
  limits: {},
  whenNotToUse: [
    {
      when: "在每个确认框覆盖宽度、圆角、留白",
      why: "重命名和项目操作重复了同一套样式，窄窗容易超出可见区域。",
      instead: "使用 DialogContent 的 size，普通确认框保持默认尺寸。"
    }
  ],
  example: "<Dialog open onOpenChange={(open) => { if (!open) onClose(); }}><DialogContent><DialogTitle>重命名聊天</DialogTitle><DialogDescription>名称仅在本机生效，不会被模型自动覆盖。</DialogDescription></DialogContent></Dialog>",
} satisfies ComponentMeta;
