import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  ArrowUpIcon,
  FileCode2Icon,
  MicIcon,
  PlusIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import type {
  AgentHealthStatus,
  AgentProviderId,
  AvailableCommandInfo,
  ContextUsageSnapshot,
  SessionModelInfo,
  SessionModeInfo,
  ThinkingEffortLevel,
} from "@sololab/shared-types";
import { Badge } from "../ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import {
  CliBrandLogo,
  providerDisplayName,
  providerKey,
} from "./AgentStatusBadge";
import { ContextUsageRing } from "./ContextUsageRing";

const EFFORT_LABELS: Record<
  ThinkingEffortLevel,
  { short: string; menu: string }
> = {
  low: { short: "Low", menu: "Low" },
  medium: { short: "Medium", menu: "Medium" },
  high: { short: "High", menu: "High" },
};

const DEFAULT_FALLBACK_MODELS: Record<string, SessionModelInfo[]> = {
  agy: [
    {
      modelId: "gemini-4-neon",
      name: "Gemini 4 Neon",
      badge: "New",
      supportsThinkingEffort: true,
    },
    {
      modelId: "gemini-4-carbon",
      name: "Gemini 4 Carbon",
      supportsThinkingEffort: true,
    },
    {
      modelId: "gemini-4-hydrogen",
      name: "Gemini 4 Hydrogen",
      supportsThinkingEffort: true,
    },
    {
      modelId: "claude-opus-5-5",
      name: "Claude Opus 5.5",
      supportsThinkingEffort: true,
    },
    {
      modelId: "claude-sonnet-5-5",
      name: "Claude Sonnet 5.5",
      supportsThinkingEffort: true,
    },
  ],
  codex: [
    {
      modelId: "gpt-5.3-codex",
      name: "GPT-5.3-Codex",
      badge: "New",
      supportsThinkingEffort: true,
    },
    {
      modelId: "gpt-5.2-codex",
      name: "GPT-5.2-Codex",
      supportsThinkingEffort: true,
    },
    { modelId: "o4-mini", name: "o4-mini", supportsThinkingEffort: true },
  ],
  grok: [
    {
      modelId: "grok-4-coding",
      name: "Grok 4 Coding",
      badge: "New",
      supportsThinkingEffort: true,
    },
    {
      modelId: "grok-4-fast",
      name: "Grok 4 Fast",
      supportsThinkingEffort: true,
    },
  ],
  pi: [
    {
      modelId: "claude-sonnet-4-5",
      name: "Claude Sonnet 4.5",
      supportsThinkingEffort: true,
    },
    {
      modelId: "gpt-5-codex",
      name: "GPT-5 Codex",
      supportsThinkingEffort: true,
    },
  ],
};

const DEFAULT_FALLBACK_MODES: SessionModeInfo[] = [
  {
    id: "default",
    name: "Default",
    description: "修改文件或执行命令前向你确认",
  },
  {
    id: "accept-edits",
    name: "Accept Edits",
    description: "自动接受工作区内文件修改，执行命令前确认",
  },
  {
    id: "auto",
    name: "Auto",
    description: "在沙盒保护下自动执行文件编辑与安全命令",
  },
  {
    id: "plan",
    name: "Plan",
    description: "仅做代码调研与方案规划，不写入任何文件",
  },
];

const DEFAULT_FALLBACK_AGENTS: Array<
  Pick<AgentHealthStatus, "provider" | "displayName" | "acpReady">
> = [
  {
    provider: "agy",
    displayName: "Antigravity (agy acp)",
    acpReady: true,
  },
  {
    provider: "codex",
    displayName: "OpenAI Codex (codex-acp)",
    acpReady: true,
  },
  {
    provider: "grok",
    displayName: "xAI Grok (grok agent stdio)",
    acpReady: true,
  },
  {
    provider: "pi",
    displayName: "Pi Agent (pi-acp)",
    acpReady: true,
  },
];

export interface PromptComposerProps {
  disabled?: boolean;
  running?: boolean;
  placeholder?: string;
  agents: AgentHealthStatus[];
  provider: AgentProviderId;
  models?: SessionModelInfo[];
  currentModelId?: string | null;
  thinkingEffort: ThinkingEffortLevel;
  modes?: SessionModeInfo[];
  currentModeId?: string | null;
  availableCommands?: AvailableCommandInfo[];
  contextUsage?: ContextUsageSnapshot | null;
  attachedFiles?: string[];
  onAttachDemoFile?: () => void;
  onRemoveAttachedFile?: (file: string) => void;
  onSelectProvider: (provider: AgentProviderId) => void;
  onSelectModel: (modelId: string) => void;
  onSelectThinkingEffort: (effort: ThinkingEffortLevel) => void;
  onSelectMode: (modeId: string) => void;
  onSend: (text: string) => void;
  onCancel: () => void;
}

export function PromptComposer({
  disabled = false,
  running = false,
  placeholder,
  agents,
  provider,
  models,
  currentModelId,
  thinkingEffort,
  modes,
  currentModeId,
  availableCommands = [],
  contextUsage,
  attachedFiles = [],
  onAttachDemoFile,
  onRemoveAttachedFile,
  onSelectProvider,
  onSelectModel,
  onSelectThinkingEffort,
  onSelectMode,
  onSend,
  onCancel,
}: PromptComposerProps) {
  const [draft, setDraft] = useState("");
  const [isMultiline, setIsMultiline] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const pKey = providerKey(provider);
  const effectiveAgents = agents.length > 0 ? agents : DEFAULT_FALLBACK_AGENTS;

  const effectiveModels = useMemo(() => {
    if (models && models.length > 0) return models;
    return DEFAULT_FALLBACK_MODELS[pKey] ?? DEFAULT_FALLBACK_MODELS.agy;
  }, [models, pKey]);

  const activeModel = useMemo(
    () =>
      effectiveModels.find((m) => m.modelId === currentModelId) ??
      effectiveModels[0],
    [effectiveModels, currentModelId],
  );

  const effectiveModes = useMemo(
    () => (modes && modes.length > 0 ? modes : DEFAULT_FALLBACK_MODES),
    [modes],
  );

  const activeMode = useMemo(
    () =>
      effectiveModes.find((m) => m.id === currentModeId) ?? effectiveModes[0],
    [effectiveModes, currentModeId],
  );

  // Auto-resize textarea height & detect single-line 50px capsule vs multiline inflation
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "24px";
    const scrollH = el.scrollHeight;
    const clamped = Math.min(180, Math.max(24, scrollH));
    el.style.height = `${clamped}px`;
    setIsMultiline(clamped > 32 || draft.includes("\n"));
  }, [draft]);

  const matchingCommands = useMemo(() => {
    if (
      !draft.startsWith("/") ||
      draft.includes("\n") ||
      availableCommands.length === 0
    ) {
      return [];
    }
    const query = draft.slice(1).split(/\s+/)[0].toLowerCase();
    return availableCommands
      .filter((c) => c.name.toLowerCase().startsWith(query))
      .slice(0, 8);
  }, [availableCommands, draft]);

  useEffect(() => {
    setSlashIndex(0);
  }, [matchingCommands.length]);

  const submit = () => {
    const trimmed = draft.trim();
    if (!trimmed || running || disabled) return;
    setDraft("");
    onSend(trimmed);
  };

  const applySlashCommand = (name: string, hint?: string | null) => {
    setDraft(hint ? `/${name} ` : `/${name}`);
    textareaRef.current?.focus();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (matchingCommands.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSlashIndex((i) => (i + 1) % matchingCommands.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSlashIndex(
          (i) => (i - 1 + matchingCommands.length) % matchingCommands.length,
        );
        return;
      }
      if (e.key === "Tab") {
        e.preventDefault();
        const chosen = matchingCommands[slashIndex];
        if (chosen) applySlashCommand(chosen.name, chosen.inputHint);
        return;
      }
    }

    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const canSend = draft.trim().length > 0 && !disabled && !running;

  return (
    <div className="relative mx-auto flex w-full max-w-[700px] flex-col gap-2">
      {/* Floating ACP Slash Command Autocomplete */}
      {matchingCommands.length > 0 ? (
        <div
          aria-label="ACP 斜杠指令"
          className="sl-menu-popover left-0 right-0"
          role="listbox"
        >
          {matchingCommands.map((cmd, idx) => (
            <button
              aria-selected={idx === slashIndex}
              className="sl-menu-item"
              data-active={idx === slashIndex}
              key={cmd.name}
              onClick={() => applySlashCommand(cmd.name, cmd.inputHint)}
              role="option"
              type="button"
            >
              <code className="font-mono font-semibold text-xs">
                /{cmd.name}
                {cmd.inputHint ? ` <${cmd.inputHint}>` : ""}
              </code>
              {cmd.description ? (
                <span className="truncate text-muted-foreground text-xs">
                  {cmd.description}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}

      {/* Attached Context Chips */}
      {attachedFiles.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 pl-1.5">
          {attachedFiles.map((file) => (
            <Badge
              className="gap-1.5 rounded-[7px] border-border bg-card px-2 py-0.5 font-mono font-normal text-[11.5px] text-muted-foreground"
              key={file}
              variant="outline"
            >
              <FileCode2Icon className="size-3 shrink-0" />
              <span>{file}</span>
              {onRemoveAttachedFile ? (
                <button
                  aria-label={`移除附件 ${file}`}
                  className="inline-flex cursor-pointer text-muted-foreground hover:text-foreground"
                  onClick={() => onRemoveAttachedFile(file)}
                  type="button"
                >
                  <XIcon className="size-3" />
                </button>
              ) : null}
            </Badge>
          ))}
        </div>
      ) : null}

      {/* Concentric Capsule Input Box: 50px single-line pill by default, inflates naturally on multiline */}
      <form
        onClick={() => textareaRef.current?.focus()}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        style={{
          alignItems: "flex-end",
          background: "var(--color-bg-composer)",
          border: "1px solid var(--color-border-composer)",
          borderRadius: isMultiline ? "20px" : "var(--radius-pill)",
          cursor: "text",
          display: "flex",
          gap: "10px",
          minHeight: "50px",
          padding: "9px 9px 9px 14px",
          transition:
            "border-color 140ms ease-out, border-radius 140ms ease-out",
        }}
      >
        <button
          aria-label="附加上下文文件或图片"
          className="sl-icon-btn"
          onClick={(e) => {
            e.stopPropagation();
            onAttachDemoFile?.();
          }}
          style={{
            borderRadius: "999px",
            flexShrink: 0,
            height: "30px",
            width: "30px",
          }}
          title="附加上下文文件"
          type="button"
        >
          <PlusIcon size={17} strokeWidth={1.75} />
        </button>

        <textarea
          aria-label="向当前 Coding CLI 发送指令"
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            placeholder ??
            `随心输入，或输入 / 调用 ${providerDisplayName(provider)} 指令…`
          }
          ref={textareaRef}
          rows={1}
          spellCheck={false}
          style={{
            background: "transparent",
            border: "none",
            color: "var(--color-text-primary)",
            flex: 1,
            fontFamily: "var(--font-ui-sans)",
            fontSize: "14px",
            height: "24px",
            lineHeight: "20px",
            marginBottom: "3px",
            maxHeight: "180px",
            minWidth: 0,
            outline: "none",
            padding: "3px 0",
            resize: "none",
          }}
          value={draft}
        />

        <div className="inline-flex shrink-0 items-center gap-1.5">
          <button
            aria-label="语音输入"
            className="sl-icon-btn"
            onClick={(e) => e.stopPropagation()}
            style={{ borderRadius: "999px", height: "30px", width: "30px" }}
            title="语音输入（预留）"
            type="button"
          >
            <MicIcon size={15.5} strokeWidth={1.75} />
          </button>

          {running ? (
            <button
              aria-label="中断当前回合"
              onClick={(e) => {
                e.stopPropagation();
                onCancel();
              }}
              style={{
                alignItems: "center",
                background: "var(--color-send-active-bg)",
                border: "none",
                borderRadius: "999px",
                color: "var(--color-send-active-fg)",
                cursor: "pointer",
                display: "inline-flex",
                height: "32px",
                justifyContent: "center",
                width: "32px",
              }}
              title="停止生成 (session/cancel)"
              type="button"
            >
              <SquareIcon fill="currentColor" size={11.5} strokeWidth={0} />
            </button>
          ) : (
            <button
              aria-label="发送消息"
              disabled={!canSend}
              onClick={(e) => e.stopPropagation()}
              style={{
                alignItems: "center",
                background: canSend
                  ? "var(--color-send-active-bg)"
                  : "var(--color-send-disabled-bg)",
                border: "none",
                borderRadius: "999px",
                color: canSend
                  ? "var(--color-send-active-fg)"
                  : "var(--color-send-disabled-fg)",
                cursor: canSend ? "pointer" : "default",
                display: "inline-flex",
                height: "32px",
                justifyContent: "center",
                transition: "background-color 130ms ease-out, color 130ms ease-out",
                width: "32px",
              }}
              title="发送 (Enter)"
              type="submit"
            >
              <ArrowUpIcon size={16} strokeWidth={2.2} />
            </button>
          )}
        </div>
      </form>

      {/* External Bottom Control Bar: [CLI Logo] [Model + Effort] [Approval Mode] ... [Context Ring] */}
      <div className="flex min-h-[26px] items-center justify-between px-1.5">
        <div className="flex items-center gap-1">
          {/* 1. Radix CLI Picker Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                aria-label="切换 Coding CLI"
                className="sl-footer-trigger"
                title={`当前 CLI: ${providerDisplayName(provider)}`}
                type="button"
              >
                <CliBrandLogo provider={provider} size={16} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-64" side="top">
              <DropdownMenuLabel>Coding CLI 引擎</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                onValueChange={(val) => {
                  const matched = effectiveAgents.find(
                    (a) => providerKey(a.provider) === val,
                  );
                  if (matched) onSelectProvider(matched.provider);
                }}
                value={pKey}
              >
                {effectiveAgents.map((ag) => {
                  const key = providerKey(ag.provider);
                  return (
                    <DropdownMenuRadioItem
                      className="py-2 text-[12.5px]"
                      key={key}
                      value={key}
                    >
                      <CliBrandLogo provider={ag.provider} size={16} />
                      <span className="truncate">{ag.displayName}</span>
                      <span
                        className="ml-auto size-1.5 shrink-0 rounded-full"
                        style={{
                          background: ag.acpReady
                            ? "var(--color-status-ready)"
                            : "var(--color-status-warn)",
                        }}
                        title={ag.acpReady ? "ACP 就绪" : "待配置"}
                      />
                    </DropdownMenuRadioItem>
                  );
                })}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* 2. Radix Searchless Model Picker + Right-Side Cascading Thinking Effort Submenu */}
          <DropdownMenu onOpenChange={setModelMenuOpen} open={modelMenuOpen}>
            <DropdownMenuTrigger asChild>
              <button
                aria-label="选择模型与思考强度"
                className="sl-footer-trigger"
                type="button"
              >
                <span className="font-medium text-foreground">
                  {activeModel?.name ?? "默认模型"}
                </span>
                <span className="text-muted-foreground">
                  {EFFORT_LABELS[thinkingEffort].short}
                </span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-72" side="top">
              <DropdownMenuLabel>Model</DropdownMenuLabel>
              {effectiveModels.map((m) => {
                const isCurrent = m.modelId === activeModel?.modelId;
                return (
                  <DropdownMenuSub key={m.modelId}>
                    <DropdownMenuSubTrigger
                      className="py-2 text-[12.5px]"
                      onClick={() => {
                        onSelectModel(m.modelId);
                        setModelMenuOpen(false);
                      }}
                    >
                      <span
                        className={
                          isCurrent
                            ? "font-semibold text-foreground"
                            : "font-normal text-foreground"
                        }
                      >
                        {m.name}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {EFFORT_LABELS[thinkingEffort].short}
                      </span>
                      {m.badge ? (
                        <Badge
                          className="rounded-full px-1.5 py-0 text-[10px] font-normal"
                          variant="secondary"
                        >
                          {m.badge}
                        </Badge>
                      ) : null}
                    </DropdownMenuSubTrigger>

                    <DropdownMenuSubContent className="min-w-40">
                      <DropdownMenuLabel>Thinking effort</DropdownMenuLabel>
                      <DropdownMenuRadioGroup
                        onValueChange={(lvl) => {
                          onSelectModel(m.modelId);
                          onSelectThinkingEffort(lvl as ThinkingEffortLevel);
                          setModelMenuOpen(false);
                        }}
                        value={isCurrent ? thinkingEffort : ""}
                      >
                        {(
                          ["low", "medium", "high"] as ThinkingEffortLevel[]
                        ).map((lvl) => (
                          <DropdownMenuRadioItem
                            className="py-1.5 text-[12.5px]"
                            key={lvl}
                            value={lvl}
                          >
                            <span>{EFFORT_LABELS[lvl].menu}</span>
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* 3. Radix Approval Mode Picker */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                aria-label="选择默认审批模式"
                className="sl-footer-trigger"
                type="button"
              >
                <span>{activeMode?.name ?? "Default"}</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-72" side="top">
              <DropdownMenuLabel>审批与执行模式</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                onValueChange={onSelectMode}
                value={activeMode?.id ?? "default"}
              >
                {effectiveModes.map((mode) => (
                  <DropdownMenuRadioItem
                    className="items-start py-2"
                    key={mode.id}
                    value={mode.id}
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="font-medium text-[12.5px] text-foreground">
                        {mode.name}
                      </span>
                      {mode.description ? (
                        <span className="text-[11.5px] leading-snug text-muted-foreground">
                          {mode.description}
                        </span>
                      ) : null}
                    </div>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Right: Official AI Elements Context Window Occupancy Ring + HoverCard */}
        <ContextUsageRing usage={contextUsage} />
      </div>
    </div>
  );
}
