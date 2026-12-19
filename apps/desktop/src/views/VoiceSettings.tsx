import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { binding, Button, formatKeys, Kbd, SettingRow, SettingsGroup, Switch, Textarea } from "@sololab/ui";
import { getVoicePreferences, saveVoicePreferences, voiceAction, type VoicePreferences } from "../bridge/voice";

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
      <TranscriptionSettings />
      <p className="leading-5 text-content-secondary">
        在任何位置按 {formatKeys(binding("dictate"))} 开始听写，再按一次结束，按 {formatKeys(binding("cancelVoice"))} 取消。
        转写完成后，文字会填入当前输入框。没有输入框或无法写入时，文字会自动复制到剪贴板，并在屏幕顶部显示。
        跨应用直接写入需要辅助功能权限，录音和转写无需此权限。
        若更新后授权失效，请在「系统与 App 保护覆盖」（旧版为「辅助功能」）中移除旧条目并重新添加当前 SoloLab。
      </p>
      <p className="text-caption leading-5 text-content-secondary">
        听写时音频会发送到 Google，可能产生 API 费用。SoloLab 不保存录音。单次最长约两分钟。
      </p>
      {error && <p role="alert" className="text-status-error">{error}</p>}
    </div>
  );
}

function TranscriptionSettings() {
  const [saved, setSaved] = useState(getVoicePreferences);
  const [draft, setDraft] = useState(saved.vocabulary.join("\n"));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const terms = [...new Set(draft.split(/\r?\n/).map(term => term.trim()).filter(Boolean))];
  const tooMany = terms.length > 1000;
  const dirty = draft !== saved.vocabulary.join("\n");

  async function save(next: VoicePreferences) {
    setSaving(true);
    setError(false);
    try {
      await saveVoicePreferences(next);
      setSaved(next);
      if (next.vocabulary !== saved.vocabulary) setDraft(next.vocabulary.join("\n"));
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsGroup>
      <SettingRow
        label="智能听写（SMART）"
        htmlFor="voice-smart"
        description="自动去除口头禅和重复，按你的口头纠正整理文字并分段。实验性功能，下次听写生效。"
      >
        <Switch
          id="voice-smart"
          checked={saved.smart}
          disabled={saving}
          onChange={event => void save({ ...saved, smart: event.target.checked })}
        />
      </SettingRow>
      <div className="space-y-2 py-3.5">
        <label htmlFor="voice-vocabulary" className="text-ui font-medium text-content-primary">自定义专业词库</label>
        <p id="voice-vocabulary-help" className="text-caption leading-5 text-content-secondary">
          每行一个词或短语，保存时自动去重。每次听写都会将已保存的词库发送给 Google，关闭智能听写后也生效。
        </p>
        <div className="-mx-1 max-h-56 overflow-auto p-1">
          <Textarea
            id="voice-vocabulary"
            aria-describedby="voice-vocabulary-help voice-vocabulary-count"
            aria-invalid={tooMany}
            placeholder={"SoloLab\nTauri\nClaude Code"}
            spellCheck={false}
            size="lg"
            value={draft}
            readOnly={saving}
            onChange={event => setDraft(event.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span id="voice-vocabulary-count" className={tooMany ? "text-caption text-status-error" : "text-caption text-content-secondary"}>
            {terms.length} / 1000 词{tooMany ? "，请删减后保存" : dirty ? " · 未保存" : ""}
          </span>
          <Button size="sm" disabled={saving || tooMany || !dirty} onClick={() => void save({ ...saved, vocabulary: terms })}>
            保存词库
          </Button>
        </div>
      </div>
      {error && <p role="alert" className="py-3 text-caption text-status-error">无法保存听写设置，请重试。</p>}
    </SettingsGroup>
  );
}
