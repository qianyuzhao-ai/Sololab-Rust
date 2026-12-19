import { layoutContract, type ComponentMeta } from "../component-meta";

export const sparklineMeta = {
  ...layoutContract,
  component: "Sparkline",
  description: "按时间顺序显示一组数值。点击或拖动查看，方向键逐项移动，Esc 清除选择。",
  aliases: ["柱状图", "趋势", "用量图"],
  replaces: [],
  limits: {},
  whenNotToUse: [
    {
      when: "为紧凑趋势图的每根柱子创建单独按钮",
      why: "30 天的数据会生成 30 个 Tab 停靠点，单根柱子常比 24px 更窄。",
      instead: "使用一个 Sparkline，为每个数据点提供包含日期与数值的 label。"
    }
  ],
  example: "<Sparkline aria-label=\"每日消耗\" points={points} value={day} onValueChange={setDay} />",
} satisfies ComponentMeta;
