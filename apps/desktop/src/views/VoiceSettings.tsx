import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { binding, Button, formatKeys } from "@sololab/ui";
import { voiceAction } from "../bridge/voice";

export function VoiceSettings() {
  const [status, setStatus] = useState(0);
  const [error, setError] = useState("");
  const configured = Boolean(status & 2);
  const enabled = Boolean(status & 1);

  async function run(action: string) {
    setError("");
    try {
      const result = await voiceAction(action);
      if (result === -1) setError("请点击「打开系统设置」，允许 SoloLab 访问需要听写的应用，然后再次开启。");
      else if (result === -2) setError("快捷键已被占用，请先解除冲突。");
      else if (result === -3) setError("无法打开权限页面，请前往系统设置 → 隐私与安全性。");
      else setStatus(result);
    } catch {
      setError("无法连接听写服务");
    }
  }

  useEffect(() => { void run("status"); }, []);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between border-b border-oreo-border pb-5">
        <div>
          <p className="font-medium">Gemini Transcribe Live 1</p>
          <p className="mt-1 text-oreo-secondary">
            {configured ? "已保存密钥 · macOS 钥匙串" : "使用 Google AI Studio 的 API Key"}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void run("configure")}>
          {configured ? "管理密钥" : "配置密钥"}
        </Button>
      </div>
      <div className="flex items-center justify-between">
        <p className="font-medium">全局听写　<kbd>{formatKeys(binding("dictate"))}</kbd></p>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => void run("openPermissions")}>
            打开系统设置
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </Button>
          <Button variant="outline" size="sm" disabled={!configured}
            onClick={() => void run(enabled ? "disable" : "enable")}>
            {enabled ? "关闭全局听写" : "开启全局听写"}
          </Button>
        </div>
      </div>
      <p className="leading-5 text-oreo-secondary">
        SoloLab 运行时，在输入框按 {formatKeys(binding("dictate"))} 开始听写，再按一次写入文字，{formatKeys(binding("cancelVoice"))} 取消。
        跨应用写入需在「系统与 App 保护覆盖」（旧版为「辅助功能」）中授权。
      </p>
      <p className="text-xs leading-5 text-oreo-secondary">
        听写时音频会发送到 Google，可能产生 API 费用。SoloLab 不保存录音。单次最长约两分钟。
      </p>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
