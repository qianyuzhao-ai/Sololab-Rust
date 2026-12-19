import { Monitor, Moon, Sun } from "lucide-react";
import type { ThemePreference } from "@sololab/shared-types";
import { SegmentedControl, SettingRow, SettingsGroup } from "@sololab/ui";
import type { MenuStyle } from "../bridge/menu";
import { ThemePreview } from "./ThemePreview";

export const appearanceCopy = {
  label: "外观",
  description: "调整颜色模式和菜单样式，切换后立即生效。",
};

const themes = [
  ["system", <><Monitor size={14} aria-hidden="true" />跟随系统</>],
  ["light", <><Sun size={14} aria-hidden="true" />浅色</>],
  ["dark", <><Moon size={14} aria-hidden="true" />深色</>],
] as const;

const menuStyles = [
  ["system", "跟随系统"],
  ["app", "应用样式"],
] as const;

export function AppearanceSettings({
  theme, setTheme, menuStyle, onMenuStyle,
}: {
  theme: ThemePreference;
  setTheme: (theme: ThemePreference) => void;
  menuStyle: MenuStyle;
  onMenuStyle: (style: MenuStyle) => void;
}) {
  return (
    <>
      <h2 className="mb-3 font-medium">颜色模式</h2>
      <SegmentedControl
        label="颜色模式"
        options={themes}
        value={theme}
        onValueChange={setTheme}
        renderPreview={(mode) => <ThemePreview mode={mode} />}
      />
      <SettingsGroup className="mt-7">
        <SettingRow label="菜单样式" description="选择右键菜单和下拉菜单的显示方式。">
          <SegmentedControl
            label="菜单样式"
            name="menuStyle"
            options={menuStyles}
            value={menuStyle}
            onValueChange={onMenuStyle}
          />
        </SettingRow>
      </SettingsGroup>
    </>
  );
}
