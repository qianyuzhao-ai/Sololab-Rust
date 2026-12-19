import { layoutContract, type ComponentMeta } from "../component-meta";

export const actionMenuMeta = {
  ...layoutContract,
  component: "ActionMenu",
  parts: ["MenuItems"],
  description: "操作列表，自动适配原生与应用菜单。",
  aliases: ["更多操作", "右键菜单"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<ActionMenu align=\"end\" items={projectActions(ws)}><Button aria-label={`项目 ${ws.name} 操作`} variant=\"ghost\" size=\"icon-xs\"><MoreHorizontalIcon /></Button></ActionMenu>",
} satisfies ComponentMeta;
