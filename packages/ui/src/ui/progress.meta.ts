import { layoutContract, type ComponentMeta } from "../component-meta";

export const progressMeta = {
  ...layoutContract,
  component: "Progress",
  description: "有确定总量的进度，或等待首个数值。",
  aliases: ["进度条", "用量"],
  replaces: ["progress"],
  limits: {},
  whenNotToUse: [],
  example: "<Progress size=\"sm\" value={Math.min(percent, 100)} aria-label=\"上下文用量\" />",
} satisfies ComponentMeta;
