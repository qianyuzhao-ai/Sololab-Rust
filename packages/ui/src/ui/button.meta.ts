import { layoutContract, type ComponentMeta } from "../component-meta";

export const buttonMeta = {
  ...layoutContract,
  component: "Button",
  description: "执行操作，图标按钮提供可访问名称。marker 用于可点击的导航标记。",
  aliases: ["按钮", "执行", "CTA"],
  replaces: ["button"],
  limits: { maxLabelChars: 24 },
  whenNotToUse: [
    {
      when: "用 className 改高度、字号、圆角或填充",
      why: "原有工具按钮重复覆盖尺寸，焦点、禁用和按下时的外观容易分叉。",
      instead: "用 Button 的 size 和 variant，位置交给外层布局。"
    },
    {
      when: "在列表中切换一个持续选中的筛选项",
      why: "筛选项需要对辅助技术暴露选中状态。",
      instead: "使用 <Chip selected={selected}>。"
    }
  ],
  example: "<Button type=\"submit\" size=\"sm\" disabled={!value.trim()}>保存</Button>",
} satisfies ComponentMeta;
