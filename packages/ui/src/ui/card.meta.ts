import { layoutContract, type ComponentMeta } from "../component-meta";

export const cardMeta = {
  ...layoutContract,
  component: "Card",
  parts: [
    "CardHeader",
    "CardTitle",
    "CardDescription",
    "CardAction",
    "CardContent",
    "CardFooter",
  ],
  description: "承载审批、计划等能独立阅读的内容。",
  aliases: ["卡片", "内容区"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<Card variant=\"flat\">{children}</Card>",
} satisfies ComponentMeta;
