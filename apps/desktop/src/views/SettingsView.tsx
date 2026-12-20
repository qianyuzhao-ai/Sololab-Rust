import { useEffect, useState, useSyncExternalStore } from "react";
import {
  Archive,
  ArrowLeft,
  Bell,
  Brain,
  ChartNoAxesColumn,
  ChevronDown,
  Keyboard,
  MessageSquare,
  Mic,
  NotebookPen,
  Plus,
  RefreshCw,
  Scissors,
  Stethoscope,
  Sun,
} from "lucide-react";
import {
  ActionMenu,
  binding,
  Button,
  CliBrandLogo,
  formatKeys,
  getKeys,
  Kbd,
  NativeSelect,
  NavigationItem,
  ScrollShadow,
  SearchField,
  SegmentedControl,
  SettingRow,
  SettingsGroup,
  Switch,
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
import { chromiumMode, nextChromiumMode, setChromiumMode } from "../bridge/nativeBrowser";
import type { MenuStyle } from "../bridge/menu";
import { supportsScreenshot } from "../bridge/screenshot";
import { supportsVoice } from "../bridge/voice";
import type { ChatOptions } from "../stores/useChatOptions";
import {
  ArchivedSessions,
  type ArchivedSessionsProps,
} from "./ArchivedSessions";
import { NotificationSettings } from "./NotificationSettings";
import { ShortcutSettings } from "./ShortcutSettings";
import { ScreenshotSettings } from "./ScreenshotSettings";
import { UsageSettings } from "./usage/UsageSettings";
import { AppearanceSettings, appearanceCopy } from "./AppearanceSettings";
import { VoiceSettings } from "./VoiceSettings";
import { MemorySettings } from "./memory/MemorySettings";
import { NotebookSettings } from "./notes/NotebookSettings";
import type { NotesStore } from "./notes/store";

export type SettingsTab =
  | "appearance"
  | "notifications"
  | "chat"
  | "notes"
  | "memory"
  | "health"
  | "archive"
  | "usage"
  | "voice"
  | "screenshot"
  | "shortcuts";

function getSettingsNav(agents: AgentHealthStatus[]) {
  return [
    {
      id: "appearance",
      group: "个人偏好",
      ...appearanceCopy,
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
        "对话 回复 回车 排队 队列 打断 引导 插话 发送 Enter Command 快捷键" + (chromiumMode ? " 浏览器 Chromium" : ""),
    },
    {
      id: "notifications",
      group: "个人偏好",
      label: "通知",
      description: "选择哪些 Agent 活动会发送系统通知，适用于所有会话。",
      icon: Bell,
      keywords: "Agent 提醒 授权 审批 选择 提问 任务完成 系统通知",
    },
    {
      id: "notes",
      group: "个人偏好",
      label: "笔记",
      description: "所有项目和会话共用本机的笔记库。",
      icon: NotebookPen,
      keywords: "笔记库 首页 启动页 最近 每日笔记 今日笔记 反向链接 双向链接 快速捕获 备份 SQLite",
    },
    {
      id: "memory",
      group: "个人偏好",
      label: "记忆",
      description: "管理 Agent 跨会话使用的偏好和约定。",
      icon: Brain,
      keywords: "Agent 记忆 写入模式 手动 半自动 自动 建议 审核 长期记忆 召回 提炼 常驻 偏好 跨会话 纠错 智能召回 全局 项目 来源",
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
        <NavigationItem onClick={onBack}>
          <ArrowLeft aria-hidden="true" />
          <span>返回应用</span>
        </NavigationItem>
        <SearchField
          aria-label="搜索设置"
          placeholder="搜索设置"
          value={search}
          onValueChange={setSearch}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (matchesKey("openSetting", e) && matches[0]) {
              e.preventDefault();
              onSelectTab(matches[0].id);
            }
          }}
        />
      </div>

      <ScrollShadow className="mt-3 flex-1">
        <div className="pb-2 pr-3">
          <nav aria-label="设置导航" className="flex flex-col gap-0.5">
            {matches.map(({ id, label, group, icon: Icon }, index) => {
              const showGroup = matches[index - 1]?.group !== group;
              const active = tab === id;
              return (
                <div key={id}>
                  {showGroup && (
                    <div
                      className={cn(
                        "px-2.5 text-caption font-medium text-content-tertiary",
                        index === 0 ? "mt-1 mb-1.5" : "mt-5 mb-1.5",
                      )}
                    >
                      {group}
                    </div>
                  )}
                  <NavigationItem
                    aria-current={active ? "page" : undefined}
                    onClick={() => onSelectTab(id)}
                  >
                    <Icon aria-hidden="true" />
                    <span className="truncate">{label}</span>
                  </NavigationItem>
                </div>
              );
            })}
            {!matches.length && (
              <p className="px-2.5 py-3 text-caption text-content-tertiary">未找到设置</p>
            )}
          </nav>
        </div>
      </ScrollShadow>
    </div>
  );
}

export interface SettingsContentProps {
  tab: SettingsTab;
  onSelectTab: (tab: SettingsTab) => void;
  notes: NotesStore;
  memorySessions: ArchivedSessionsProps["sessions"];
  onMemorySource: (id: string) => void;
  onOpenNotebook: () => void;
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
  notes,
  memorySessions,
  onMemorySource,
  onOpenNotebook,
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
      className="flex min-h-0 min-w-0 @container/prefs flex-1 flex-col bg-surface-base"
    >
      <div className="h-10 shrink-0" data-tauri-drag-region />

      {tab === "usage" ? (
        <div className="sl-code-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-10 @2xl/prefs:px-10">
          <div className="mx-auto w-full max-w-260">
            <UsageSettings />
          </div>
        </div>
      ) : (
        <div
          className={cn(
            "min-h-0 flex-1 px-5 text-ui @2xl/prefs:px-10",
            fillHeight
              ? "flex flex-col overflow-hidden pb-8"
              : "sl-code-scroll overflow-y-auto pb-12",
          )}
        >
          <div
            className={cn(
              "mx-auto w-full max-w-180 pt-2",
              fillHeight && "flex min-h-0 flex-1 flex-col",
            )}
          >
            {agent && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setEditing(undefined)}
                className="mb-3 -ml-2 w-fit"
              >
                <ArrowLeft aria-hidden="true" />
                返回环境健康
              </Button>
            )}
            <h1 className="text-title text-content-primary">
              {agent ? "添加 ACP" : currentTab?.label}
            </h1>
            <p
              className={cn(
                "text-caption leading-5 text-content-secondary",
                tab === "health" ? "mt-2.5 mb-7" : "mt-2 mb-5",
              )}
            >
              {agent
                ? "从本机检测到的 CLI 中选择一个，设置新对话使用的模型。"
                : currentTab?.description}
            </p>

            {tab === "shortcuts" ? (
              <ShortcutSettings runningSubmitMode={runningSubmitMode} />
            ) : tab === "memory" ? (
              <MemorySettings projects={archive.projects} sessions={memorySessions} onSource={onMemorySource} />
            ) : tab === "notes" ? (
              <NotebookSettings
                key={tab}
                store={notes}
                onOpenNotebook={onOpenNotebook}
                captureKeys={formatKeys(binding("captureNote", shortcutKeys))}
                onOpenShortcuts={() => onSelectTab("shortcuts")}
              />
            ) : tab === "notifications" ? (
              <NotificationSettings />
            ) : tab === "chat" ? (
              <div className="space-y-4">
                <SettingsGroup>
                  <SettingRow
                    label="回复中回车键行为"
                    description={runningSubmitMode === "queue"
                      ? "新消息会等当前回复完成后再发送。使用备用键可以立即打断并发送。"
                      : "新消息会立即打断当前回复。使用备用键可以将消息加入队列。"}
                  >
                    <SegmentedControl
                      label="回复中回车键行为"
                      name="runningSubmitMode"
                      options={runningSubmitModes}
                      value={runningSubmitMode}
                      onValueChange={onRunningSubmitMode}
                    />
                  </SettingRow>
                </SettingsGroup>
                {chromiumMode && <ChromiumSetting />}
                <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                  <p className="flex flex-wrap items-center gap-1.5 text-caption text-content-secondary">
                    主发送键 <Kbd>{formatKeys(binding("send", shortcutKeys))}</Kbd>
                    <span className="ml-2">备用键</span>
                    <Kbd>{formatKeys(binding("sendAlternate", shortcutKeys))}</Kbd>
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
              <AppearanceSettings
                theme={theme}
                setTheme={setTheme}
                menuStyle={menuStyle}
                onMenuStyle={onMenuStyle}
              />
            ) : agent && editing ? (
              <>
                <SettingsGroup>
                  <SettingRow label="本地 CLI" htmlFor="settings-agent">
                    <NativeSelect
                      id="settings-agent"
                      className="w-48"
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
                    </NativeSelect>
                  </SettingRow>
                  <SettingRow label="默认模型" htmlFor="settings-model">
                    {menu ? (
                      <ActionMenu
                        key={editing}
                        align="end"
                        className={editing === "agy" ? "w-80" : "w-58"}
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
                        <Button
                          variant="outline"
                          id="settings-model"
                          aria-label="默认模型"
                          title={modelLabel}
                          className="w-48"
                        >
                          <span className="flex-1 truncate text-left">{modelLabel}</span>
                          <ChevronDown aria-hidden="true" />
                        </Button>
                      </ActionMenu>
                    ) : (
                      <NativeSelect
                        id="settings-model"
                        className="w-48"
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
                      </NativeSelect>
                    )}
                  </SettingRow>
                  <SettingRow
                    label="设为新聊天默认项"
                    htmlFor="default-agent"
                    description="独立聊天和项目内新聊天都会使用这组配置。"
                  >
                    <Switch
                      id="default-agent"
                      checked={primary}
                      onChange={(e) => setPrimary(e.target.checked)}
                    />
                  </SettingRow>
                </SettingsGroup>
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
                  <span className="mr-auto text-content-secondary">本地 CLI</span>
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
                <SettingsGroup>
                  {!agents.length && (
                    <p className="py-10 text-center text-content-secondary">
                      {busy ? "正在检测本地 CLI…" : "暂未检测到本地 CLI，可通过「添加 ACP」配置连接。"}
                    </p>
                  )}
                  {agents.map((a) => {
                    const key = providerKey(a.provider);
                    const ok = ready.includes(a);
                    return (
                      <NavigationItem
                        key={key}
                        variant="row"
                        onClick={() => (ok ? edit(a) : onDoctor())}
                      >
                        <CliBrandLogo provider={a.provider} size={18} />
                        <span className="mr-auto truncate font-medium">
                          {a.displayName}
                        </span>
                        {current === key && (
                          <span className="max-w-44 truncate rounded-control bg-surface-muted px-2 py-1 text-caption">
                            默认 ·{" "}
                            {options.defaults.models[key]?.name ??
                              "CLI 默认模型"}
                          </span>
                        )}
                        <span
                          className={cn(
                            "size-1.5 rounded-pill",
                            ok ? "bg-status-success" : "bg-status-warning",
                          )}
                        />
                        {ok ? "ACP 已就绪" : "待配置"}
                      </NavigationItem>
                    );
                  })}
                </SettingsGroup>
                <Button variant="link" size="sm" className="mt-3 -ml-2" onClick={onDoctor}>
                  详细诊断与自定义 ACP…
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

const runningSubmitModes = [
  ["queue", "加入队列"],
  ["interrupt", "引导打断"],
] as const;

function ChromiumSetting() {
  const [enabled, setEnabled] = useState(nextChromiumMode);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function change(value: boolean) {
    setSaving(true);
    setError("");
    try {
      await setChromiumMode(value);
      setEnabled(value);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setSaving(false);
    }
  }
  return (
    <SettingsGroup>
      <SettingRow
        label="原生 Chromium（实验）"
        htmlFor="native-chromium"
        description={error || chromiumMode?.reason || (enabled !== chromiumMode?.active
          ? "重新启动应用后生效。请先保存网页中未提交的内容。"
          : "按对话保留预览，按项目隔离浏览数据。实验模式使用临时存储。关闭后重启可使用原有浏览器和录屏等工具。")}
      >
        <Switch id="native-chromium" checked={enabled} disabled={saving}
          onChange={(event) => void change(event.target.checked)} />
      </SettingRow>
    </SettingsGroup>
  );
}
