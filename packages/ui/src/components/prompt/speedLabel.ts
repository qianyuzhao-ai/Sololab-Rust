import type { SessionSpeedOption } from "@sololab/shared-types";

export interface SpeedOptionDisplay {
  label: string;
  menuLabel: string;
  description: string;
  accelerated: boolean;
}

export function speedDisplay(option: SessionSpeedOption): SpeedOptionDisplay {
  const value = option.value.trim().toLowerCase();
  if (value === "off" || value === "standard") {
    return {
      label: "标准",
      menuLabel: "标准 · 常规用量",
      description: "默认速度，常规用量",
      accelerated: false,
    };
  }
  if (value === "fast" || value === "priority") {
    return {
      label: "快速 1.5×",
      menuLabel: "快速 1.5× · 更高额度消耗",
      description: "1.5 倍速度，更高额度消耗",
      accelerated: true,
    };
  }
  if (value === "ultrafast") {
    return {
      label: "极速",
      menuLabel: "极速 · 最快响应",
      description: "最快响应速度，更高额度消耗",
      accelerated: true,
    };
  }
  return {
    label: option.name,
    menuLabel: option.description
      ? `${option.name} · ${option.description}`
      : option.name,
    description: option.description ?? "",
    accelerated: value !== "off" && value !== "standard",
  };
}
