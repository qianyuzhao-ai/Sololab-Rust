import { useEffect, useState, type FormEvent } from "react";
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { ProviderMonogram, providerKey } from "@sololab/ui";
import type {
  AgentHealthStatus,
  CustomAgentConfig,
  HostBridge,
} from "@sololab/shared-types";

export interface DoctorModalProps {
  open: boolean;
  agents: AgentHealthStatus[];
  bridge: HostBridge;
  onRefreshAgents: () => Promise<AgentHealthStatus[]>;
  onAgentUpdated: (agent: AgentHealthStatus) => void;
  onClose: () => void;
}

export function DoctorModal({
  open,
  agents,
  bridge,
  onRefreshAgents,
  onAgentUpdated,
  onClose,
}: DoctorModalProps) {
  const [probingKeys, setProbingKeys] = useState<Record<string, boolean>>({});
  const [installingPkg, setInstallingPkg] = useState<Record<string, boolean>>({});
  const [batchChecking, setBatchChecking] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null,
  );

  // Custom ACP Agent form
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customCmd, setCustomCmd] = useState("");
  const [customArgs, setCustomArgs] = useState("");

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleProbeSingle = async (agent: AgentHealthStatus) => {
    const key = providerKey(agent.provider);
    setProbingKeys((prev) => ({ ...prev, [key]: true }));
    setNotice(null);
    try {
      const verified = await bridge.probeAgentHandshake(agent);
      onAgentUpdated(verified);
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setProbingKeys((prev) => ({ ...prev, [key]: false }));
    }
  };

  const handleBatchVerify = async () => {
    setBatchChecking(true);
    setNotice(null);
    try {
      const fresh = await onRefreshAgents();
      const readyOnes = fresh.filter((a) => a.acpReady);
      await Promise.all(
        readyOnes.map(async (agent) => {
          const key = providerKey(agent.provider);
          setProbingKeys((prev) => ({ ...prev, [key]: true }));
          try {
            const verified = await bridge.probeAgentHandshake(agent);
            onAgentUpdated(verified);
          } finally {
            setProbingKeys((prev) => ({ ...prev, [key]: false }));
          }
        }),
      );
      setNotice({
        kind: "ok",
        text: `已完成环境扫描，并对 ${readyOnes.length} 个就绪引擎执行了 ACP initialize 协议握手自检。`,
      });
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBatchChecking(false);
    }
  };

  const handleInstallAdapter = async (agent: AgentHealthStatus) => {
    const pkg = agent.requiresAdapterPkg;
    if (!pkg) return;
    setInstallingPkg((prev) => ({ ...prev, [pkg]: true }));
    setNotice(null);
    try {
      const outcome = await bridge.installAcpAdapter(pkg);
      const refreshed = await onRefreshAgents();
      const target = refreshed.find(
        (a) => providerKey(a.provider) === providerKey(agent.provider),
      );
      if (target && target.acpReady) {
        const verified = await bridge.probeAgentHandshake(target);
        onAgentUpdated(verified);
      }
      setNotice({
        kind: "ok",
        text: `已将 ${outcome.packageName} 隔离安装至 ${outcome.installDir}（未修改全局 npm 环境）。`,
      });
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setInstallingPkg((prev) => ({ ...prev, [pkg]: false }));
    }
  };

  const handleCopyLogin = (key: string, cmd: string) => {
    void navigator.clipboard?.writeText(cmd);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleOpenTerminalLogin = async (cmd: string) => {
    setNotice(null);
    try {
      await bridge.launchCliLoginInTerminal(cmd);
      setNotice({
        kind: "ok",
        text: `已在 macOS 终端中启动官方登录命令 \`${cmd}\`，登录完成后无需配置任何密钥即可在 Sololab 直接调用。`,
      });
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleAddCustomAgent = async (e: FormEvent) => {
    e.preventDefault();
    const name = customName.trim();
    const cmd = customCmd.trim();
    if (!name || !cmd) return;

    const id = name
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || crypto.randomUUID().slice(0, 8);
    const args = customArgs
      .trim()
      .split(/\s+/)
      .filter(Boolean);

    const cfg: CustomAgentConfig = {
      id,
      displayName: name,
      acpCommand: cmd,
      acpArgs: args,
      env: {},
    };

    try {
      await bridge.upsertCustomAgent(cfg);
      await onRefreshAgents();
      setCustomName("");
      setCustomCmd("");
      setCustomArgs("");
      setShowCustomForm(false);
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleRemoveCustom = async (customId: string) => {
    await bridge.removeCustomAgent(customId);
    await onRefreshAgents();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="CLI 与 ACP 环境健康中心"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: "var(--z-modal)" as unknown as number,
        background: "rgba(0, 0, 0, 0.38)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "700px",
          maxHeight: "86vh",
          borderRadius: "var(--radius-lg)",
          background: "var(--color-bg-elevated)",
          border: "1px solid var(--color-border-strong)",
          boxShadow: "var(--shadow-popover)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* Modal Header */}
        <div
          style={{
            padding: "16px 20px",
            borderBottom: "1px solid var(--color-border-subtle)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
            <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
              <ShieldCheck size={17} strokeWidth={1.75} />
              <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 600 }}>
                CLI 与 ACP 环境健康中心
              </h2>
            </div>
            <span style={{ fontSize: "12px", color: "var(--color-text-secondary)" }}>
              100% 标准 ACP stdio 子进程通信 · 零 Token 提取 · 适配器隔离安装不污染全局环境
            </span>
          </div>

          <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
            <button
              type="button"
              className="sl-btn sl-btn-primary"
              disabled={batchChecking}
              onClick={() => void handleBatchVerify()}
            >
              <RefreshCw size={13.5} strokeWidth={1.75} />
              <span>{batchChecking ? "自检中…" : "全量刷新与握手自检"}</span>
            </button>

            <button
              type="button"
              className="sl-icon-btn"
              aria-label="关闭环境健康中心"
              onClick={onClose}
            >
              <X size={16} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {/* Notice Banner */}
        {notice ? (
          <div
            role={notice.kind === "err" ? "alert" : "status"}
            style={{
              padding: "9px 20px",
              borderBottom: "1px solid var(--color-border-subtle)",
              background:
                notice.kind === "err"
                  ? "var(--color-status-danger-soft)"
                  : "var(--color-bg-subtle)",
              color:
                notice.kind === "err"
                  ? "var(--color-status-danger)"
                  : "var(--color-text-primary)",
              display: "flex",
              alignItems: "center",
              gap: "8px",
              fontSize: "12.5px",
            }}
          >
            {notice.kind === "err" ? (
              <AlertCircle size={15} strokeWidth={1.75} style={{ flexShrink: 0 }} />
            ) : (
              <CheckCircle2
                size={15}
                strokeWidth={1.75}
                color="var(--color-status-ready)"
                style={{ flexShrink: 0 }}
              />
            )}
            <span style={{ flex: 1, wordBreak: "break-word" }}>{notice.text}</span>
          </div>
        ) : null}

        {/* Agent Cards Body */}
        <div
          style={{
            flex: 1,
            overflowY: "auto",
            padding: "16px 20px",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
          }}
        >
          {agents.map((agent) => {
            const key = providerKey(agent.provider);
            const isProbing = Boolean(probingKeys[key]);
            const pkg = agent.requiresAdapterPkg;
            const isInstalling = pkg ? Boolean(installingPkg[pkg]) : false;
            const isCustom = typeof agent.provider !== "string";

            const dotColor =
              agent.handshakeOk === true
                ? "var(--color-status-ready)"
                : agent.handshakeOk === false
                  ? "var(--color-status-danger)"
                  : agent.acpReady
                    ? "var(--color-status-ready)"
                    : agent.cliInstalled
                      ? "var(--color-status-warn)"
                      : "var(--color-text-muted)";

            const badgeLabel =
              agent.handshakeOk === true
                ? "ACP 握手通过"
                : agent.handshakeOk === false
                  ? "握手异常"
                  : agent.acpReady
                    ? "ACP 入口就绪"
                    : agent.cliInstalled
                      ? "缺 ACP 桥接器"
                      : "未检测到 CLI";

            return (
              <div
                key={key}
                style={{
                  padding: "13px 15px",
                  borderRadius: "var(--radius-md)",
                  border: "1px solid var(--color-border-subtle)",
                  background: "var(--color-bg-canvas)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                }}
              >
                {/* Top row: name + status pill */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "12px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <ProviderMonogram provider={agent.provider} size={24} />
                    <div style={{ display: "flex", flexDirection: "column", gap: "1px" }}>
                      <span style={{ fontSize: "13.5px", fontWeight: 600 }}>
                        {agent.displayName}
                      </span>
                      <span
                        style={{
                          fontSize: "11.5px",
                          color: "var(--color-text-secondary)",
                        }}
                      >
                        {agent.diagnosticMessage || "等待环境检测"}
                      </span>
                    </div>
                  </div>

                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      fontSize: "12px",
                      fontWeight: 500,
                      color: "var(--color-text-secondary)",
                      whiteSpace: "nowrap",
                    }}
                  >
                    <span
                      style={{
                        width: "7px",
                        height: "7px",
                        borderRadius: "999px",
                        background: dotColor,
                      }}
                    />
                    {badgeLabel}
                  </span>
                </div>

                {/* Metadata Grid */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
                    gap: "6px 14px",
                    padding: "8px 10px",
                    borderRadius: "var(--radius-sm)",
                    background: "var(--color-bg-subtle)",
                    fontSize: "11.5px",
                    fontFamily: "var(--font-mono)",
                    color: "var(--color-text-secondary)",
                  }}
                >
                  <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    <span style={{ color: "var(--color-text-muted)" }}>CLI 路径: </span>
                    {agent.cliPath || "未找到"}
                  </div>
                  <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    <span style={{ color: "var(--color-text-muted)" }}>CLI 版本: </span>
                    {agent.cliVersion || "—"}
                  </div>
                  <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    <span style={{ color: "var(--color-text-muted)" }}>ACP 命令: </span>
                    {[agent.acpCommand, ...agent.acpArgs].join(" ")}
                  </div>
                  <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    <span style={{ color: "var(--color-text-muted)" }}>ACP 服务: </span>
                    {agent.agentServerName
                      ? `${agent.agentServerName}${agent.agentServerVersion ? ` v${agent.agentServerVersion}` : ""}`
                      : agent.acpResolvedPath || "未验证"}
                  </div>
                </div>

                {/* Action Row */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: "8px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "6px" }}>
                    {pkg && !agent.acpReady ? (
                      <button
                        type="button"
                        className="sl-btn sl-btn-primary"
                        disabled={isInstalling}
                        onClick={() => void handleInstallAdapter(agent)}
                      >
                        <Download size={13} strokeWidth={1.75} />
                        <span>
                          {isInstalling ? `正在安装 ${pkg}…` : `一键隔离安装 ${pkg}`}
                        </span>
                      </button>
                    ) : null}

                    <button
                      type="button"
                      className="sl-btn"
                      disabled={!agent.acpReady || isProbing}
                      onClick={() => void handleProbeSingle(agent)}
                    >
                      <Activity size={13} strokeWidth={1.75} />
                      <span>{isProbing ? "握手中…" : "测试 ACP 握手"}</span>
                    </button>

                    {pkg && agent.acpReady ? (
                      <button
                        type="button"
                        className="sl-btn sl-btn-ghost"
                        disabled={isInstalling}
                        onClick={() => void handleInstallAdapter(agent)}
                      >
                        <Download size={12.5} strokeWidth={1.75} />
                        <span>{isInstalling ? "更新中…" : "更新桥接器"}</span>
                      </button>
                    ) : null}
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    {agent.loginCommandHint ? (
                      <>
                        <button
                          type="button"
                          className="sl-btn sl-btn-ghost"
                          onClick={() =>
                            handleCopyLogin(key, agent.loginCommandHint!)
                          }
                          title={`复制官方登录命令: ${agent.loginCommandHint}`}
                        >
                          {copiedKey === key ? (
                            <>
                              <Check size={12.5} strokeWidth={2} />
                              <span>已复制 `{agent.loginCommandHint}`</span>
                            </>
                          ) : (
                            <>
                              <Copy size={12.5} strokeWidth={1.75} />
                              <span>`{agent.loginCommandHint}`</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          className="sl-btn"
                          onClick={() =>
                            void handleOpenTerminalLogin(agent.loginCommandHint!)
                          }
                          title="打开 macOS 终端运行官方 CLI 登录流程"
                        >
                          <ExternalLink size={12.5} strokeWidth={1.75} />
                          <span>终端登录</span>
                        </button>
                      </>
                    ) : null}

                    {isCustom && typeof agent.provider !== "string" ? (
                      <button
                        type="button"
                        className="sl-btn sl-btn-danger"
                        onClick={() =>
                          void handleRemoveCustom(
                            (agent.provider as { custom: string }).custom,
                          )
                        }
                      >
                        <Trash2 size={12.5} strokeWidth={1.75} />
                        <span>移除</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Custom ACP Agent Registration */}
          <div
            style={{
              padding: "12px 14px",
              borderRadius: "var(--radius-md)",
              border: "1px dashed var(--color-border-strong)",
              display: "flex",
              flexDirection: "column",
              gap: "10px",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <span style={{ fontSize: "12.5px", fontWeight: 500 }}>
                自定义 ACP Agent 扩展
              </span>
              <button
                type="button"
                className="sl-btn"
                onClick={() => setShowCustomForm((v) => !v)}
              >
                <Plus size={13} strokeWidth={1.75} />
                <span>{showCustomForm ? "收起" : "添加自定义 ACP 引擎"}</span>
              </button>
            </div>

            {showCustomForm ? (
              <form
                onSubmit={handleAddCustomAgent}
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr 1fr auto",
                  gap: "8px",
                  alignItems: "end",
                }}
              >
                <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "11.5px" }}>
                  <span>显示名称</span>
                  <input
                    type="text"
                    className="sl-input"
                    placeholder="如 Claude ACP"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    required
                  />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "11.5px" }}>
                  <span>可执行程序</span>
                  <input
                    type="text"
                    className="sl-input"
                    placeholder="如 claude-code-acp"
                    value={customCmd}
                    onChange={(e) => setCustomCmd(e.target.value)}
                    required
                  />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "11.5px" }}>
                  <span>启动参数（可选）</span>
                  <input
                    type="text"
                    className="sl-input"
                    placeholder="如 --stdio"
                    value={customArgs}
                    onChange={(e) => setCustomArgs(e.target.value)}
                  />
                </label>
                <button type="submit" className="sl-btn sl-btn-primary">
                  保存
                </button>
              </form>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
