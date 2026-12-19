import { layoutContract, type ComponentMeta } from "../component-meta";

export const segmentedControlMeta = {
  ...layoutContract,
  component: "SegmentedControl",
  description: "在一组始终可见的互斥设置值中择一。",
  aliases: ["分段", "单选", "模式"],
  replaces: [],
  limits: {},
  whenNotToUse: [
    {
      when: "用普通按钮模拟单选按钮组",
      why: "统计周期的旧按钮需要逐一按 Tab，方向键无法改变选项。",
      instead: "使用 SegmentedControl 的原生单选项。"
    }
  ],
  example: "<SegmentedControl label=\"菜单样式\" name=\"menuStyle\" options={menuStyles} value={menuStyle} onValueChange={onMenuStyle} />",
} satisfies ComponentMeta;
