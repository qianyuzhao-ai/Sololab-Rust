import { layoutContract, type ComponentMeta } from "../component-meta";

export const loadingSpinnerMeta = {
  ...layoutContract,
  component: "LoadingSpinner",
  parts: ["LoadingDots"],
  description: "短时等待指示，重要状态另提供文字。",
  aliases: ["加载中", "等待"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<LoadingSpinner size=\"sm\" />",
} satisfies ComponentMeta;
