import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import {
  Check,
  ExternalLink,
  KeyRound,
  Keyboard,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  binding,
  Button,
  Chip,
  Kbd,
  SettingRow,
  SettingsGroup,
  formatKeys,
  getKeys,
  Input,
  subscribeKeys,
} from "@sololab/ui";
import {
  getScreenshotConfig,
  saveScreenshotConfig,
  screenshotAction,
  type ScreenshotTranslateConfig,
  type TranslateTargetLang,
} from "../bridge/screenshot";

const DEFAULT_BASE_URL = "https://api.deepseek.com/v1";
const DEFAULT_MODEL = "deepseek-flash";

const MODEL_PRESETS = [
  {
    label: "DeepSeek Flash",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-flash",
  },
  {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
  },
  {
    label: "Gemini (OpenAI 兼容)",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.5-flash",
  },
] as const;

const TARGET_LANGUAGES: ReadonlyArray<{
  value: TranslateTargetLang;
  label: string;
}> = [
  { value: "auto", label: "自动互译" },
  { value: "zh-CN", label: "简体中文" },
  { value: "en", label: "English" },
  { value: "ja", label: "日本語" },
  { value: "ko", label: "한국어" },
];

export interface ScreenshotSettingsProps {
  onOpenShortcuts: () => void;
}

export function ScreenshotSettings({ onOpenShortcuts }: ScreenshotSettingsProps) {
  const shortcutKeys = useSyncExternalStore(subscribeKeys, getKeys);
  const [loaded, setLoaded] = useState<ScreenshotTranslateConfig | null>(null);
  const [baseUrl, setBaseUrl] = useState(DEFAULT_BASE_URL);
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [targetLang, setTargetLang] = useState<TranslateTargetLang>("auto");
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedNotice, setSavedNotice] = useState("");

  useEffect(() => {
    let active = true;
    void getScreenshotConfig()
      .then((cfg) => {
        if (!active) return;
        setLoaded(cfg);
        setBaseUrl(cfg.baseUrl || DEFAULT_BASE_URL);
        setModel(cfg.model || DEFAULT_MODEL);
        setTargetLang(cfg.targetLang || "auto");
      })
      .catch(() => {
        if (active) setError("无法读取截屏配置");
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!savedNotice) return;
    const timer = window.setTimeout(() => setSavedNotice(""), 3000);
    return () => window.clearTimeout(timer);
  }, [savedNotice]);

  const dirty =
    Boolean(apiKey.trim()) ||
    (loaded !== null &&
      (baseUrl.trim() !== loaded.baseUrl ||
        model.trim() !== loaded.model ||
        targetLang !== loaded.targetLang));

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    setError("");
    setSavedNotice("");
    const trimmedUrl = baseUrl.trim();
    const trimmedModel = model.trim();
    if (!trimmedUrl) {
      setError("请填写 API Base URL");
      return;
    }
    try {
      const parsed = new URL(trimmedUrl);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        setError("API Base URL 必须以 http:// 或 https:// 开头");
        return;
      }
    } catch {
      setError("API Base URL 格式不正确");
      return;
    }
    if (!trimmedModel) {
      setError("请填写视觉模型名称");
      return;
    }

    setSaving(true);
    try {
      const next = await saveScreenshotConfig({
        baseUrl: trimmedUrl,
        model: trimmedModel,
        targetLang,
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      });
      setLoaded(next);
      setBaseUrl(next.baseUrl);
      setModel(next.model);
      setTargetLang(next.targetLang);
      setApiKey("");
      setSavedNotice("配置已保存");
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存配置失败");
    } finally {
      setSaving(false);
    }
  }

  async function handleClearKey() {
    setError("");
    setSavedNotice("");
    setSaving(true);
    try {
      const next = await saveScreenshotConfig({ clearApiKey: true });
      setLoaded(next);
      setApiKey("");
      setSavedNotice("已清除钥匙串中的 API Key");
    } catch (err) {
      setError(err instanceof Error ? err.message : "清除密钥失败");
    } finally {
      setSaving(false);
    }
  }

  async function handleOpenPermissions() {
    setError("");
    try {
      const code = await screenshotAction("openPermissions");
      if (code < 0) {
        setError("无法打开系统设置，请前往系统设置 → 隐私与安全性 → 录屏与系统录音");
      }
    } catch {
      setError("无法打开系统设置");
    }
  }

  function applyPreset(presetBaseUrl: string, presetModel: string) {
    setBaseUrl(presetBaseUrl);
    setModel(presetModel);
    setError("");
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={(e) => void handleSave(e)}
        className="space-y-5 border-b border-line pb-6"
      >
        <div>
          <p className="font-medium text-content-primary">截图翻译视觉模型</p>
          <p className="mt-1 text-caption leading-5 text-content-secondary">
            支持 OpenAI 兼容协议的多模态视觉模型，默认使用 DeepSeek Flash（
            <code className="font-mono">deepseek-flash</code>）。框选区域后点击工具栏左侧「译」按钮或按{" "}
            <Kbd>⌘ T</Kbd> 即可识别并翻译。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-caption text-content-secondary">快速预设</span>
          {MODEL_PRESETS.map((preset) => {
            const active =
              baseUrl.trim() === preset.baseUrl && model.trim() === preset.model;
            return (
              <Chip
                key={preset.label}
                selected={active}
                size="sm"
                onClick={() => applyPreset(preset.baseUrl, preset.model)}
              >
                {preset.label}
              </Chip>
            );
          })}
        </div>

        <div className="grid gap-4 @lg/prefs:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-content-primary">模型名称</span>
            <Input
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="deepseek-flash"
              spellCheck={false}
              autoComplete="off"
              fieldSize="lg"
              variant="code"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-content-primary">API Base URL</span>
            <Input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.deepseek.com/v1"
              spellCheck={false}
              autoComplete="off"
              fieldSize="lg"
              variant="code"
            />
          </label>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="screenshot-api-key" className="text-caption font-medium text-content-primary">
              API Key
            </label>
            {loaded?.hasApiKey && (
              <span className="inline-flex items-center gap-1 text-caption text-content-secondary">
                <KeyRound className="size-3" aria-hidden="true" />
                已保存于 macOS 钥匙串（{loaded.apiKeyHint}）
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Input
              id="screenshot-api-key"
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                loaded?.hasApiKey
                  ? "已保存密钥，留空保持不变，输入新密钥可覆盖"
                  : "输入对应服务商的 API Key（仅存于本机钥匙串）"
              }
              autoComplete="off"
              fieldSize="lg"
              variant="code"
              className="flex-1"
            />
            {loaded?.hasApiKey && (
              <Button
                type="button"
                variant="outline"
                size="lg"
                disabled={saving}
                onClick={() => void handleClearKey()}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                清除密钥
              </Button>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-caption font-medium text-content-primary">默认目标语言</span>
          <div className="flex flex-wrap gap-1.5">
            {TARGET_LANGUAGES.map((item) => {
              const selected = targetLang === item.value;
              return (
                <Chip
                  key={item.value}
                  selected={selected}
                  size="sm"
                  onClick={() => setTargetLang(item.value)}
                >
                  {item.label}
                </Chip>
              );
            })}
          </div>
          <p className="text-caption text-content-tertiary">
            「自动互译」会将非中文内容译为简体中文，中文内容译为英文；也可在翻译结果浮窗中随时切换。
          </p>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <Button type="submit" size="sm" disabled={saving || !dirty}>
            {saving ? "保存中…" : "保存配置"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={saving}
            onClick={() => {
              setBaseUrl(DEFAULT_BASE_URL);
              setModel(DEFAULT_MODEL);
              setTargetLang("auto");
              setError("");
            }}
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            恢复默认
          </Button>
          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-caption text-content-primary">
              <Check className="size-3.5" aria-hidden="true" />
              {savedNotice}
            </span>
          )}
        </div>

        {error && (
          <p role="alert" className="text-caption text-status-error">
            {error}
          </p>
        )}
      </form>

      <div className="space-y-4">
        <SettingsGroup>
          <SettingRow
            label={<>全局截屏快捷键　<Kbd>{formatKeys(binding("screenshot", shortcutKeys))}</Kbd></>}
            description="可在任意应用中呼出截屏，支持窗口自动吸附、放大镜取色、标注、贴图与文字翻译。"
          >
            <Button variant="ghost" size="sm" onClick={() => void handleOpenPermissions()}>
              录屏权限设置
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </Button>
            <Button variant="outline" size="sm" onClick={onOpenShortcuts}>
              <Keyboard className="size-3.5" aria-hidden="true" />
              修改快捷键
            </Button>
          </SettingRow>
        </SettingsGroup>

        <p className="text-caption leading-5 text-content-tertiary">
          仅在您主动点击「译」按钮时，选中区域的截图才会发送至上述模型接口进行识别与翻译。SoloLab 不会保存您的截图内容，API Key 仅保存在本机 macOS 钥匙串中。
        </p>
      </div>
    </div>
  );
}
