import { layoutContract, type ComponentMeta } from "../component-meta";

export const switchMeta = {
  ...layoutContract,
  component: "Switch",
  description: "独立的开关状态，使用原生复选框的键盘和表单行为。",
  aliases: ["开关", "启用"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<Switch id=\"default-agent\" checked={primary} onChange={(e) => setPrimary(e.target.checked)} />",
} satisfies ComponentMeta;
