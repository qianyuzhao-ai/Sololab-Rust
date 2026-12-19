import { layoutContract, type ComponentMeta } from "../component-meta";

export const scrollShadowMeta = {
  ...layoutContract,
  component: "ScrollShadow",
  description: "在可滚动区域的未读边缘显示渐隐提示。",
  aliases: ["滚动", "渐隐"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<ScrollShadow className=\"flex-1\">{children}</ScrollShadow>",
} satisfies ComponentMeta;
