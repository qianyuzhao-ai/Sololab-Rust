import { layoutContract, type ComponentMeta } from "../component-meta";

export const traceMeta = {
  ...layoutContract,
  component: "Trace",
  parts: [
    "TraceLine",
    "TraceIcon",
    "TraceTitle",
    "TraceDescription",
    "TraceCollapsible",
    "TraceCollapsibleTrigger",
    "TraceCollapsibleContent",
  ],
  description: "显示执行步骤与可展开的工具详情。",
  aliases: ["执行过程", "追踪"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<TraceIcon>{icon}</TraceIcon>",
} satisfies ComponentMeta;
