import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  AlertCircle,
  ArrowUp,
  FolderPlus,
  PanelRight,
  Plus,
  ShieldCheck,
  Slash,
  Square,
  X,
} from "lucide-react";
import {
  AgentStatusBadge,
  MarkdownContent,
  PermissionApprovalCard,
  PlanChecklistCard,
  ProviderMonogram,
  ThoughtChainBlock,
  ToolCallCard,
  providerDisplayName,
  providerKey,
} from "@sololab/ui";
import type {
  AgentHealthStatus,
  AgentProviderId,
  WorkspaceProject,
} from "@sololab/shared-types";
import type { SessionViewModel } from "../stores/workbenchStore";

export interface SessionStageProps {
  agents: AgentHealthStatus[];
  activeWorkspace: WorkspaceProject | null;
  activeSession: SessionViewModel | null;
  selectedProvider: AgentProviderId;
  inspectorOpen: boolean;
  totalPendingPermissions: number;
  bannerError: string | null;
  onDismissError: () => void;
  onOpenDoctor: () => void;
  onPickWorkspace: () => void;
  onSelectProvider: (provider: AgentProviderId) => void;
  onNewSession: (provider?: AgentProviderId) => void;
  onSendPrompt: (text: string) => void;
  onCancelTurn: () => void;
  onChangeMode: (modeId: string) => void;
  onChangeModel: (modelId: string) => void;
  onToggleAutoApprove: (enabled: boolean) => void;
  onResolvePermission: (approvalId: string, optionId: string | null) => void;
  onToggleInspector: () => void;
}

export function SessionStage({
  agents,
  activeWorkspace,
  activeSession,
  selectedProvider,
  inspectorOpen,
  totalPendingPermissions,
  bannerError,
  onDismissError,
  onOpenDoctor,
  onPickWorkspace,
  onSelectProvider,
  onNewSession,
  onSendPrompt,
  onCancelTurn,
  onChangeMode,
  onChangeModel,
  onToggleAutoApprove,
  onResolvePermission,
  onToggleInspector,
}: SessionStageProps) {
  const [draft, setDraft] = useState("");
  const [slashIndex, setSlashIndex] = useState(0);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const effectiveProvider = activeSession?.provider ?? selectedProvider;
  const activeAgentInfo = useMemo(
    () =>
      agents.find((a) => providerKey(a.provider) === providerKey(effectiveProvider)) ??
      null,
    [agents, effectiveProvider],
  );

  // Filter slash commands when draft begins with `/`
  const matchingCommands = useMemo(() => {
    const cmds = activeSession?.availableCommands ?? [];
    if (!draft.startsWith("/") || draft.includes("\n") || cmds.length === 0) {
      return [];
    }
    const query = draft.slice(1).split(/\s+/)[0].toLowerCase();
    return cmds.filter((c) => c.name.toLowerCase().startsWith(query)).slice(0, 8);
  }, [activeSession?.availableCommands, draft]);

  useEffect(() => {
    setSlashIndex(0);
  }, [matchingCommands.length]);

  // Keep transcript scrolled to bottom during streaming updates
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 180) {
      el.scrollTop = el.scrollHeight;
    }
  }, [
    activeSession?.id,
    activeSession?.timeline,
    activeSession?.pendingPermissions.length,
  ]);

  const submitDraft = () => {
    const trimmed = draft.trim();
    if (!trimmed || activeSession?.runningTurn) return;
    setDraft("");
    onSendPrompt(trimmed);
  };

  const applySlashCommand = (name: string, hint?: string | null) => {
    const next = hint ? `/${name} ` : `/${name}`;
    setDraft(next);
    textareaRef.current?.focus();
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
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

    if (
      e.key === "Enter" &&
      !e.shiftKey &&
      !e.nativeEvent.isComposing
    ) {
      e.preventDefault();
      submitDraft();
    }
  };

  const diffCount = activeSession?.fileChanges.length ?? 0;

  return (
    <main
      style={{
        flex: 1,
        minWidth: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--color-bg-canvas)",
      }}
    >
      {/* Top Toolbar */}
      <header
        data-tauri-drag-region
        style={{
          height: "48px",
          padding: "0 14px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
          borderBottom: "1px solid var(--color-border-subtle)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "10px",
            minWidth: 0,
          }}
        >
          <span
            style={{
              fontSize: "13px",
              fontWeight: 600,
              color: "var(--color-text-primary)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {activeWorkspace ? activeWorkspace.name : "未选择工作区"}
          </span>

          {/* Agent Provider Switcher */}
          <select
            aria-label="选择 Coding CLI 引擎"
            className="sl-select"
            value={providerKey(effectiveProvider)}
            onChange={(e) => {
              const found = agents.find(
                (a) => providerKey(a.provider) === e.target.value,
              );
              if (!found) return;
              onSelectProvider(found.provider);
              if (activeWorkspace && activeSession) {
                onNewSession(found.provider);
              }
            }}
          >
            {agents.map((a) => (
              <option key={providerKey(a.provider)} value={providerKey(a.provider)}>
                {a.displayName} {a.acpReady ? "" : "(待配置)"}
              </option>
            ))}
          </select>

          {activeWorkspace ? (
            <button
              type="button"
              className="sl-btn sl-btn-ghost"
              onClick={() => onNewSession(effectiveProvider)}
              title="使用当前选中的 CLI 开启新会话"
              style={{ padding: "4px 8px" }}
            >
              <Plus size={13.5} strokeWidth={1.75} />
              <span>新会话</span>
            </button>
          ) : null}
        </div>

        {/* Dynamic ACP Mode / Model / Auto-Approve / Inspector Controls */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            flexShrink: 0,
          }}
        >
          {activeSession?.modes &&
          activeSession.modes.availableModes.length > 0 ? (
            <select
              aria-label="ACP 会话模式"
              className="sl-select"
              value={activeSession.modes.currentModeId}
              onChange={(e) => onChangeMode(e.target.value)}
            >
              {activeSession.modes.availableModes.map((m) => (
                <option key={m.id} value={m.id}>
                  模式: {m.name}
                </option>
              ))}
            </select>
          ) : null}

          {activeSession?.models &&
          activeSession.models.availableModels.length > 0 ? (
            <select
              aria-label="ACP 模型选择"
              className="sl-select"
              value={activeSession.models.currentModelId}
              onChange={(e) => onChangeModel(e.target.value)}
            >
              {activeSession.models.availableModels.map((m) => (
                <option key={m.modelId} value={m.modelId}>
                  {m.name}
                </option>
              ))}
            </select>
          ) : null}

          {activeSession ? (
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                fontSize: "12px",
                color: "var(--color-text-secondary)",
                cursor: "pointer",
                userSelect: "none",
                padding: "0 4px",
              }}
              title="当前会话内自动批准 Agent 的权限请求"
            >
              <input
                type="checkbox"
                checked={activeSession.autoApprove}
                onChange={(e) => onToggleAutoApprove(e.target.checked)}
              />
              <span>自动批准</span>
            </label>
          ) : null}

          <button
            type="button"
            className="sl-btn"
            onClick={onToggleInspector}
            aria-label="切换审查侧栏"
            style={{
              background: inspectorOpen
                ? "var(--color-bg-selected)"
                : "var(--color-bg-elevated)",
            }}
          >
            <PanelRight size={14} strokeWidth={1.75} />
            <span className="tabular-nums">
              审查
              {totalPendingPermissions > 0
                ? ` (${totalPendingPermissions})`
                : diffCount > 0
                  ? ` (${diffCount})`
                  : ""}
            </span>
          </button>
        </div>
      </header>

      {/* Three-Signal Error Banner */}
      {bannerError ? (
        <div
          role="alert"
          style={{
            padding: "9px 16px",
            background: "var(--color-status-danger-soft)",
            borderBottom: "1px solid var(--color-status-danger)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            fontSize: "12.5px",
            color: "var(--color-status-danger)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
            <AlertCircle size={15} strokeWidth={1.75} style={{ flexShrink: 0 }} />
            <span style={{ wordBreak: "break-word" }}>{bannerError}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
            <button
              type="button"
              className="sl-btn"
              onClick={onOpenDoctor}
              style={{ minHeight: "25px", padding: "2px 8px", fontSize: "11.5px" }}
            >
              检查环境
            </button>
            <button
              type="button"
              className="sl-icon-btn"
              aria-label="关闭错误提示"
              onClick={onDismissError}
            >
              <X size={14} strokeWidth={1.75} />
            </button>
          </div>
        </div>
      ) : null}

      {/* Scrollable Transcript Stage */}
      <div
        ref={scrollContainerRef}
        style={{
          flex: 1,
          overflowY: "auto",
          padding: "24px 24px 16px",
        }}
      >
        <div
          style={{
            maxWidth: "760px",
            margin: "0 auto",
            display: "flex",
            flexDirection: "column",
            gap: "16px",
          }}
        >
          {!activeWorkspace ? (
            <div
              style={{
                marginTop: "48px",
                display: "flex",
                flexDirection: "column",
                gap: "18px",
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <h1
                  style={{
                    margin: 0,
                    fontSize: "20px",
                    fontWeight: 600,
                    letterSpacing: "-0.02em",
                  }}
                >
                  选择本地代码仓库开始协作
                </h1>
                <p
                  style={{
                    margin: 0,
                    fontSize: "13.5px",
                    lineHeight: 1.6,
                    maxWidth: "62ch",
                    color: "var(--color-text-secondary)",
                  }}
                >
                  Sololab 通过标准 ACP（Agent Client Protocol v1）stdio 子进程协议调度本机官方 Coding CLI，不提取任何账号 Token，安全零封号风险。
                </p>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <button
                  type="button"
                  className="sl-btn sl-btn-primary"
                  onClick={onPickWorkspace}
                >
                  <FolderPlus size={14} strokeWidth={1.75} />
                  <span>打开项目文件夹…</span>
                </button>
                <button
                  type="button"
                  className="sl-btn"
                  onClick={onOpenDoctor}
                >
                  <ShieldCheck size={14} strokeWidth={1.75} />
                  <span>检查 CLI 与 ACP 桥接器</span>
                </button>
              </div>

              <div
                style={{
                  marginTop: "6px",
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(270px, 1fr))",
                  gap: "10px",
                }}
              >
                {agents.map((agent) => (
                  <AgentStatusBadge
                    key={providerKey(agent.provider)}
                    agent={agent}
                  />
                ))}
              </div>
            </div>
          ) : !activeSession || activeSession.timeline.length === 0 ? (
            <div
              style={{
                marginTop: "36px",
                display: "flex",
                flexDirection: "column",
                gap: "16px",
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "8px",
                  }}
                >
                  <ProviderMonogram provider={effectiveProvider} size={22} />
                  <h2
                    style={{
                      margin: 0,
                      fontSize: "17px",
                      fontWeight: 600,
                      letterSpacing: "-0.015em",
                    }}
                  >
                    {activeWorkspace.name}
                  </h2>
                </div>
                <code
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontSize: "12px",
                    color: "var(--color-text-muted)",
                  }}
                >
                  {activeWorkspace.rootPath}
                </code>
              </div>

              <p
                style={{
                  margin: 0,
                  fontSize: "13.5px",
                  lineHeight: 1.6,
                  maxWidth: "62ch",
                  color: "var(--color-text-secondary)",
                }}
              >
                当前已选引擎{" "}
                <strong>{activeAgentInfo?.displayName ?? providerDisplayName(effectiveProvider)}</strong>
                {activeAgentInfo && !activeAgentInfo.acpReady
                  ? "（尚未安装 ACP 桥接器，请先打开环境中心一键安装）"
                  : "。直接在下方输入框发送任务，Sololab 将自动通过 ACP 握手并流式呈现推理、工具执行与文件 Diff。"}
              </p>

              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                {[
                  "梳理当前仓库目录架构与技术栈",
                  "检查最近一次 git 改动并排查潜在问题",
                  "为关键核心模块补充单元测试",
                ].map((promptText) => (
                  <button
                    key={promptText}
                    type="button"
                    className="sl-btn"
                    onClick={() => {
                      setDraft(promptText);
                      textareaRef.current?.focus();
                    }}
                  >
                    {promptText}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {activeSession.planEntries.length > 0 ? (
                <PlanChecklistCard entries={activeSession.planEntries} />
              ) : null}

              {activeSession.timeline.map((entry) => {
                switch (entry.kind) {
                  case "user":
                    return (
                      <div
                        key={entry.id}
                        style={{
                          alignSelf: "flex-start",
                          width: "100%",
                          maxWidth: "72ch",
                          padding: "11px 14px",
                          borderRadius: "var(--radius-md)",
                          background: "var(--color-bg-subtle)",
                          border: "1px solid var(--color-border-subtle)",
                          fontSize: "13.5px",
                          lineHeight: 1.55,
                          whiteSpace: "pre-wrap",
                          color: "var(--color-text-primary)",
                        }}
                      >
                        {entry.text}
                      </div>
                    );

                  case "thought":
                    return (
                      <ThoughtChainBlock
                        key={entry.id}
                        text={entry.text}
                        streaming={entry.streaming}
                      />
                    );

                  case "tool":
                    return (
                      <ToolCallCard
                        key={entry.id}
                        toolCall={entry.toolCall}
                        terminal={
                          entry.toolCall.terminalId
                            ? activeSession.terminals[entry.toolCall.terminalId]
                            : undefined
                        }
                      />
                    );

                  case "assistant":
                    return (
                      <div
                        key={entry.id}
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: "6px",
                        }}
                      >
                        <div
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "7px",
                            fontSize: "12px",
                            fontWeight: 500,
                            color: "var(--color-text-secondary)",
                          }}
                        >
                          <ProviderMonogram
                            provider={activeSession.provider}
                            size={18}
                          />
                          <span>{providerDisplayName(activeSession.provider)}</span>
                          {entry.streaming ? (
                            <span className="sl-streaming-dot" />
                          ) : null}
                        </div>
                        <MarkdownContent text={entry.text} />
                      </div>
                    );

                  case "error":
                    return (
                      <div
                        key={entry.id}
                        role="alert"
                        style={{
                          maxWidth: "72ch",
                          padding: "10px 12px",
                          borderRadius: "var(--radius-md)",
                          border: "1px solid var(--color-status-danger)",
                          background: "var(--color-status-danger-soft)",
                          color: "var(--color-status-danger)",
                          display: "flex",
                          alignItems: "flex-start",
                          gap: "8px",
                          fontSize: "12.5px",
                          lineHeight: 1.5,
                        }}
                      >
                        <AlertCircle
                          size={15}
                          strokeWidth={1.75}
                          style={{ marginTop: "2px", flexShrink: 0 }}
                        />
                        <span>{entry.message}</span>
                      </div>
                    );
                }
              })}

              {/* Inline Pending Permission Cards inside active conversation */}
              {activeSession.pendingPermissions.map((req) => (
                <PermissionApprovalCard
                  key={req.approvalId}
                  request={req}
                  onSelectOption={onResolvePermission}
                />
              ))}
            </>
          )}
        </div>
      </div>

      {/* Bottom Composer with Dynamic Slash Commands */}
      <div
        style={{
          padding: "10px 20px 16px",
          borderTop: "1px solid var(--color-border-subtle)",
          background: "var(--color-bg-canvas)",
        }}
      >
        <div
          style={{
            position: "relative",
            maxWidth: "760px",
            margin: "0 auto",
          }}
        >
          {/* Floating ACP Slash Command Menu */}
          {matchingCommands.length > 0 ? (
            <div
              role="listbox"
              aria-label="ACP 斜杠指令"
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                bottom: "calc(100% + 8px)",
                zIndex: "var(--z-dropdown)" as unknown as number,
                borderRadius: "var(--radius-md)",
                border: "1px solid var(--color-border-strong)",
                background: "var(--color-bg-elevated)",
                boxShadow: "var(--shadow-popover)",
                padding: "4px",
                display: "flex",
                flexDirection: "column",
                gap: "2px",
              }}
            >
              {matchingCommands.map((cmd, idx) => (
                <button
                  key={cmd.name}
                  type="button"
                  role="option"
                  aria-selected={idx === slashIndex}
                  onClick={() => applySlashCommand(cmd.name, cmd.inputHint)}
                  style={{
                    width: "100%",
                    padding: "7px 10px",
                    borderRadius: "var(--radius-sm)",
                    border: "none",
                    background:
                      idx === slashIndex ? "var(--color-bg-selected)" : "transparent",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "12px",
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <code
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontSize: "12px",
                      fontWeight: 600,
                      color: "var(--color-text-primary)",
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

          <div
            style={{
              borderRadius: "var(--radius-lg)",
              border: "1px solid var(--color-border-strong)",
              background: "var(--color-bg-elevated)",
              padding: "10px 12px 8px",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
            }}
          >
            <textarea
              ref={textareaRef}
              rows={2}
              aria-label="向 Coding CLI 发送 ACP 指令"
              disabled={!activeWorkspace}
              placeholder={
                !activeWorkspace
                  ? "请先在左侧选择工作区目录…"
                  : `通过 ACP 向 ${providerDisplayName(effectiveProvider)} 发送任务（Enter 发送，Shift+Enter 换行，输入 / 唤出指令）…`
              }
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleComposerKeyDown}
              style={{
                width: "100%",
                minHeight: "44px",
                maxHeight: "160px",
                resize: "vertical",
                border: "none",
                outline: "none",
                background: "transparent",
                color: "var(--color-text-primary)",
                fontFamily: "var(--font-sans)",
                fontSize: "13.5px",
                lineHeight: 1.5,
              }}
            />

            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
              }}
            >
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  fontSize: "11.5px",
                  color: "var(--color-text-muted)",
                }}
              >
                <span style={{ fontFamily: "var(--font-mono)" }}>
                  {activeAgentInfo
                    ? [activeAgentInfo.acpCommand, ...activeAgentInfo.acpArgs].join(" ")
                    : "ACP stdio"}
                </span>
                {activeSession && activeSession.availableCommands.length > 0 ? (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "3px" }}>
                    <Slash size={11} strokeWidth={1.75} />
                    <span className="tabular-nums">
                      {activeSession.availableCommands.length} 条指令可用
                    </span>
                  </span>
                ) : null}
              </div>

              {activeSession?.runningTurn ? (
                <button
                  type="button"
                  className="sl-btn sl-btn-danger"
                  onClick={onCancelTurn}
                >
                  <Square size={12} strokeWidth={2} />
                  <span>中断回合</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="sl-btn sl-btn-primary"
                  disabled={!activeWorkspace || !draft.trim()}
                  onClick={submitDraft}
                >
                  <span>发送</span>
                  <ArrowUp size={13.5} strokeWidth={2} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
