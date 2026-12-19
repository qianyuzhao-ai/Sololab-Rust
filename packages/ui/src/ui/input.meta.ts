import { layoutContract, type ComponentMeta } from "../component-meta";

export const inputMeta = {
  ...layoutContract,
  component: "Input",
  description: "单行文本、路径、数字、密钥和文件选择。",
  aliases: ["输入框", "文本框"],
  replaces: ["input"],
  limits: {},
  whenNotToUse: [
    {
      when: "搜索字段外再手写放大镜、清空按钮和边框",
      why: "设置、快捷键和归档页原先各有不同的清空和键盘行为。",
      instead: "使用 <SearchField>，保留 aria-label。"
    }
  ],
  example: "<Input onChange={(e) => setCustomArgs(e.target.value)} placeholder=\"如 --stdio\" value={customArgs} />",
} satisfies ComponentMeta;
