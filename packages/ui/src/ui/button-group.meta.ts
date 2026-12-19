import { layoutContract, type ComponentMeta } from "../component-meta";

export const buttonGroupMeta = {
  ...layoutContract,
  component: "ButtonGroup",
  parts: ["ButtonGroupText", "ButtonGroupSeparator"],
  description: "排列一组相邻操作与计数。",
  aliases: ["按钮组", "操作组"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<ButtonGroup joined={false} orientation=\"horizontal\" {...props} />",
} satisfies ComponentMeta;
