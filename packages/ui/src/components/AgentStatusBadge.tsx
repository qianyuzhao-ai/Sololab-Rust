import type { AgentHealthStatus, AgentProviderId } from "@sololab/shared-types";

export function providerKey(provider: AgentProviderId): string {
  return typeof provider === "string" ? provider : `custom:${provider.custom}`;
}

export function providerShortCode(provider: AgentProviderId): string {
  if (typeof provider !== "string") {
    return provider.custom.slice(0, 3).toUpperCase() || "ACP";
  }
  switch (provider) {
    case "agy":
      return "AGY";
    case "grok":
      return "GRK";
    case "codex":
      return "CDX";
    case "pi":
      return "PI";
  }
}

export function providerDisplayName(provider: AgentProviderId): string {
  if (typeof provider !== "string") {
    return provider.custom;
  }
  switch (provider) {
    case "agy":
      return "AGY";
    case "grok":
      return "Grok";
    case "codex":
      return "Codex";
    case "pi":
      return "Pi";
  }
}

export function ProviderMonogram({
  provider,
  size = 20,
}: {
  provider: AgentProviderId;
  size?: number;
}) {
  const code = providerShortCode(provider);
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        minWidth: `${size + 8}px`,
        height: `${size}px`,
        padding: "0 5px",
        borderRadius: "var(--radius-xs)",
        border: "1px solid var(--color-border-subtle)",
        background: "var(--color-bg-subtle)",
        color: "var(--color-text-secondary)",
        fontFamily: "var(--font-mono)",
        fontSize: "10px",
        fontWeight: 600,
        letterSpacing: "0.03em",
        flexShrink: 0,
      }}
    >
      {code}
    </span>
  );
}

export interface AgentStatusBadgeProps {
  agent: AgentHealthStatus;
}

export function AgentStatusBadge({ agent }: AgentStatusBadgeProps) {
  const statusLabel =
    agent.handshakeOk === true
      ? "握手已验证"
      : agent.acpReady
        ? "ACP 就绪"
        : agent.cliInstalled
          ? "需安装桥接器"
          : "未安装 CLI";

  const dotColor =
    agent.handshakeOk === true || agent.acpReady
      ? "var(--color-status-ready)"
      : agent.cliInstalled
        ? "var(--color-status-warn)"
        : "var(--color-text-muted)";

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "12px",
        padding: "10px 12px",
        borderRadius: "var(--radius-md)",
        background: "var(--color-bg-elevated)",
        border: "1px solid var(--color-border-subtle)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
        <ProviderMonogram provider={agent.provider} size={22} />
        <div style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 }}>
          <span
            style={{
              fontSize: "13px",
              fontWeight: 500,
              color: "var(--color-text-primary)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {agent.displayName}
          </span>
          <code
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "11.5px",
              color: "var(--color-text-secondary)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {[agent.acpCommand, ...agent.acpArgs].join(" ")}
          </code>
        </div>
      </div>
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "6px",
          fontSize: "12px",
          color: "var(--color-text-secondary)",
          whiteSpace: "nowrap",
          flexShrink: 0,
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: "7px",
            height: "7px",
            borderRadius: "999px",
            backgroundColor: dotColor,
          }}
        />
        {statusLabel}
      </span>
    </div>
  );
}
