import {
  useCallback,
  useEffect,
  useRef,
  type CSSProperties,
  type PointerEvent,
} from "react";
import { CliBrandLogo } from "@sololab/ui";
import type { UsageProvider } from "@sololab/shared-types";
import { Sparkle } from "lucide-react";

export type BadgeTier = "gold" | "silver" | "bronze";

export interface SubscriptionBadgeMeta {
  tier: BadgeTier;
  planTitle: string;
  badgeLabel: string;
}

const MAX_TILT = 10;

export function resolveSubscriptionBadge(
  provider: UsageProvider,
  rawPlan?: string | null,
): SubscriptionBadgeMeta {
  const normalized = rawPlan?.trim() ?? "";

  if (!normalized) {
    if (provider === "agy") {
      return {
        tier: "bronze",
        planTitle: "Antigravity",
        badgeLabel: "ANTIGRAVITY",
      };
    }
    return {
      tier: "bronze",
      planTitle: "—",
      badgeLabel: provider.toUpperCase(),
    };
  }

  const lower = normalized.toLowerCase();

  // 20x / Ultra flagship tier -> Gold
  if (/20x|ultra|max|heavy/.test(lower)) {
    const isUltra = /ultra/.test(lower);
    const has20x = /20x/.test(lower);
    const planTitle = isUltra
      ? has20x || provider === "agy"
        ? "AI Ultra 20x"
        : "AI Ultra"
      : /pro/.test(lower)
        ? "Pro 20x"
        : formatPlanTitle(normalized);
    const badgeLabel = isUltra
      ? "ULTRA · 20X"
      : /pro/.test(lower)
        ? "PRO · 20X"
        : `${planTitle.toUpperCase()} · 20X`;
    return { tier: "gold", planTitle, badgeLabel };
  }

  // 5x / Pro tier -> Silver
  if (/5x|prolite|\bpro\b/.test(lower)) {
    const is5x = /5x|prolite/.test(lower);
    const hasAiPrefix = /\bai\b/.test(lower);
    const planTitle = is5x
      ? hasAiPrefix
        ? "AI Pro 5x"
        : "Pro 5x"
      : formatPlanTitle(normalized);
    const badgeLabel = is5x ? "PRO · 5X" : planTitle.toUpperCase();
    return { tier: "silver", planTitle, badgeLabel };
  }

  // Standard / Plus / Team / Free -> Bronze
  const planTitle = formatPlanTitle(normalized);
  const badgeLabel = /\bplus\b/.test(lower) ? "PLUS" : planTitle.toUpperCase();
  return {
    tier: "bronze",
    planTitle,
    badgeLabel,
  };
}

function formatPlanTitle(raw: string): string {
  return raw
    .replace(/[_-]+/g, " ")
    .replace(/\b([a-z])/g, (_, ch: string) => ch.toUpperCase())
    .replace(/\bAi\b/g, "AI")
    .replace(/\b(\d+)X\b/g, "$1x");
}

export function SubscriptionBadge({
  provider,
  tier,
  label,
}: {
  provider: UsageProvider;
  tier: BadgeTier;
  label: string;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const reducedMotionRef = useRef(false);

  const stateRef = useRef({
    rx: 0,
    ry: 0,
    tx: 0,
    ty: 0,
    mx: 50,
    my: 50,
    tmx: 50,
    tmy: 50,
    hover: 0,
    thover: 0,
  });

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      reducedMotionRef.current = media.matches;
      if (media.matches && frameRef.current != null) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
    };
    sync();
    media.addEventListener("change", sync);
    return () => {
      media.removeEventListener("change", sync);
      if (frameRef.current != null) cancelAnimationFrame(frameRef.current);
    };
  }, []);

  const tick = useCallback((now: number) => {
    const el = cardRef.current;
    if (!el || reducedMotionRef.current) {
      frameRef.current = null;
      return;
    }
    const dt = lastTimeRef.current
      ? Math.min(Math.max((now - lastTimeRef.current) / 1000, 0.001), 0.05)
      : 1 / 60;
    lastTimeRef.current = now;
    const s = stateRef.current;
    const ease = 1 - Math.exp(-dt * 12);
    const hoverEase = 1 - Math.exp(-dt * 15);
    s.rx += (s.tx - s.rx) * ease;
    s.ry += (s.ty - s.ry) * ease;
    s.mx += (s.tmx - s.mx) * ease;
    s.my += (s.tmy - s.my) * ease;
    s.hover += (s.thover - s.hover) * hoverEase;

    el.style.setProperty("--rx", `${s.rx.toFixed(2)}deg`);
    el.style.setProperty("--ry", `${s.ry.toFixed(2)}deg`);
    el.style.setProperty("--mx", `${s.mx.toFixed(1)}%`);
    el.style.setProperty("--my", `${s.my.toFixed(1)}%`);
    el.style.setProperty("--sheen-alpha", s.hover.toFixed(3));

    const settled =
      Math.abs(s.tx - s.rx) < 0.04 &&
      Math.abs(s.ty - s.ry) < 0.04 &&
      Math.abs(s.tmx - s.mx) < 0.15 &&
      Math.abs(s.tmy - s.my) < 0.15 &&
      Math.abs(s.thover - s.hover) < 0.005;

    if (settled) {
      s.rx = s.tx;
      s.ry = s.ty;
      s.mx = s.tmx;
      s.my = s.tmy;
      s.hover = s.thover;
      el.style.setProperty("--rx", `${s.rx.toFixed(2)}deg`);
      el.style.setProperty("--ry", `${s.ry.toFixed(2)}deg`);
      el.style.setProperty("--mx", `${s.mx.toFixed(1)}%`);
      el.style.setProperty("--my", `${s.my.toFixed(1)}%`);
      el.style.setProperty("--sheen-alpha", s.hover.toFixed(3));
      frameRef.current = null;
      lastTimeRef.current = 0;
    } else {
      frameRef.current = requestAnimationFrame(tick);
    }
  }, []);

  const schedule = useCallback(() => {
    if (reducedMotionRef.current) return;
    if (frameRef.current == null) {
      lastTimeRef.current = 0;
      frameRef.current = requestAnimationFrame(tick);
    }
  }, [tick]);

  const handlePointerMove = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (reducedMotionRef.current) return;
      const el = cardRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const px = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
      const py = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
      const s = stateRef.current;

      s.tmx = px * 100;
      s.tmy = py * 100;
      s.thover = 1;
      s.tx = (0.5 - py) * 2 * MAX_TILT;
      s.ty = (px - 0.5) * 2 * MAX_TILT;
      schedule();
    },
    [schedule],
  );

  const handlePointerLeave = useCallback(() => {
    if (reducedMotionRef.current) return;
    const s = stateRef.current;
    s.tx = 0;
    s.ty = 0;
    s.tmx = 50;
    s.tmy = 50;
    s.thover = 0;
    schedule();
  }, [schedule]);

  return (
    <div
      className="sub-badge-stage"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      <div
        ref={cardRef}
        className={`sub-badge sub-badge--${tier}`}
        style={
          {
            "--rx": "0deg",
            "--ry": "0deg",
            "--mx": "50%",
            "--my": "50%",
            "--sheen-alpha": "0",
          } as CSSProperties
        }
        title={label}
      >
        <span className="sub-badge-foil" aria-hidden="true" />
        <span className="sub-badge-spotlight" aria-hidden="true" />
        <span className="sub-badge-inner" aria-hidden="true" />
        <span className="sub-badge-content">
          {tier === "gold" ? (
            <Sparkle
              size={14}
              strokeWidth={1.8}
              className="sub-badge-emblem sub-badge-emblem--gold"
            />
          ) : (
            <CliBrandLogo
              provider={provider}
              size={14}
              className={`sub-badge-emblem sub-badge-emblem--${tier}`}
            />
          )}
          <span className="sub-badge-label">{label}</span>
        </span>
      </div>
    </div>
  );
}
