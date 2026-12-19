import { layoutContract, type ComponentMeta } from "../component-meta";

export const messageMeta = {
  ...layoutContract,
  component: "MessageRow",
  parts: ["MessageGroup", "MessageAvatar", "MessageBody", "MessageHeader", "MessageFooter"],
  description: "组织工作台中发送者、正文和操作区。",
  aliases: ["会话", "消息"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<MessageRow align=\"end\"><MessageBody className=\"w-fit max-w-4/5\">{children}</MessageBody></MessageRow>",
} satisfies ComponentMeta;
