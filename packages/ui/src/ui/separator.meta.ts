import { layoutContract, type ComponentMeta } from "../component-meta";

export const separatorMeta = {
  ...layoutContract,
  component: "Separator",
  description: "分开同一上下文中的相邻内容。",
  aliases: ["分隔线", "分割线"],
  replaces: ["hr"],
  limits: {},
  whenNotToUse: [],
  example: "<Separator />",
} satisfies ComponentMeta;
