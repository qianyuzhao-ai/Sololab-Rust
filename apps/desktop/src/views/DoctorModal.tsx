import { useState, type FormEvent } from "react";
import {
  ActivityIcon,
  AlertCircleIcon,
  CheckCircle2Icon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  SquareTerminalIcon,
  PlusIcon,
  RefreshCwIcon,
  StethoscopeIcon,
  Trash2Icon,
} from "lucide-react";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  ProviderMonogram,
  cn,
  providerKey,
} from "@sololab/ui";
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
  const [installingPkg, setInstallingPkg] = useState<Record<string, boolean>>(
    {},
  );
  const [batchChecking, setBatchChecking] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customCmd, setCustomCmd] = useState("");
  const [customArgs, setCustomArgs] = useState("");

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

    const id =
      name
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "") || crypto.randomUUID().slice(0, 8);
    const args = customArgs.trim().split(/\s+/).filter(Boolean);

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
    <Dialog onOpenChange={(next) => !next && onClose()} open={open}>
      <DialogContent className="flex max-h-[86vh] max-w-[700px] flex-col gap-0 overflow-hidden p-0">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-oreo-border-subtle px-5 py-4 pr-12">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <StethoscopeIcon className="size-4 text-foreground" />
              <span>CLI 与 ACP 环境健康中心</span>
            </DialogTitle>
            <DialogDescription>
              100% 标准 ACP stdio 子进程通信 · 零 Token 提取 · 适配器隔离安装不污染全局环境
            </DialogDescription>
          </DialogHeader>

          <Button
            disabled={batchChecking}
            onClick={() => void handleBatchVerify()}
            size="sm"
            type="button"
          >
            <RefreshCwIcon
              className={cn("size-3.5", batchChecking && "animate-spin")}
            />
            <span>{batchChecking ? "自检中…" : "全量刷新与自检"}</span>
          </Button>
        </div>

        {/* Status Notice */}
        {notice ? (
          <div
            className={cn(
              "flex items-center gap-2 border-b border-oreo-border-subtle px-5 py-2.5 text-xs",
              notice.kind === "err"
                ? "bg-status-error-subtle text-status-error"
                : "bg-oreo-elevated text-foreground",
            )}
            role={notice.kind === "err" ? "alert" : "status"}
          >
            {notice.kind === "err" ? (
              <AlertCircleIcon className="size-4 shrink-0" />
            ) : (
              <CheckCircle2Icon className="size-4 shrink-0 text-status-success" />
            )}
            <span className="flex-1 break-words">{notice.text}</span>
          </div>
        ) : null}

        {/* Agent Cards Body */}
        <div className="sl-code-scroll flex flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
          {agents.length === 0 ? (
            <div className="rounded-oreo-card-sm border border-dashed border-oreo-border p-5 text-center text-xs text-oreo-secondary">
              当前处于浏览器前端预览模式（无 Tauri 宿主进程）。启动{" "}
              <code className="rounded bg-oreo-subtle px-1 py-0.5 font-mono text-[11px]">
                pnpm dev
              </code>{" "}
              后可自动探测本机 AGY / Codex / Grok / Pi CLI 与 ACP 握手状态。
            </div>
          ) : null}

          {agents.map((agent) => {
            const key = providerKey(agent.provider);
            const isProbing = Boolean(probingKeys[key]);
            const pkg = agent.requiresAdapterPkg;
            const isInstalling = pkg ? Boolean(installingPkg[pkg]) : false;
            const isCustom = typeof agent.provider !== "string";

            const badgeVariant =
              agent.handshakeOk === true
                ? "mint"
                : agent.handshakeOk === false
                  ? "destructive"
                  : agent.acpReady
                    ? "mint"
                    : agent.cliInstalled
                      ? "orange"
                      : "secondary";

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
                className="flex flex-col gap-2.5 rounded-oreo-card-sm border border-oreo-border-subtle bg-oreo-base p-3.5"
                key={key}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ProviderMonogram provider={agent.provider} size={22} />
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate text-[13.5px] font-semibold text-foreground">
                        {agent.displayName}
                      </span>
                      <span className="truncate text-[11.5px] text-oreo-secondary">
                        {agent.diagnosticMessage || "等待环境检测"}
                      </span>
                    </div>
                  </div>

                  <Badge variant={badgeVariant}>{badgeLabel}</Badge>
                </div>

                {/* Metadata Grid */}
                <div className="grid grid-cols-1 gap-x-4 gap-y-1.5 rounded-oreo-control bg-oreo-elevated px-3 py-2 font-mono text-[11px] text-oreo-secondary sm:grid-cols-2">
                  <div className="truncate">
                    <span className="text-oreo-tertiary">CLI 路径: </span>
                    {agent.cliPath || "未找到"}
                  </div>
                  <div className="truncate">
                    <span className="text-oreo-tertiary">CLI 版本: </span>
                    {agent.cliVersion || "—"}
                  </div>
                  <div className="truncate">
                    <span className="text-oreo-tertiary">ACP 命令: </span>
                    {[agent.acpCommand, ...agent.acpArgs].join(" ")}
                  </div>
                  <div className="truncate">
                    <span className="text-oreo-tertiary">ACP 服务: </span>
                    {agent.agentServerName
                      ? `${agent.agentServerName}${agent.agentServerVersion ? ` v${agent.agentServerVersion}` : ""}`
                      : agent.acpResolvedPath || "未验证"}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {pkg && !agent.acpReady ? (
                      <Button
                        disabled={isInstalling}
                        onClick={() => void handleInstallAdapter(agent)}
                        size="sm"
                        type="button"
                      >
                        <DownloadIcon className="size-3.5" />
                        <span>
                          {isInstalling
                            ? `正在安装 ${pkg}…`
                            : `一键隔离安装 ${pkg}`}
                        </span>
                      </Button>
                    ) : null}

                    <Button
                      disabled={!agent.acpReady || isProbing}
                      onClick={() => void handleProbeSingle(agent)}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      <ActivityIcon className="size-3.5" />
                      <span>{isProbing ? "握手中…" : "测试 ACP 握手"}</span>
                    </Button>

                    {pkg && agent.acpReady ? (
                      <Button
                        disabled={isInstalling}
                        onClick={() => void handleInstallAdapter(agent)}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        <DownloadIcon className="size-3" />
                        <span>{isInstalling ? "更新中…" : "更新桥接器"}</span>
                      </Button>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {agent.loginCommandHint ? (
                      <>
                        <Button
                          onClick={() =>
                            handleCopyLogin(key, agent.loginCommandHint!)
                          }
                          size="sm"
                          title={`复制官方登录命令: ${agent.loginCommandHint}`}
                          type="button"
                          variant="ghost"
                        >
                          {copiedKey === key ? (
                            <>
                              <CheckIcon className="size-3 text-status-success" />
                              <span>已复制</span>
                            </>
                          ) : (
                            <>
                              <CopyIcon className="size-3" />
                              <span className="font-mono text-[11px]">
                                {agent.loginCommandHint}
                              </span>
                            </>
                          )}
                        </Button>
                        <Button
                          onClick={() =>
                            void handleOpenTerminalLogin(
                              agent.loginCommandHint!,
                            )
                          }
                          size="sm"
                          title="打开 macOS 终端运行官方 CLI 登录流程"
                          type="button"
                          variant="outline"
                        >
                          <SquareTerminalIcon className="size-3" />
                          <span>终端登录</span>
                        </Button>
                      </>
                    ) : null}

                    {isCustom && typeof agent.provider !== "string" ? (
                      <Button
                        onClick={() =>
                          void handleRemoveCustom(
                            (agent.provider as { custom: string }).custom,
                          )
                        }
                        size="sm"
                        type="button"
                        variant="destructive"
                      >
                        <Trash2Icon className="size-3" />
                        <span>移除</span>
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Custom ACP Agent Extension */}
          <div className="flex flex-col gap-2.5 rounded-oreo-card-sm border border-dashed border-oreo-border p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-foreground">
                自定义 ACP Agent 扩展
              </span>
              <Button
                onClick={() => setShowCustomForm((v) => !v)}
                size="sm"
                type="button"
                variant="outline"
              >
                <PlusIcon className="size-3.5" />
                <span>{showCustomForm ? "收起" : "添加自定义 ACP 引擎"}</span>
              </Button>
            </div>

            {showCustomForm ? (
              <form
                className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]"
                onSubmit={handleAddCustomAgent}
              >
                <label className="flex flex-col gap-1 text-[11px] text-oreo-secondary">
                  <span>显示名称</span>
                  <Input
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="如 Claude ACP"
                    required
                    value={customName}
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-oreo-secondary">
                  <span>可执行程序</span>
                  <Input
                    onChange={(e) => setCustomCmd(e.target.value)}
                    placeholder="如 claude-code-acp"
                    required
                    value={customCmd}
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-oreo-secondary">
                  <span>启动参数（可选）</span>
                  <Input
                    onChange={(e) => setCustomArgs(e.target.value)}
                    placeholder="如 --stdio"
                    value={customArgs}
                  />
                </label>
                <Button size="sm" type="submit">
                  保存
                </Button>
              </form>
            ) : null}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
