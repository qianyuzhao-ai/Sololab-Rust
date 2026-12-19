import { layoutContract, type ComponentMeta } from "../component-meta";

export const selectMeta = {
  ...layoutContract,
  component: "Select",
  parts: [
    "SelectGroup",
    "SelectValue",
    "SelectTrigger",
    "SelectContent",
    "SelectLabel",
    "SelectItem",
    "SelectSeparator",
    "SelectScrollUpButton",
    "SelectScrollDownButton",
  ],
  description: "需要自绘菜单或富内容的选择列表。",
  aliases: ["自绘下拉框", "选择器"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<Select {...props} />",
} satisfies ComponentMeta;
