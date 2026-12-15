import { Terminal } from "lucide-react";
import { AgentStatusBadge } from "@sololab/ui";
import type { AgentHealthStatus } from "@sololab/shared-types";

export interface SessionStageProps {
  agents: AgentHealthStatus[];
  loading: boolean;
}

export function SessionStage({ agents, loading }: SessionStageProps) {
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
      <header
        data-tauri-drag-region
        style={{
          height: "48px",
          padding: "0 18px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderBottom: "1px solid var(--color-border-subtle)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            fontSize: "13px",
            fontWeight: 500,
            color: "var(--color-text-secondary)",
          }}
        >
          <Terminal size={15} strokeWidth={1.75} />
          <span>ACP 统一会话舞台</span>
        </div>
        <span
          className="tabular-nums"
          style={{
            fontSize: "12px",
            color: "var(--color-text-muted)",
            fontFamily: "var(--font-mono)",
          }}
        >
          Protocol: ACP v1 (stdio JSON-RPC 2.0)
        </span>
      </header>

      <div
        style={{
          flex: 1,
          padding: "32px 28px",
          maxWidth: "760px",
          width: "100%",
          margin: "0 auto",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: "20px",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          <h1
            style={{
              margin: 0,
              fontSize: "20px",
              fontWeight: 600,
              letterSpacing: "-0.02em",
              color: "var(--color-text-primary)",
            }}
          >
            Monorepo 基础骨架已就绪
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
            所有调用均严格通过标准 ACP stdio 子进程协议完成，不读取任何私有凭证。下方为已挂载至 Rust 核心注册表的四大预设 Coding CLI：
          </p>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
            gap: "10px",
          }}
        >
          {loading
            ? null
            : agents.map((agent) => (
                <AgentStatusBadge
                  key={
                    typeof agent.provider === "string"
                      ? agent.provider
                      : agent.provider.custom
                  }
                  agent={agent}
                />
              ))}
        </div>
      </div>
    </main>
  );
}
