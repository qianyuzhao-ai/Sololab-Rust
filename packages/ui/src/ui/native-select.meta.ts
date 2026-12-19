import { layoutContract, type ComponentMeta } from "../component-meta";

export const nativeSelectMeta = {
  ...layoutContract,
  component: "NativeSelect",
  description: "保留浏览器与系统行为的简单选项列表。",
  aliases: ["下拉框", "原生选择"],
  replaces: ["select"],
  limits: {},
  whenNotToUse: [],
  example: "<NativeSelect aria-label=\"筛选项目\" value={project} onChange={(e) => setProject(e.target.value)}>{children}</NativeSelect>",
} satisfies ComponentMeta;
