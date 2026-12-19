import { layoutContract, type ComponentMeta } from "../component-meta";

export const chipMeta = {
  ...layoutContract,
  component: "Chip",
  description: "切换预设、语言或多个过滤条件。",
  aliases: ["筛选", "选项", "预设"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<Chip selected={selected} onClick={() => setTargetLang(item.value)}>{item.label}</Chip>",
} satisfies ComponentMeta;
