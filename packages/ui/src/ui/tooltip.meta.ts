import { layoutContract, type ComponentMeta } from "../component-meta";

export const tooltipMeta = {
  ...layoutContract,
  component: "Tooltip",
  parts: ["TooltipProvider", "TooltipTrigger", "TooltipContent"],
  description: "短提示，用于补充已命名的按钮。",
  aliases: ["工具提示", "快捷提示"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<Tooltip><TooltipTrigger asChild>{button}</TooltipTrigger><TooltipContent><p>{tooltip}</p></TooltipContent></Tooltip>",
} satisfies ComponentMeta;
