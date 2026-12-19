import { layoutContract, type ComponentMeta } from "../component-meta";

export const alertMeta = {
  ...layoutContract,
  component: "Alert",
  parts: ["AlertTitle", "AlertDescription"],
  description: "说明当前需要处理的警告和错误。",
  aliases: ["警告", "异常", "提示条"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<Alert variant=\"destructive\"><AlertDescription>{error}</AlertDescription></Alert>",
} satisfies ComponentMeta;
