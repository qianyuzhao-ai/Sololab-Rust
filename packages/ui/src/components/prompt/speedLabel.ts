import type { SessionSpeedOption } from "@sololab/shared-types";

export interface SpeedToggleState {
  active: boolean;
  nextValue: string;
  ariaLabel: string;
  tooltipTitle: string;
  tooltipDescription: string;
}

function isStandardValue(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return normalized === "off" || normalized === "standard";
}

export function resolveSpeedToggle(
  options: SessionSpeedOption[],
  currentValue?: string | null,
): SpeedToggleState | null {
  if (options.length < 2) return null;
  const offOption =
    options.find((opt) => isStandardValue(opt.value)) ?? options[0];
  const fastOption =
    options.find((opt) => {
      const normalized = opt.value.trim().toLowerCase();
      return normalized === "fast" || normalized === "priority";
    }) ?? options.find((opt) => opt.value !== offOption.value);
  if (!fastOption) return null;

  const activeValue = currentValue ?? offOption.value;
  const active = !isStandardValue(activeValue);
  const nextValue = active ? offOption.value : fastOption.value;

  return {
    active,
    nextValue,
    ariaLabel: active ? "关闭快速模式 (1.5×)" : "开启快速模式 (1.5×)",
    tooltipTitle: active ? "快速模式 (1.5×) · 已开启" : "快速模式 (1.5×)",
    tooltipDescription: active
      ? "1.5 倍响应速度，消耗更多额度 · 点击关闭"
      : "1.5 倍响应速度，消耗更多额度 · 点击开启",
  };
}
