import { layoutContract, type ComponentMeta } from "../component-meta";

export const badgeMeta = {
  ...layoutContract,
  component: "Badge",
  description: "展示状态、计数和提供方标记。",
  aliases: ["标签", "徽章", "状态"],
  replaces: [],
  limits: { maxLabelChars: 24 },
  whenNotToUse: [
    {
      when: "给紧凑状态标记手写高度和内边距",
      why: "检查器和文件变更预览使用了相同的紧凑标记。",
      instead: "使用 <Badge size=\"sm\">。"
    }
  ],
  example: "<Badge size=\"sm\" variant=\"mint\">Auto</Badge>",
} satisfies ComponentMeta;
