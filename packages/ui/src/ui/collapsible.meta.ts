import { layoutContract, type ComponentMeta } from "../component-meta";

export const collapsibleMeta = {
  ...layoutContract,
  component: "Collapsible",
  parts: ["CollapsibleTrigger", "CollapsibleContent"],
  description: "按需展开工具调用、推理和来源。",
  aliases: ["折叠", "展开", "详情"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<Collapsible defaultOpen={defaultOpen} {...props} />",
} satisfies ComponentMeta;
