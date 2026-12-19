import { layoutContract, type ComponentMeta } from "../component-meta";

export const tabsMeta = {
  ...layoutContract,
  component: "Tabs",
  parts: ["TabsList", "TabsTrigger", "TabsContent"],
  description: "同一区域中切换可单独阅读的内容面板。",
  aliases: ["标签页", "选项卡"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<Tabs value={tab} onValueChange={(value) => onSelectTab(value as DevDrawerTab)}><TabsList size=\"sm\" aria-label=\"调试工具\">{tabs.map((item) => <TabsTrigger key={item.id} value={item.id}>{item.label}</TabsTrigger>)}</TabsList>{tabs.map((item) => <TabsContent key={item.id} value={item.id}>{item.id === tab && children}</TabsContent>)}</Tabs>",
} satisfies ComponentMeta;
