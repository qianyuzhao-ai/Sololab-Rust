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
      return "Antigravity";
    case "grok":
      return "Grok";
    case "codex":
      return "Codex";
    case "pi":
      return "Pi";
  }
}

export function CliBrandLogo({
  provider,
  size = 16,
}: {
  provider: AgentProviderId;
  size?: number;
}) {
  if (typeof provider === "string") {
    switch (provider) {
      case "agy":
        return (
          <svg
            width={size}
            height={size}
            viewBox="0 0 18 18"
            fill="none"
            aria-hidden="true"
            style={{ flexShrink: 0 }}
          >
            <path
              d="M9 2.2L3.4 15.2"
              stroke="#EA4335"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
            <path
              d="M9 2.2L14.6 15.2"
              stroke="#4285F4"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
            <path
              d="M5.6 10.9C7.6 9.3 10.4 9.3 12.4 10.9"
              stroke="#FBBC04"
              strokeWidth="1.9"
              strokeLinecap="round"
            />
          </svg>
        );
      case "codex":
        return (
          <svg
            width={size}
            height={size}
            viewBox="0 0 18 18"
            fill="none"
            aria-hidden="true"
            style={{ flexShrink: 0 }}
          >
            <rect
              x="2.2"
              y="2.2"
              width="13.6"
              height="13.6"
              rx="4"
              stroke="currentColor"
              strokeWidth="1.45"
            />
            <path
              d="M6 6.7L8.5 9L6 11.3"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M9.8 11.3H12.2"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        );
      case "grok":
        return (
          <svg
            width={size}
            height={size}
            viewBox="0 0 18 18"
            fill="none"
            aria-hidden="true"
            style={{ flexShrink: 0 }}
          >
            <circle
              cx="9"
              cy="9"
              r="6.3"
              stroke="currentColor"
              strokeWidth="1.45"
            />
            <path
              d="M4.2 13.8L13.8 4.2"
              stroke="currentColor"
              strokeWidth="1.55"
              strokeLinecap="round"
            />
          </svg>
        );
      case "pi":
        return (
          <svg
            width={size}
            height={size}
            viewBox="0 0 18 18"
            fill="none"
            aria-hidden="true"
            style={{ flexShrink: 0 }}
          >
            <path
              d="M4 5.5H14"
              stroke="#34D399"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
            <path
              d="M6.8 5.5V13.2"
              stroke="#34D399"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
            <path
              d="M11.3 5.5V11.8C11.3 12.8 11.9 13.3 12.9 13.3"
              stroke="#34D399"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
          </svg>
        );
    }
  }

  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: "4px",
        background: "var(--color-bg-subtle)",
        border: "1px solid var(--color-border-subtle)",
        fontFamily: "var(--font-mono)",
        fontSize: "9px",
        fontWeight: 600,
        flexShrink: 0,
      }}
    >
      {providerShortCode(provider).slice(0, 2)}
    </span>
  );
}

export function ProviderMonogram({
  provider,
  size = 18,
}: {
  provider: AgentProviderId;
  size?: number;
}) {
  return <CliBrandLogo provider={provider} size={Math.max(15, size - 2)} />;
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
        background: "var(--color-bg-card)",
        border: "1px solid var(--color-border-subtle)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
        <CliBrandLogo provider={agent.provider} size={18} />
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
