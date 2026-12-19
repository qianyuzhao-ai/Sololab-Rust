import { layoutContract, type ComponentMeta } from "../component-meta";

export const kbdMeta = {
  ...layoutContract,
  component: "Kbd",
  description: "展示按键、组合键和快捷键。",
  aliases: ["快捷键", "按键"],
  replaces: ["kbd"],
  limits: {},
  whenNotToUse: [],
  example: "<Kbd>⌘ T</Kbd>",
} satisfies ComponentMeta;
