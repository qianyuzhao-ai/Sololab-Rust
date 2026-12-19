import type { AgentHealthStatus, AgentProviderId } from "@sololab/shared-types";
import agyLogoUrl from "../assets/logos/agy.svg";
import codexLogoUrl from "../assets/logos/codex.svg";
import grokLogoUrl from "../assets/logos/grok.svg";
import piLogoUrl from "../assets/logos/pi.svg";
import { cn } from "../lib/utils";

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
  className,
}: {
  provider: AgentProviderId;
  size?: number;
  className?: string;
}) {
  if (typeof provider === "string") {
    const logoMap: Record<
      "agy" | "codex" | "grok" | "pi",
      { src: string; monochrome: boolean; alt: string }
    > = {
      agy: { src: agyLogoUrl, monochrome: false, alt: "Antigravity" },
      codex: { src: codexLogoUrl, monochrome: true, alt: "Codex" },
      grok: { src: grokLogoUrl, monochrome: true, alt: "Grok" },
      pi: { src: piLogoUrl, monochrome: true, alt: "Pi" },
    };
    const item = logoMap[provider];
    return (
      <img
        data-sl-monochrome={item.monochrome || undefined}
        alt={item.alt}
        aria-hidden="true"
        className={cn(
          "shrink-0 select-none object-contain",
          className,
        )}
        height={size}
        src={item.src}
        style={{ width: size, height: size }}
        width={size}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-tiny border border-line-subtle bg-surface-muted font-mono text-micro font-semibold text-content-secondary select-none",
        className,
      )}
      style={{ width: size, height: size }}
    >
      {providerShortCode(provider).slice(0, 2)}
    </span>
  );
}

export function ProviderMonogram({
  provider,
  size = 18,
  className,
}: {
  provider: AgentProviderId;
  size?: number;
  className?: string;
}) {
  return (
    <CliBrandLogo
      className={className}
      provider={provider}
      size={Math.max(15, size - 2)}
    />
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

  const dotClass =
    agent.handshakeOk === true || agent.acpReady
      ? "bg-status-success"
      : agent.cliInstalled
        ? "bg-status-warning"
        : "bg-content-disabled";

  return (
    <div className="flex items-center justify-between gap-3 rounded-card border border-line-subtle bg-surface-panel px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <CliBrandLogo provider={agent.provider} size={18} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-ui font-medium text-content-primary">
            {agent.displayName}
          </span>
          <code className="truncate font-mono text-meta text-content-tertiary">
            {[agent.acpCommand, ...agent.acpArgs].join(" ")}
          </code>
        </div>
      </div>
      <span className="inline-flex shrink-0 items-center gap-1.5 text-caption whitespace-nowrap text-content-secondary">
        <span
          aria-hidden="true"
          className={cn("size-1.5 rounded-pill", dotClass)}
        />
        {statusLabel}
      </span>
    </div>
  );
}
