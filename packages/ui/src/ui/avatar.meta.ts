import { layoutContract, type ComponentMeta } from "../component-meta";

export const avatarMeta = {
  ...layoutContract,
  component: "Avatar",
  parts: ["AvatarImage", "AvatarFallback", "AvatarBadge", "AvatarGroup", "AvatarGroupCount"],
  description: "作者头像与加载失败时的姓名缩写。",
  aliases: ["头像", "作者"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<Avatar {...props}><AvatarFallback>{initials}</AvatarFallback></Avatar>",
} satisfies ComponentMeta;
