import { useEffect, useState, useSyncExternalStore } from "react";
import {
  Archive,
  ArrowLeft,
  ChartNoAxesColumn,
  Check,
  ChevronDown,
  Keyboard,
  MessageSquare,
  Mic,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Scissors,
  Search,
  Stethoscope,
  Sun,
  X,
} from "lucide-react";
import {
  ActionMenu,
  binding,
  Button,
  CliBrandLogo,
  formatKeys,
  getKeys,
  ScrollShadow,
  buildModelMenu,
  cn,
  matchesKey,
  providerKey,
  subscribeKeys,
  type RunningSubmitMode,
} from "@sololab/ui";
import type {
  AgentHealthStatus,
  ThemePreference,
} from "@sololab/shared-types";
import type { MenuStyle } from "../bridge/menu";
import { supportsScreenshot } from "../bridge/screenshot";
import { supportsVoice } from "../bridge/voice";
import type { ChatOptions } from "../stores/useChatOptions";
import {
  ArchivedSessions,
  type ArchivedSessionsProps,
} from "./ArchivedSessions";
import { ShortcutSettings } from "./ShortcutSettings";
import { ScreenshotSettings } from "./ScreenshotSettings";
import { UsageSettings } from "./usage/UsageSettings";
import { VoiceSettings } from "./VoiceSettings";

export type SettingsTab =
  | "appearance"
  | "chat"
  | "health"
  | "archive"
  | "usage"
  | "voice"
  | "screenshot"
  | "shortcuts";

const themes = [
  ["system", "跟随系统", Monitor],
  ["light", "浅色", Sun],
  ["dark", "深色", Moon],
] as const;

function getSettingsNav(agents: AgentHealthStatus[]) {
  return [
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
      id: "chat",
      group: "个人偏好",
      label: "对话",
      description: "设置 AI 回复过程中回车键和组合键的默认发送行为。",
      icon: MessageSquare,
      keywords:
        "对话 回复 回车 排队 队列 打断 引导 插话 发送 Enter Command 快捷键",
    },
    {
      id: "shortcuts",
      group: "个人偏好",
      label: "快捷键",
      description:
        "点击按键并按下新组合即可保存，Esc 取消录入。⌘/⌃ 表示两种按法均可。",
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
    ...(supportsVoice
      ? ([
          {
            id: "voice",
            group: "工作区",
            label: "语音输入",
            description: "用麦克风把语音转成文字，确认后自行发送。",
            icon: Mic,
            keywords: "听写 Gemini Google API Key 麦克风 快捷键",
          },
        ] as const)
      : []),
    ...(supportsScreenshot
      ? ([
          {
            id: "screenshot",
            group: "工作区",
            label: "截屏",
            description: "配置截图翻译所用的视觉模型、目标语言及录屏权限。",
            icon: Scissors,
            keywords: "截屏 截图 翻译 视觉模型 DeepSeek Flash OCR API Key 快捷键",
          },
        ] as const)
      : []),
    {
      id: "usage",
      group: "工作区",
      label: "用量统计",
      description: "查看本地 CLI 的 Token 消耗统计与模型明细。",
      icon: ChartNoAxesColumn,
      keywords: "CLI Token 模型 统计 消耗 费用 Codex Antigravity Grok Pi",
    },
  ] as const;
}

export interface SettingsSidebarProps {
  tab: SettingsTab;
  onSelectTab: (tab: SettingsTab) => void;
  onBack: () => void;
  agents: AgentHealthStatus[];
}

export function SettingsSidebar({
  tab,
  onSelectTab,
  onBack,
  agents,
}: SettingsSidebarProps) {
  const [search, setSearch] = useState("");
  const nav = getSettingsNav(agents);
  const query = search.trim().toLowerCase();
  const matches = nav.filter((item) =>
    (item.label + item.group + item.keywords).toLowerCase().includes(query),
  );

  return (
    <div className="-mr-3 flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="mb-1 h-7 shrink-0" data-tauri-drag-region />

      <div className="mr-3 flex shrink-0 flex-col gap-3">
        <button
          type="button"
          onClick={onBack}
          className="flex h-[34px] w-full cursor-pointer items-center gap-[9px] rounded-lg px-2.5 text-[13.5px] font-medium text-foreground transition-colors hover:bg-oreo-hover focus-visible:bg-oreo-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
        >
          <ArrowLeft
            className="size-[15px] shrink-0 text-oreo-secondary"
            strokeWidth={1.85}
            aria-hidden="true"
          />
          <span>返回应用</span>
        </button>

        <label className="flex h-[34px] items-center gap-2 rounded-full border border-oreo-border bg-oreo-surface/65 px-3 transition-colors focus-within:border-oreo-border-focus/50 focus-within:bg-oreo-surface">
          <Search
            className="size-[15px] shrink-0 text-oreo-tertiary"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <input
            aria-label="搜索设置"
            placeholder="搜索"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground placeholder:text-oreo-tertiary outline-none"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Escape" && search) {
                e.preventDefault();
                setSearch("");
                return;
              }
              if (matchesKey("openSetting", e) && matches[0]) {
                e.preventDefault();
                onSelectTab(matches[0].id);
              }
            }}
          />
          {search && (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => setSearch("")}
              className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-oreo-tertiary hover:bg-oreo-subtle hover:text-foreground"
            >
              <X className="size-3" strokeWidth={2} />
            </button>
          )}
        </label>
      </div>

      <ScrollShadow
        className="sl-code-scroll mt-3 flex-1 pr-3"
        contentClassName="flex flex-col pb-2"
      >
        <nav aria-label="设置导航" className="flex flex-col gap-0.5">
          {matches.map(({ id, label, group, icon: Icon }, index) => {
            const showGroup = matches[index - 1]?.group !== group;
            const active = tab === id;
            return (
              <div key={id}>
                {showGroup && (
                  <div
                    className={cn(
                      "px-2.5 text-xs font-medium text-oreo-tertiary",
                      index === 0 ? "mt-1 mb-1.5" : "mt-5 mb-1.5",
                    )}
                  >
                    {group}
                  </div>
                )}
                <button
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => onSelectTab(id)}
                  className={cn(
                    "flex h-[34px] w-full cursor-pointer items-center gap-[9px] rounded-lg px-2.5 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20",
                    active
                      ? "bg-oreo-subtle font-medium text-foreground"
                      : "text-oreo-secondary hover:bg-oreo-hover hover:text-foreground",
                  )}
                >
                  <Icon
                    className={cn(
                      "size-[15px] shrink-0",
                      active ? "text-foreground" : "text-oreo-secondary",
                    )}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="truncate">{label}</span>
                </button>
              </div>
            );
          })}
          {!matches.length && (
            <p className="px-2.5 py-3 text-xs text-oreo-tertiary">未找到设置</p>
          )}
        </nav>
      </ScrollShadow>
    </div>
  );
}

export interface SettingsContentProps {
  tab: SettingsTab;
  onSelectTab: (tab: SettingsTab) => void;
  navTick: number;
  archive: ArchivedSessionsProps;
  menuStyle: MenuStyle;
  onMenuStyle: (value: MenuStyle) => void;
  runningSubmitMode: RunningSubmitMode;
  onRunningSubmitMode: (value: RunningSubmitMode) => void;
  theme: ThemePreference;
  setTheme: (theme: ThemePreference) => void;
  options: ChatOptions;
  agents: AgentHealthStatus[];
  refresh: () => Promise<AgentHealthStatus[]>;
  onDoctor: () => void;
}

export function SettingsContent({
  tab,
  onSelectTab,
  navTick,
  archive,
  menuStyle,
  onMenuStyle,
  runningSubmitMode,
  onRunningSubmitMode,
  theme,
  setTheme,
  options,
  agents,
  refresh,
  onDoctor,
}: SettingsContentProps) {
  const shortcutKeys = useSyncExternalStore(subscribeKeys, getKeys);
  const [editing, setEditing] = useState<string>();
  const [model, setModel] = useState<string>();
  const [primary, setPrimary] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setEditing(undefined);
  }, [tab, navTick]);

  const nav = getSettingsNav(agents);
  const currentTab = nav.find((item) => item.id === tab);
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

  const fillHeight = tab === "shortcuts" || tab === "archive";

  return (
    <main
      aria-label="设置"
      className="flex min-h-0 min-w-[380px] flex-1 flex-col bg-oreo-base"
    >
      <div className="h-10 shrink-0" data-tauri-drag-region />

      {tab === "usage" ? (
        <div className="sl-code-scroll min-h-0 flex-1 overflow-y-auto px-10 pb-10">
          <div className="mx-auto w-full max-w-[1040px]">
            <UsageSettings />
          </div>
        </div>
      ) : (
        <div
          className={cn(
            "min-h-0 flex-1 px-10 text-[13px]",
            fillHeight
              ? "flex flex-col overflow-hidden pb-8"
              : "sl-code-scroll overflow-y-auto pb-12",
          )}
        >
          <div
            className={cn(
              "mx-auto w-full max-w-[720px] pt-2",
              fillHeight && "flex min-h-0 flex-1 flex-col",
            )}
          >
            {agent && (
              <button
                type="button"
                onClick={() => setEditing(undefined)}
                className="mb-3 inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 -ml-1.5 text-xs text-oreo-secondary transition-colors hover:bg-oreo-hover hover:text-foreground"
              >
                <ArrowLeft className="size-3.5" strokeWidth={1.75} />
                返回环境健康
              </button>
            )}
            <h1 className="text-[22px] leading-tight font-semibold text-foreground">
              {agent ? "添加 ACP" : currentTab?.label}
            </h1>
            <p
              className={cn(
                "text-xs leading-5 text-oreo-secondary",
                tab === "health" ? "mt-2.5 mb-7" : "mt-2 mb-5",
              )}
            >
              {agent
                ? "从本机检测到的 CLI 中选择一个，设置新对话使用的模型。"
                : currentTab?.description}
            </p>

            {tab === "shortcuts" ? (
              <ShortcutSettings runningSubmitMode={runningSubmitMode} />
            ) : tab === "chat" ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-oreo-border px-4 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-foreground">
                        回复中回车键行为
                      </p>
                      <p className="mt-1 text-xs leading-5 text-oreo-secondary">
                        {runningSubmitMode === "queue"
                          ? `AI 回复时，按 ${formatKeys(binding("send", shortcutKeys))} 加入队列等待执行，按 ${formatKeys(binding("sendAlternate", shortcutKeys))} 直接打断当前回复并发送。`
                          : `AI 回复时，按 ${formatKeys(binding("send", shortcutKeys))} 直接打断当前回复并发送，按 ${formatKeys(binding("sendAlternate", shortcutKeys))} 加入队列等待执行。`}
                      </p>
                    </div>
                    <div
                      role="radiogroup"
                      aria-label="回复中回车键行为"
                      className="flex w-44 shrink-0 rounded-[10px] bg-oreo-subtle p-1"
                    >
                      {runningSubmitModes.map(([value, text]) => (
                        <label key={value} className="flex-1 cursor-pointer">
                          <input
                            className="peer sr-only"
                            type="radio"
                            name="runningSubmitMode"
                            checked={runningSubmitMode === value}
                            onChange={() => onRunningSubmitMode(value)}
                          />
                          <span className="flex min-h-8 items-center justify-center rounded-lg px-2 text-center text-oreo-secondary peer-checked:bg-oreo-surface peer-checked:font-medium peer-checked:text-foreground peer-checked:shadow-sm peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
                            {text}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 px-1">
                  <p className="text-xs text-oreo-secondary">
                    当前主发送键为{" "}
                    <kbd className="font-mono text-foreground">
                      {formatKeys(binding("send", shortcutKeys))}
                    </kbd>
                    ，备用切换键为{" "}
                    <kbd className="font-mono text-foreground">
                      {formatKeys(binding("sendAlternate", shortcutKeys))}
                    </kbd>
                    。
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onSelectTab("shortcuts")}
                  >
                    <Keyboard className="size-3.5" aria-hidden="true" />
                    修改快捷键
                  </Button>
                </div>
              </div>
            ) : tab === "voice" ? (
              <VoiceSettings />
            ) : tab === "screenshot" ? (
              <ScreenshotSettings
                onOpenShortcuts={() => onSelectTab("shortcuts")}
              />
            ) : tab === "archive" ? (
              <ArchivedSessions {...archive} />
            ) : tab === "appearance" ? (
              <>
                <p className="mb-3 text-oreo-secondary">颜色模式</p>
                <div className="flex gap-3">
                  {themes.map(([value, label]) => (
                    <button
                      type="button"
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
                  <p
                    role="alert"
                    className="mt-2 break-words text-status-error"
                  >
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
                    const key = providerKey(a.provider);
                    const ok = ready.includes(a);
                    return (
                      <button
                        type="button"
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
                            {options.defaults.models[key]?.name ??
                              "CLI 默认模型"}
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
                  type="button"
                  className="mt-4 cursor-pointer text-oreo-secondary hover:underline"
                  onClick={onDoctor}
                >
                  详细诊断与自定义 ACP…
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

const menuStyles = [
  ["system", "跟随系统"],
  ["app", "应用样式"],
] as const;

const runningSubmitModes = [
  ["queue", "加入队列"],
  ["interrupt", "引导打断"],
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
