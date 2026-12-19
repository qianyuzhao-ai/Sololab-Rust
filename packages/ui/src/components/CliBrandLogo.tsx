import type { AgentProviderId } from "@sololab/shared-types";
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
