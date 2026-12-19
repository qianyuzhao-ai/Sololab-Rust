import { layoutContract, type ComponentMeta } from "../component-meta";

export const hoverCardMeta = {
  ...layoutContract,
  component: "HoverCard",
  parts: ["HoverCardTrigger", "HoverCardContent"],
  description: "悬停时展示附件或上下文摘要。",
  aliases: ["预览", "悬停卡片"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<HoverCard closeDelay={0} openDelay={0} {...props} />",
} satisfies ComponentMeta;
