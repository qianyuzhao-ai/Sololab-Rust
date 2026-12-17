import { ShortcutSettings } from "./ShortcutSettings";
import { supportsVoice } from "../bridge/voice";
import { VoiceSettings } from "./VoiceSettings";
import { UsageSettings } from "./usage/UsageSettings";
import { useState } from "react";
import {
  Archive,
  ChartNoAxesColumn,
  Check,
  ChevronDown,
  Keyboard,
  Mic,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Stethoscope,
  Sun,
} from "lucide-react";
import {
  matchesKey,
  ActionMenu,
  buildModelMenu,
  Button,
  CliBrandLogo,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  cn,
  providerKey,
} from "@sololab/ui";
import type { AgentHealthStatus, ThemePreference } from "@sololab/shared-types";
import type { MenuStyle } from "../bridge/menu";
import type { ChatOptions } from "../stores/useChatOptions";
import {
  ArchivedSessions,
  type ArchivedSessionsProps,
} from "./ArchivedSessions";

type Tab = "appearance" | "health" | "archive" | "usage" | "voice" | "shortcuts";
const themes = [
  ["system", "跟随系统", Monitor],
  ["light", "浅色", Sun],
  ["dark", "深色", Moon],
] as const;

interface SettingsProps {
  archive: ArchivedSessionsProps;
  menuStyle: MenuStyle;
  onMenuStyle: (value: MenuStyle) => void;
  initial: Tab;
  onClose: () => void;
  theme: ThemePreference;
  setTheme: (theme: ThemePreference) => void;
  options: ChatOptions;
  agents: AgentHealthStatus[];
  refresh: () => Promise<AgentHealthStatus[]>;
  onDoctor: () => void;
}

export function SettingsDialog({
  archive,
  menuStyle,
  onMenuStyle,
  initial,
  onClose,
  theme,
  setTheme,
  options,
  agents,
  refresh,
  onDoctor,
}: SettingsProps) {
  const [tab, setTab] = useState(initial);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<string>();
  const [model, setModel] = useState<string>();
  const [primary, setPrimary] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ready = agents.filter((a) => a.acpReady && a.handshakeOk !== false);
  const agent = ready.find((a) => providerKey(a.provider) === editing);
  const catalog = editing ? options.catalogs[editing] : undefined;
  const models = catalog?.models?.availableModels ?? [];
  const grouped = editing === "codex" || editing === "agy";
  const selectedId = grouped
    ? model
    : (model ?? catalog?.models?.currentModelId);
  const selected = models.find((m) => m.modelId === selectedId);
  const menu = grouped
    ? buildModelMenu({
        providerKey: editing,
        models,
        currentModelId: selected?.modelId,
        defaultModel: options.defaults.models[editing]?.modelId,
        onSelectModel: setModel,
      })
    : undefined;
  const modelLabel = catalog?.loading
    ? "正在读取…"
    : selected
      ? (menu?.modelLabel ?? selected.name)
      : "CLI 默认模型";
  const current = options.preferred && providerKey(options.preferred);
  function edit(a: AgentHealthStatus) {
    const key = providerKey(a.provider);
    setEditing(key);
    setPrimary(true);
    setModel(options.defaults.models[key]?.modelId);
    void options.load(a.provider);
  }
  const nav = [
    {
      id: "appearance",
      group: "个人偏好",
      label: "外观",
      description: "调整颜色模式和菜单样式，切换后立即生效。",
      icon: Sun,
      keywords:
        "颜色模式 浅色 深色 跟随系统 菜单样式 右键菜单 下拉菜单 应用样式",
    },
    {
      id: "shortcuts",
      group: "个人偏好",
      label: "快捷键",
      description: "点击按键并按下新组合即可保存，Esc 取消录入。⌘/⌃ 表示两种按法均可。",
      icon: Keyboard,
      keywords: "快捷键 键盘 shortcut 快捷方式",
    },
    {
      id: "archive",
      group: "会话管理",
      label: "已归档会话",
      description: "Codex 与原生归档同步，其他 CLI 会话仅在 SoloLab 中隐藏。",
      icon: Archive,
      keywords: "恢复 取消归档 隐藏 聊天",
    },
    {
      id: "health",
      group: "工作区",
      label: "环境健康",
      description: "检查本机 CLI 的安装情况和 ACP 连接状态。",
      icon: Stethoscope,
      keywords:
        "CLI ACP 模型 默认 " + agents.map((a) => a.displayName).join(" "),
    },
    ...(supportsVoice ? [{
      id: "voice",
      group: "工作区",
      label: "语音输入",
      description: "用麦克风把语音转成文字，确认后自行发送。",
      icon: Mic,
      keywords: "听写 Gemini Google API Key 麦克风 快捷键",
    }] as const : []),
    {
      id: "usage",
      group: "工作区",
      label: "用量统计",
      description: "查看本地 CLI 用量与订阅额度。",
      icon: ChartNoAxesColumn,
      keywords: "CLI Token 模型 订阅 额度 费用 Codex Antigravity Grok Pi",
    },
  ] as const;
  const matches = nav.filter((n) =>
    (n.label + n.group + n.keywords)
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const appearance = tab === "appearance";
  const currentTab = nav.find((item) => item.id === tab);
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <DialogContent className={cn("flex overflow-hidden rounded-[18px] bg-oreo-base", tab === "usage" || tab === "shortcuts" ? "h-[min(674px,94vh)] w-[940px]" : "h-[min(484px,90vh)] w-[800px]")}>
        <aside className="w-[215px] shrink-0 overflow-y-auto border-r border-oreo-border-subtle bg-oreo-elevated px-3 py-3.5">
          <label className="flex h-[35px] items-center gap-2 rounded-[9px] border border-oreo-border bg-oreo-surface px-2.5 shadow-sm">
            <Search size={16} className="shrink-0 text-oreo-tertiary" />
            <input
              aria-label="搜索设置"
              placeholder="搜索设置…"
              className="min-w-0 text-[13px] outline-none"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (!e.nativeEvent.isComposing && matchesKey("openSetting", e) && matches[0]) {
                  e.preventDefault();
                  setTab(matches[0].id);
                  setEditing(undefined);
                }
              }}
            />
          </label>
          {matches.map(({ id, label, group, icon: Icon }, index) => (
            <div key={id}>
              {matches[index - 1]?.group !== group && <div className="mt-6 mb-2 px-2 text-xs text-oreo-tertiary">
                {group}
              </div>}
              <button
                onClick={() => {
                  setTab(id);
                  setEditing(undefined);
                }}
                className={cn(
                  "flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-sm",
                  tab === id
                    ? "bg-oreo-subtle font-medium"
                    : "text-oreo-secondary hover:bg-oreo-hover",
                )}
              >
                <Icon size={16} />
                {label}
              </button>
            </div>
          ))}
          {!matches.length && (
            <p className="p-3 text-xs text-oreo-secondary">未找到设置</p>
          )}
        </aside>
        {tab === "usage" ? <section className="min-w-0 flex-1 overflow-y-auto">
          <DialogTitle className="sr-only">用量统计</DialogTitle>
          <DialogDescription className="sr-only">查看本地 CLI 用量与订阅额度。</DialogDescription>
          <UsageSettings />
        </section> : <section className={cn("min-w-0 flex-1 overflow-y-auto px-10 py-9 text-[13px]", tab === "shortcuts" && "flex flex-col")}>
          <DialogTitle className="text-[22px]">
            {agent ? "添加 ACP" : currentTab?.label}
          </DialogTitle>
          <DialogDescription
            className={tab === "health" ? "mt-3 mb-8" : "mt-2 mb-5"}
          >
            {agent
              ? "从本机检测到的 CLI 中选择一个，设置新对话使用的模型。"
              : currentTab?.description}
          </DialogDescription>
          {tab === "shortcuts" ? <ShortcutSettings /> : tab === "voice" ? <VoiceSettings /> : tab === "archive" ? (
            <ArchivedSessions {...archive} />
          ) : appearance ? (
            <>
              <p className="mb-3 text-oreo-secondary">颜色模式</p>
              <div className="flex gap-3">
                {themes.map(([value, label]) => (
                  <button
                    key={value}
                    onClick={() => setTheme(value)}
                    aria-pressed={theme === value}
                    className="min-w-0 flex-1 cursor-pointer"
                  >
                    <span
                      className={cn(
                        "flex h-[114px] overflow-hidden rounded-xl border border-oreo-border shadow-sm",
                        theme === value && "ring-2 ring-foreground",
                      )}
                    >
                      {(value === "system" ? ["light", "dark"] : [value]).map(
                        (tone, i) => (
                          <span
                            key={tone}
                            className={cn(
                              "relative flex-1 overflow-hidden",
                              tone === "dark"
                                ? "bg-[#292929] text-white"
                                : "bg-[#f3f3f3] text-black",
                            )}
                          >
                            <span
                              className={cn(
                                "absolute inset-y-3 flex overflow-hidden rounded-md border border-current/10 shadow-sm",
                                tone === "dark" ? "bg-[#1c1c1c]" : "bg-white",
                              )}
                              style={{
                                left: i ? "-100%" : "0",
                                width: value === "system" ? "200%" : "100%",
                                transform: "scaleX(.84)",
                              }}
                            >
                              {[0, 1].map((col) => (
                                <span
                                  key={col}
                                  className={cn(
                                    "flex flex-col gap-2 p-2",
                                    col ? "flex-1" : "w-1/3 bg-current/5",
                                  )}
                                >
                                  {[60, 95, 78, 54].map((w, j) => (
                                    <span
                                      key={w}
                                      className={cn(
                                        "h-1 rounded bg-current",
                                        j ? "opacity-15" : "opacity-60",
                                      )}
                                      style={{ width: w + "%" }}
                                    />
                                  ))}
                                </span>
                              ))}
                            </span>
                          </span>
                        ),
                      )}
                    </span>
                    <span className="mt-3 flex items-center justify-center gap-1.5">
                      {theme === value && <Check size={14} />}
                      {label}
                    </span>
                  </button>
                ))}
              </div>
              <AppearanceChoice
                label="菜单样式"
                name="menuStyle"
                options={menuStyles}
                selected={menuStyle}
                onChange={onMenuStyle}
              />
            </>
          ) : agent && editing ? (
            <>
              <div className="divide-y divide-oreo-border-subtle rounded-xl border border-oreo-border px-4">
                <label className="flex h-[70px] items-center justify-between">
                  本地 CLI
                  <select
                    className="h-9 w-48 rounded-lg border border-oreo-border bg-oreo-surface px-2"
                    value={editing}
                    onChange={(e) => {
                      const a = ready.find(
                        (a) => providerKey(a.provider) === e.target.value,
                      );
                      if (a) edit(a);
                    }}
                  >
                    {ready.map((a) => (
                      <option
                        key={providerKey(a.provider)}
                        value={providerKey(a.provider)}
                      >
                        {a.displayName}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex h-[70px] items-center justify-between">
                  默认模型
                  {menu ? (
                    <ActionMenu
                      key={editing}
                      align="end"
                      className={editing === "agy" ? "w-80" : "w-[232px]"}
                      disabled={catalog?.loading || !models.length}
                      items={[
                        {
                          label: "CLI 默认模型",
                          checked: !selected,
                          action: () => setModel(undefined),
                        },
                        null,
                        ...menu.modelItems,
                      ]}
                    >
                      <button
                        type="button"
                        aria-label="默认模型"
                        title={modelLabel}
                        className="flex h-9 w-48 items-center gap-2 rounded-lg border border-oreo-border bg-oreo-surface px-2 text-left enabled:cursor-pointer disabled:opacity-50"
                      >
                        <span className="flex-1 truncate">{modelLabel}</span>
                        <ChevronDown className="size-4 shrink-0 text-oreo-secondary" />
                      </button>
                    </ActionMenu>
                  ) : (
                    <select
                      className="h-9 w-48 rounded-lg border border-oreo-border bg-oreo-surface px-2"
                      disabled={catalog?.loading || !models.length}
                      value={selected?.modelId ?? ""}
                      onChange={(e) => setModel(e.target.value)}
                    >
                      <option value="">
                        {catalog?.loading ? "正在读取…" : "CLI 默认模型"}
                      </option>
                      {models.map((m) => (
                        <option key={m.modelId} value={m.modelId}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  )}
                </label>
                <label className="flex h-[86px] cursor-pointer items-center justify-between">
                  <span>
                    设为新聊天默认项
                    <small className="mt-1 block text-xs text-oreo-secondary">
                      独立聊天和项目内新聊天都会使用这组配置。
                    </small>
                  </span>
                  <input
                    className="h-6 w-10 cursor-pointer appearance-none rounded-full bg-oreo-border p-[3px] before:block before:size-[18px] before:rounded-full before:bg-oreo-base checked:bg-foreground checked:before:translate-x-4"
                    type="checkbox"
                    role="switch"
                    checked={primary}
                    onChange={(e) => setPrimary(e.target.checked)}
                  />
                </label>
              </div>
              {catalog?.error && (
                <p role="alert" className="mt-2 break-words text-status-error">
                  {catalog.error}
                </p>
              )}
              <div className="mt-5 flex justify-end gap-2">
                <Button
                  variant="secondary"
                  onClick={() => setEditing(undefined)}
                >
                  取消
                </Button>
                <Button
                  disabled={catalog?.loading || !!catalog?.error}
                  onClick={() => {
                    options.save(agent.provider, selected, primary);
                    setEditing(undefined);
                  }}
                >
                  {primary ? "添加并设为默认" : "添加"}
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="mb-3 flex items-center gap-2">
                <span className="mr-auto text-oreo-secondary">本地 CLI</span>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError("");
                    try {
                      await refresh();
                    } catch (e) {
                      setError(String(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <RefreshCw className={busy ? "animate-spin" : ""} />
                  重新检测
                </Button>
                <Button
                  onClick={() =>
                    ready.length
                      ? edit(
                          ready.find(
                            (a) => providerKey(a.provider) === current,
                          ) ?? ready[0],
                        )
                      : onDoctor()
                  }
                >
                  <Plus />
                  添加 ACP
                </Button>
              </div>
              {error && <p role="alert">{error}</p>}
              <div className="divide-y divide-oreo-border-subtle rounded-xl border border-oreo-border px-4 shadow-sm">
                {agents.map((a) => {
                  const key = providerKey(a.provider),
                    ok = ready.includes(a);
                  return (
                    <button
                      key={key}
                      onClick={() => (ok ? edit(a) : onDoctor())}
                      className="flex h-[60px] w-full cursor-pointer items-center gap-3 hover:bg-oreo-hover"
                    >
                      <CliBrandLogo provider={a.provider} size={18} />
                      <span className="mr-auto truncate font-medium">
                        {a.displayName}
                      </span>
                      {current === key && (
                        <span className="max-w-44 truncate rounded-md bg-oreo-subtle px-2 py-1 text-xs">
                          默认 ·{" "}
                          {options.defaults.models[key]?.name ?? "CLI 默认模型"}
                        </span>
                      )}
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          ok ? "bg-status-success" : "bg-status-warning",
                        )}
                      />
                      {ok ? "ACP 已就绪" : "待配置"}
                    </button>
                  );
                })}
              </div>
              <button
                className="mt-4 cursor-pointer text-oreo-secondary hover:underline"
                onClick={onDoctor}
              >
                详细诊断与自定义 ACP…
              </button>
            </>
          )}
        </section>}
      </DialogContent>
    </Dialog>
  );
}

const menuStyles = [
  ["system", "跟随系统"],
  ["app", "应用样式"],
] as const;

function AppearanceChoice<T extends string>({
  label,
  name,
  options,
  selected,
  onChange,
}: {
  label: string;
  name: string;
  options: readonly (readonly [T, string])[];
  selected: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="mt-5 border-t border-oreo-border-subtle pt-4">
      <legend className="float-left flex h-10 w-24 items-center text-oreo-secondary">
        {label}
      </legend>
      <div className="flex rounded-[10px] bg-oreo-subtle p-1">
        {options.map(([value, text]) => (
          <label key={value} className="flex-1 cursor-pointer">
            <input
              className="peer sr-only"
              type="radio"
              name={name}
              checked={selected === value}
              onChange={() => onChange(value)}
            />
            <span className="flex min-h-8 items-center justify-center rounded-lg px-1 text-center text-oreo-secondary peer-checked:bg-oreo-surface peer-checked:font-medium peer-checked:text-foreground peer-checked:shadow-sm peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
              {text}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
