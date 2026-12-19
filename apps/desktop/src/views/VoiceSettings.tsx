import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { binding, Button, formatKeys, Kbd, SettingRow, SettingsGroup, Switch } from "@sololab/ui";
import { voiceAction } from "../bridge/voice";

export function VoiceSettings() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(0);
  const [error, setError] = useState("");
  const configured = Boolean(status & 2);
  const enabled = Boolean(status & 1);

  async function run(action: string) {
    setError("");
    setBusy(true);
    try {
      const result = await voiceAction(action);
      if (result === -2) setError("快捷键已被占用，请先解除冲突。");
      else if (result === -3) setError("无法打开权限页面，请前往系统设置 → 隐私与安全性。");
      else setStatus(result);
    } catch {
      setError("无法连接听写服务");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { void run("status"); }, []);

  return (
    <div className="space-y-5">
      <SettingsGroup>
        <SettingRow
          label="Gemini Transcribe Live 1"
          description={configured ? "已保存密钥 · macOS 钥匙串" : "使用 Google AI Studio 的 API Key"}
        >
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void run("configure")}>
            {configured ? "管理密钥" : "配置密钥"}
          </Button>
        </SettingRow>
        <SettingRow
          label="全局听写"
          htmlFor="voice-enabled"
          description={<Kbd>{formatKeys(binding("dictate"))}</Kbd>}
        >
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run("openPermissions")}>
            打开系统设置
            <ExternalLink aria-hidden="true" />
          </Button>
          <Switch
            id="voice-enabled"
            disabled={busy || !configured}
            checked={enabled}
            onChange={() => void run(enabled ? "disable" : "enable")}
          />
        </SettingRow>
      </SettingsGroup>
      <p className="leading-5 text-content-secondary">
        SoloLab 运行时，在输入框按 {formatKeys(binding("dictate"))} 开始听写，再按一次写入文字，{formatKeys(binding("cancelVoice"))} 取消。
        聊天框内无需辅助功能权限。首次跨应用使用时，请按系统提示授权后再按快捷键。
        若更新后授权失效，请在「系统与 App 保护覆盖」（旧版为「辅助功能」）中移除旧条目并重新添加当前 SoloLab。
      </p>
      <p className="text-caption leading-5 text-content-secondary">
        听写时音频会发送到 Google，可能产生 API 费用。SoloLab 不保存录音。单次最长约两分钟。
      </p>
      {error && <p role="alert" className="text-status-error">{error}</p>}
    </div>
  );
}
