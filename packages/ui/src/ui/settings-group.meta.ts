import { layoutContract, type ComponentMeta } from "../component-meta";

export const settingsGroupMeta = {
  ...layoutContract,
  component: "SettingsGroup",
  parts: ["SettingRow"],
  description: "将同类偏好和右侧操作按行组合。",
  aliases: ["设置组", "偏好", "设置行"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<SettingsGroup><SettingRow label=\"设为新聊天默认项\" htmlFor=\"default-agent\"><Switch id=\"default-agent\" checked={primary} onChange={(e) => setPrimary(e.target.checked)} /></SettingRow></SettingsGroup>",
} satisfies ComponentMeta;
