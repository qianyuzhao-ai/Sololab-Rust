import { useState } from "react";
import type { ThemePreference } from "@sololab/shared-types";
import { readMenuStyle } from "../bridge/menu";
import { AppearanceSettings, appearanceCopy } from "../views/AppearanceSettings";

export function Together({ theme, setTheme }: {
  theme: ThemePreference;
  setTheme: (theme: ThemePreference) => void;
}) {
  const [menuStyle, setMenuStyle] = useState(readMenuStyle);
  return (
    <>
      <p className="mb-7 text-caption text-content-secondary">以下设置只影响本页，刷新后恢复应用偏好。</p>
      <div className="mx-auto max-w-2xl">
        <h3 className="text-title text-content-primary">{appearanceCopy.label}</h3>
        <p className="mt-2 mb-5 text-caption leading-5 text-content-secondary">{appearanceCopy.description}</p>
        <AppearanceSettings theme={theme} setTheme={setTheme} menuStyle={menuStyle} onMenuStyle={setMenuStyle} />
      </div>
    </>
  );
}
