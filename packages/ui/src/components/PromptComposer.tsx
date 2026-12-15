import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  ArrowUp,
  Check,
  ChevronRight,
  FileCode2,
  Mic,
  Plus,
  Square,
  X,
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
import {
  CliBrandLogo,
  providerDisplayName,
  providerKey,
} from "./AgentStatusBadge";
import { ContextUsageRing } from "./ContextUsageRing";

type OpenMenuKind = "cli" | "model" | "mode" | null;

const EFFORT_LABELS: Record<ThinkingEffortLevel, { short: string; menu: string }> = {
  low: { short: "Low", menu: "Low" },
  medium: { short: "Medium", menu: "Medium" },
  high: { short: "High", menu: "High" },
};

const DEFAULT_FALLBACK_MODELS: Record<string, SessionModelInfo[]> = {
  agy: [
    { modelId: "gemini-4-neon", name: "Gemini 4 Neon", badge: "New", supportsThinkingEffort: true },
    { modelId: "gemini-4-carbon", name: "Gemini 4 Carbon", supportsThinkingEffort: true },
    { modelId: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen", supportsThinkingEffort: true },
    { modelId: "claude-opus-5-5", name: "Claude Opus 5.5", supportsThinkingEffort: true },
    { modelId: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", supportsThinkingEffort: true },
  ],
  codex: [
    { modelId: "gpt-5.3-codex", name: "GPT-5.3-Codex", badge: "New", supportsThinkingEffort: true },
    { modelId: "gpt-5.2-codex", name: "GPT-5.2-Codex", supportsThinkingEffort: true },
    { modelId: "o4-mini", name: "o4-mini", supportsThinkingEffort: true },
  ],
  grok: [
    { modelId: "grok-4-coding", name: "Grok 4 Coding", badge: "New", supportsThinkingEffort: true },
    { modelId: "grok-4-fast", name: "Grok 4 Fast", supportsThinkingEffort: true },
  ],
  pi: [
    { modelId: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", supportsThinkingEffort: true },
    { modelId: "gpt-5-codex", name: "GPT-5 Codex", supportsThinkingEffort: true },
  ],
};

const DEFAULT_FALLBACK_MODES: SessionModeInfo[] = [
  { id: "default", name: "Default", description: "修改文件或执行命令前向你确认" },
  { id: "accept-edits", name: "Accept Edits", description: "自动接受工作区内文件修改，执行命令前确认" },
  { id: "auto", name: "Auto", description: "在沙盒保护下自动执行文件编辑与安全命令" },
  { id: "plan", name: "Plan", description: "仅做代码调研与方案规划，不写入任何文件" },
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
  const [openMenu, setOpenMenu] = useState<OpenMenuKind>(null);
  const [hoveredModelId, setHoveredModelId] = useState<string | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const pKey = providerKey(provider);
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

  // Auto-resize textarea height & detect single-line capsule vs multiline inflation
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "24px";
    const scrollH = el.scrollHeight;
    const clamped = Math.min(180, Math.max(24, scrollH));
    el.style.height = `${clamped}px`;
    setIsMultiline(clamped > 32 || draft.includes("\n"));
  }, [draft]);

  // Close menus on outside click or Escape
  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKey = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === "Escape") setOpenMenu(null);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  const matchingCommands = useMemo(() => {
    if (!draft.startsWith("/") || draft.includes("\n") || availableCommands.length === 0) {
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
  const submenuTargetId = hoveredModelId ?? activeModel?.modelId ?? null;

  return (
    <div
      ref={rootRef}
      style={{
        position: "relative",
        width: "100%",
        maxWidth: "700px",
        margin: "0 auto",
        display: "flex",
        flexDirection: "column",
        gap: "8px",
      }}
    >
      {/* Floating Slash Command List */}
      {matchingCommands.length > 0 ? (
        <div
          role="listbox"
          aria-label="ACP 斜杠指令"
          className="sl-menu-popover"
          style={{ left: 0, right: 0 }}
        >
          {matchingCommands.map((cmd, idx) => (
            <button
              key={cmd.name}
              type="button"
              role="option"
              aria-selected={idx === slashIndex}
              className="sl-menu-item"
              data-active={idx === slashIndex}
              onClick={() => applySlashCommand(cmd.name, cmd.inputHint)}
            >
              <code
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: "12px",
                  fontWeight: 600,
                }}
              >
                /{cmd.name}
                {cmd.inputHint ? ` <${cmd.inputHint}>` : ""}
              </code>
              {cmd.description ? (
                <span
                  style={{
                    fontSize: "12px",
                    color: "var(--color-text-secondary)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {cmd.description}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}

      {/* Attached Context Chips (when user adds context files) */}
      {attachedFiles.length > 0 ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", paddingLeft: "6px" }}>
          {attachedFiles.map((file) => (
            <span
              key={file}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                padding: "3px 8px",
                borderRadius: "7px",
                background: "var(--color-bg-card)",
                border: "1px solid var(--color-border-subtle)",
                fontFamily: "var(--font-mono)",
                fontSize: "11.5px",
                color: "var(--color-text-secondary)",
              }}
            >
              <FileCode2 size={12} strokeWidth={1.75} />
              <span>{file}</span>
              {onRemoveAttachedFile ? (
                <button
                  type="button"
                  onClick={() => onRemoveAttachedFile(file)}
                  aria-label={`移除附件 ${file}`}
                  style={{
                    display: "inline-flex",
                    padding: 0,
                    border: "none",
                    background: "transparent",
                    color: "var(--color-text-muted)",
                    cursor: "pointer",
                  }}
                >
                  <X size={12} />
                </button>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}

      {/* Concentric Capsule Input Box: 50px single-line pill by default, inflates naturally on multiline */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        onClick={() => textareaRef.current?.focus()}
        style={{
          minHeight: "50px",
          padding: "9px 9px 9px 14px",
          borderRadius: isMultiline ? "20px" : "var(--radius-pill)",
          border: "1px solid var(--color-border-composer)",
          background: "var(--color-bg-composer)",
          display: "flex",
          alignItems: "flex-end",
          gap: "10px",
          cursor: "text",
          transition: "border-color 140ms ease-out, border-radius 140ms ease-out",
        }}
      >
        <button
          type="button"
          className="sl-icon-btn"
          onClick={(e) => {
            e.stopPropagation();
            onAttachDemoFile?.();
          }}
          aria-label="附加上下文文件或图片"
          title="附加上下文文件"
          style={{ width: "30px", height: "30px", borderRadius: "999px", flexShrink: 0 }}
        >
          <Plus size={17} strokeWidth={1.75} />
        </button>

        <textarea
          ref={textareaRef}
          rows={1}
          disabled={disabled}
          spellCheck={false}
          aria-label="向当前 Coding CLI 发送指令"
          placeholder={
            placeholder ??
            `随心输入，或输入 / 调用 ${providerDisplayName(provider)} 指令…`
          }
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          style={{
            flex: 1,
            minWidth: 0,
            height: "24px",
            maxHeight: "180px",
            padding: "3px 0",
            marginBottom: "3px",
            resize: "none",
            border: "none",
            outline: "none",
            background: "transparent",
            color: "var(--color-text-primary)",
            fontFamily: "var(--font-sans)",
            fontSize: "14px",
            lineHeight: "20px",
          }}
        />

        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            className="sl-icon-btn"
            onClick={(e) => e.stopPropagation()}
            aria-label="语音输入"
            title="语音输入（预留）"
            style={{ width: "30px", height: "30px", borderRadius: "999px" }}
          >
            <Mic size={15.5} strokeWidth={1.75} />
          </button>

          {running ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCancel();
              }}
              aria-label="中断当前回合"
              title="停止生成 (session/cancel)"
              style={{
                width: "32px",
                height: "32px",
                borderRadius: "999px",
                border: "none",
                background: "var(--color-send-active-bg)",
                color: "var(--color-send-active-fg)",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
              }}
            >
              <Square size={11.5} fill="currentColor" strokeWidth={0} />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!canSend}
              onClick={(e) => e.stopPropagation()}
              aria-label="发送消息"
              title="发送 (Enter)"
              style={{
                width: "32px",
                height: "32px",
                borderRadius: "999px",
                border: "none",
                background: canSend
                  ? "var(--color-send-active-bg)"
                  : "var(--color-send-disabled-bg)",
                color: canSend
                  ? "var(--color-send-active-fg)"
                  : "var(--color-send-disabled-fg)",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: canSend ? "pointer" : "default",
                transition: "background-color 130ms ease-out, color 130ms ease-out",
              }}
            >
              <ArrowUp size={16} strokeWidth={2.2} />
            </button>
          )}
        </div>
      </form>

      {/* External Bottom Control Bar: [CLI Logo] [Model + Effort] [Approval Mode] ... [Context Ring] */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 6px",
          minHeight: "26px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
          {/* 1. CLI Picker Trigger + Popover */}
          <div style={{ position: "relative" }}>
            <button
              type="button"
              className="sl-footer-trigger"
              data-open={openMenu === "cli"}
              onClick={() => setOpenMenu((m) => (m === "cli" ? null : "cli"))}
              aria-label="切换 Coding CLI"
              title={`当前 CLI: ${providerDisplayName(provider)}`}
            >
              <CliBrandLogo provider={provider} size={16} />
            </button>

            {openMenu === "cli" ? (
              <div
                role="menu"
                aria-label="选择 Coding CLI"
                className="sl-menu-popover"
                style={{ left: 0, minWidth: "256px" }}
              >
                <div
                  style={{
                    padding: "4px 10px 3px",
                    fontSize: "11px",
                    fontWeight: 600,
                    color: "var(--color-text-muted)",
                  }}
                >
                  Coding CLI 引擎
                </div>
                {(agents.length > 0
                  ? agents
                  : ([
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
                    ] as AgentHealthStatus[])
                ).map((ag) => {
                  const selected = providerKey(ag.provider) === pKey;
                  return (
                    <button
                      key={providerKey(ag.provider)}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      className="sl-menu-item"
                      data-active={selected}
                      onClick={() => {
                        onSelectProvider(ag.provider);
                        setOpenMenu(null);
                      }}
                    >
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "9px",
                          minWidth: 0,
                        }}
                      >
                        <CliBrandLogo provider={ag.provider} size={16} />
                        <span
                          style={{
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            fontWeight: selected ? 600 : 400,
                          }}
                        >
                          {ag.displayName}
                        </span>
                      </span>

                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "6px",
                          flexShrink: 0,
                        }}
                      >
                        <span
                          title={ag.acpReady ? "ACP 就绪" : "待配置"}
                          style={{
                            width: "6px",
                            height: "6px",
                            borderRadius: "999px",
                            background: ag.acpReady
                              ? "var(--color-status-ready)"
                              : "var(--color-status-warn)",
                          }}
                        />
                        {selected ? <Check size={14} strokeWidth={2} /> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          {/* 2. Searchless Model Picker + Cascading Secondary Thinking Effort Submenu */}
          <div style={{ position: "relative" }}>
            <button
              type="button"
              className="sl-footer-trigger"
              data-open={openMenu === "model"}
              onClick={() => {
                setHoveredModelId(activeModel?.modelId ?? null);
                setOpenMenu((m) => (m === "model" ? null : "model"));
              }}
              aria-label="选择模型与思考强度"
            >
              <span style={{ color: "var(--color-text-primary)", fontWeight: 500 }}>
                {activeModel?.name ?? "默认模型"}
              </span>
              <span style={{ color: "var(--color-text-muted)" }}>
                {EFFORT_LABELS[thinkingEffort].short}
              </span>
            </button>

            {openMenu === "model" ? (
              <div
                role="menu"
                aria-label="选择模型"
                className="sl-menu-popover"
                style={{ left: 0, minWidth: "286px" }}
              >
                <div
                  style={{
                    padding: "4px 10px 3px",
                    fontSize: "11px",
                    fontWeight: 600,
                    color: "var(--color-text-muted)",
                  }}
                >
                  Model
                </div>

                {effectiveModels.map((m) => {
                  const isCurrent = m.modelId === activeModel?.modelId;
                  const isSubmenuHost = m.modelId === submenuTargetId;

                  return (
                    <button
                      key={m.modelId}
                      type="button"
                      role="menuitem"
                      className="sl-menu-item"
                      data-active={isSubmenuHost}
                      onMouseEnter={() => setHoveredModelId(m.modelId)}
                      onFocus={() => setHoveredModelId(m.modelId)}
                      onClick={() => {
                        onSelectModel(m.modelId);
                        setOpenMenu(null);
                      }}
                    >
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "7px",
                          minWidth: 0,
                        }}
                      >
                        <span
                          style={{
                            fontWeight: isCurrent ? 600 : 400,
                            color: "var(--color-text-primary)",
                          }}
                        >
                          {m.name}
                        </span>
                        <span
                          style={{
                            fontSize: "12px",
                            color: "var(--color-text-muted)",
                          }}
                        >
                          {EFFORT_LABELS[thinkingEffort].short}
                        </span>
                        {m.badge ? (
                          <span
                            style={{
                              padding: "1px 6px",
                              borderRadius: "999px",
                              background: "var(--color-bg-subtle)",
                              border: "1px solid var(--color-border-subtle)",
                              fontSize: "10.5px",
                              color: "var(--color-text-secondary)",
                            }}
                          >
                            {m.badge}
                          </span>
                        ) : null}
                      </span>

                      <ChevronRight
                        size={14}
                        strokeWidth={1.75}
                        color="var(--color-text-muted)"
                      />
                    </button>
                  );
                })}

                {/* Secondary Cascading Submenu: Thinking Effort (Low / Medium / High) */}
                <div
                  role="menu"
                  aria-label="Thinking effort"
                  className="sl-menu-popover"
                  style={{
                    left: "calc(100% + 6px)",
                    bottom: "auto",
                    top: "12px",
                    minWidth: "162px",
                  }}
                >
                  <div
                    style={{
                      padding: "4px 10px 3px",
                      fontSize: "11px",
                      fontWeight: 600,
                      color: "var(--color-text-muted)",
                    }}
                  >
                    Thinking effort
                  </div>
                  {(["low", "medium", "high"] as ThinkingEffortLevel[]).map(
                    (lvl) => {
                      const active = thinkingEffort === lvl;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          className="sl-menu-item"
                          data-active={active}
                          onClick={() => {
                            if (submenuTargetId) {
                              onSelectModel(submenuTargetId);
                            }
                            onSelectThinkingEffort(lvl);
                            setOpenMenu(null);
                          }}
                        >
                          <span style={{ fontWeight: active ? 600 : 400 }}>
                            {EFFORT_LABELS[lvl].menu}
                          </span>
                          {active ? <Check size={14} strokeWidth={2} /> : null}
                        </button>
                      );
                    },
                  )}
                </div>
              </div>
            ) : null}
          </div>

          {/* 3. Approval Mode Picker */}
          <div style={{ position: "relative" }}>
            <button
              type="button"
              className="sl-footer-trigger"
              data-open={openMenu === "mode"}
              onClick={() => setOpenMenu((m) => (m === "mode" ? null : "mode"))}
              aria-label="选择默认审批模式"
            >
              <span>{activeMode?.name ?? "Default"}</span>
            </button>

            {openMenu === "mode" ? (
              <div
                role="menu"
                aria-label="审批与运行模式"
                className="sl-menu-popover"
                style={{ left: 0, minWidth: "288px" }}
              >
                <div
                  style={{
                    padding: "4px 10px 3px",
                    fontSize: "11px",
                    fontWeight: 600,
                    color: "var(--color-text-muted)",
                  }}
                >
                  审批与执行模式
                </div>
                {effectiveModes.map((mode) => {
                  const selected = mode.id === activeMode?.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      className="sl-menu-item"
                      data-active={selected}
                      onClick={() => {
                        onSelectMode(mode.id);
                        setOpenMenu(null);
                      }}
                      style={{ alignItems: "flex-start", padding: "8px 10px" }}
                    >
                      <div
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: "2px",
                          minWidth: 0,
                        }}
                      >
                        <span
                          style={{
                            fontSize: "12.5px",
                            fontWeight: selected ? 600 : 500,
                            color: "var(--color-text-primary)",
                          }}
                        >
                          {mode.name}
                        </span>
                        {mode.description ? (
                          <span
                            style={{
                              fontSize: "11.5px",
                              lineHeight: 1.4,
                              color: "var(--color-text-muted)",
                            }}
                          >
                            {mode.description}
                          </span>
                        ) : null}
                      </div>
                      {selected ? (
                        <Check
                          size={14}
                          strokeWidth={2}
                          style={{ marginTop: "2px", flexShrink: 0 }}
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>

        {/* Right: Context Window Occupancy Ring */}
        <ContextUsageRing usage={contextUsage} />
      </div>
    </div>
  );
}
