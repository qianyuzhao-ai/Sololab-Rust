import { layoutContract, type ComponentMeta } from "../component-meta";

export const textareaMeta = {
  ...layoutContract,
  component: "Textarea",
  description: "编辑多行文本和长回答。capture 仅用于画布接收键盘和输入法事件。",
  aliases: ["多行文本", "文本域"],
  replaces: ["textarea"],
  limits: {},
  whenNotToUse: [],
  example: "<Textarea autoFocus aria-label=\"编辑消息\" value={edit} disabled={sending} size=\"lg\" onChange={(e) => setEdit(e.target.value)} />",
} satisfies ComponentMeta;
