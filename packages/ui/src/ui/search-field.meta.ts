import { layoutContract, type ComponentMeta } from "../component-meta";

export const searchFieldMeta = {
  ...layoutContract,
  component: "SearchField",
  description: "即时查找列表内容，键盘和点击都能清空。",
  aliases: ["搜索", "过滤"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<SearchField aria-label=\"搜索已归档会话\" placeholder=\"搜索会话…\" value={query} onValueChange={setQuery} />",
} satisfies ComponentMeta;
