import { X } from "lucide-react";
import { AgentStatusBadge } from "@sololab/ui";
import type { AgentHealthStatus } from "@sololab/shared-types";

export interface DoctorModalProps {
  open: boolean;
  agents: AgentHealthStatus[];
  onClose: () => void;
}

export function DoctorModal({ open, agents, onClose }: DoctorModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="CLI 与 ACP 环境中心"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: "var(--z-modal)" as unknown as number,
        background: "rgba(0, 0, 0, 0.35)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "560px",
          borderRadius: "var(--radius-lg)",
          background: "var(--color-bg-elevated)",
          border: "1px solid var(--color-border-strong)",
          padding: "20px",
          display: "flex",
          flexDirection: "column",
          gap: "16px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 600 }}>
            CLI 与 ACP 环境健康中心
          </h2>
          <button
            type="button"
            aria-label="关闭环境健康中心"
            onClick={onClose}
            style={{
              width: "32px",
              height: "32px",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              borderRadius: "var(--radius-sm)",
              border: "none",
              background: "transparent",
              color: "var(--color-text-secondary)",
              cursor: "pointer",
            }}
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          {agents.map((agent) => (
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
    </div>
  );
}
