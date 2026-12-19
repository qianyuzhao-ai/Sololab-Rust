import { layoutContract, type ComponentMeta } from "../component-meta";

export const navigationItemMeta = {
  ...layoutContract,
  component: "NavigationItem",
  description: "侧栏和设置页中可选中的工作区入口。",
  aliases: ["导航项", "侧栏"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<NavigationItem aria-current={active ? \"page\" : undefined} onClick={() => onSelectTab(id)}><Icon aria-hidden=\"true\" /><span className=\"truncate\">{label}</span></NavigationItem>",
} satisfies ComponentMeta;
