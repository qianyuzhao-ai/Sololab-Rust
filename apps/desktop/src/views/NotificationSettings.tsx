import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { SettingRow, SettingsGroup, Switch } from "@sololab/ui";
import { isTauriRuntime } from "../bridge/tauriBridge";

type Preferences = { choice: boolean; completion: boolean };

async function notificationPreferences(preferences?: Preferences): Promise<Preferences> {
  if (isTauriRuntime()) {
    return invoke("notification_preferences", { preferences: preferences ?? null });
  }
  const key = "sololab-notification-preview";
  if (preferences) localStorage.setItem(key, JSON.stringify(preferences));
  return JSON.parse(localStorage.getItem(key) ?? "null") ?? { choice: true, completion: true };
}

export function NotificationSettings() {
  const [values, setValues] = useState<Preferences>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void notificationPreferences().then(setValues, () => setError("无法读取通知设置，请重新打开设置。"));
  }, []);

  async function update(key: keyof Preferences, enabled: boolean) {
    if (!values || saving) return;
    setSaving(true);
    setError("");
    try {
      setValues(await notificationPreferences({ ...values, [key]: enabled }));
    } catch {
      setError("未能保存通知设置，请重试。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <SettingsGroup>
        <SettingRow label="需要选择" htmlFor="notify-choice" description="Agent 请求授权或等待你回答问题时通知。">
          <Switch id="notify-choice" checked={values?.choice ?? false} disabled={!values} aria-disabled={saving || !values}
            onChange={e => void update("choice", e.target.checked)} />
        </SettingRow>
        <SettingRow label="任务完成" htmlFor="notify-completion" description="Agent 正常完成一轮任务时通知。取消或出错时不通知。">
          <Switch id="notify-completion" checked={values?.completion ?? false} disabled={!values} aria-disabled={saving || !values}
            onChange={e => void update("completion", e.target.checked)} />
        </SettingRow>
      </SettingsGroup>
      {error && <p role="alert" className="text-caption text-status-error">{error}</p>}
      <p className="px-1 text-caption leading-5 text-content-secondary">
        {isTauriRuntime()
          ? "首次发送时，请允许 SoloLab 发送通知。你也可以在「系统设置 → 通知 → SoloLab」中调整权限。"
          : "网页预览仅保存开关状态，系统通知由 macOS 桌面端发送。"}
      </p>
    </div>
  );
}
