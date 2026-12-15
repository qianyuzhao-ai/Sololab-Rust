import type { AgentHealthStatus } from "@sololab/shared-types";

export interface AgentStatusBadgeProps {
  agent: AgentHealthStatus;
}

export function AgentStatusBadge({ agent }: AgentStatusBadgeProps) {
  const statusLabel = agent.acpReady
    ? "ACP 就绪"
    : agent.cliInstalled
      ? "待配置适配器"
      : "待探测";

  const dotColor = agent.acpReady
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
      <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
        <span
          style={{
            fontSize: "13px",
            fontWeight: 500,
            color: "var(--color-text-primary)",
          }}
        >
          {agent.displayName}
        </span>
        <code
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: "11.5px",
            color: "var(--color-text-secondary)",
          }}
        >
          {[agent.acpCommand, ...agent.acpArgs].join(" ")}
        </code>
      </div>
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "6px",
          fontSize: "12px",
          color: "var(--color-text-secondary)",
          whiteSpace: "nowrap",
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
