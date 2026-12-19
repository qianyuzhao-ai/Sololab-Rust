import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useStickToBottomContext } from "use-stick-to-bottom";
import { Button } from "../../ui/button";
import type { MessageTurn } from "./turns";

export interface TurnNavItem {
  id: string;
  prompt: string;
  reply: string;
  time?: string;
}

function stripMarkdownForPreview(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, (block) => {
      const inner = block.replace(/^```[^\n]*\n?/, "").replace(/\n?```$/, "");
      return inner.trim();
    })
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/(\*\*|__|\*|_|~~|`)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function formatClockTime(timestampMs?: number): string | undefined {
  if (timestampMs == null || !Number.isFinite(timestampMs)) return undefined;
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) return undefined;
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

interface NavCacheEntry {
  latest: boolean;
  running: boolean;
  stopped: boolean;
  item: TurnNavItem | null;
}

const navItemCache = new WeakMap<MessageTurn, NavCacheEntry>();

function buildNavItem(
  turn: MessageTurn,
  latest: boolean,
  running: boolean,
  stopped: boolean,
): TurnNavItem | null {
  const cached = navItemCache.get(turn);
  if (
    cached &&
    cached.latest === latest &&
    cached.running === running &&
    cached.stopped === stopped
  ) {
    return cached.item;
  }
  const first = turn.groups[0];
  if (first?.type !== "entry" || first.entry.kind !== "user") {
    navItemCache.set(turn, { latest, running, stopped, item: null });
    return null;
  }
  const user = first.entry;
  const last = turn.groups.find(
    (g) => g.type === "entry" && g.entry.id === turn.answer,
  );
  const text =
    last?.type === "entry" && last.entry.kind === "assistant"
      ? last.entry.text
      : "";
  const item: TurnNavItem = {
    id: turn.id,
    prompt:
      user.text.trim() ||
      (user.attachments?.some((a) => typeof a !== "string")
        ? "发送了图片"
        : "发送了附件"),
    reply:
      stripMarkdownForPreview(text.slice(0, 600)) ||
      (latest && running
        ? "模型回复中…"
        : latest && stopped
          ? "已停止"
          : turn.failed
            ? "回复失败"
            : ""),
    time: formatClockTime(Date.parse(user.createdAt)),
  };
  navItemCache.set(turn, { latest, running, stopped, item });
  return item;
}

export function extractTurnNavItems(
  turns: MessageTurn[],
  running?: boolean,
  stopped?: boolean,
) {
  const isRunning = Boolean(running);
  const isStopped = Boolean(stopped);
  const lastIndex = turns.length - 1;
  const result: TurnNavItem[] = [];
  for (let i = 0; i < turns.length; i++) {
    const item = buildNavItem(turns[i], i === lastIndex, isRunning, isStopped);
    if (item) result.push(item);
  }
  return result;
}

export const CodingTurnNav = memo(function CodingTurnNav({ items }: { items: TurnNavItem[] }) {
  const { scrollRef: viewportRef, stopScroll } = useStickToBottomContext();
  function onSelect(id: string) {
    const nodes =
      viewportRef.current?.querySelectorAll<HTMLElement>("[data-turn-id]");
    const node = Array.from(nodes ?? []).find((n) => n.dataset.turnId === id);
    if (!node) return;
    stopScroll();
    node.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      block: "start",
    });
  }
  const [trackedActiveId, setTrackedActiveId] = useState<string | undefined>(
    () => items.at(-1)?.id,
  );
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [cardTop, setCardTop] = useState<number | null>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const dotRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const firstId = items[0]?.id;
  const lastId = items.at(-1)?.id;
  const itemCount = items.length;
  const activeId = trackedActiveId ?? lastId;

  // 当轮次列表变化（新发消息或切换会话）时，刷新当前视口所在的激活轮次。
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || !lastId) {
      setTrackedActiveId(lastId);
      return;
    }

    let frame = 0;
    const computeActive = () => {
      frame = 0;
      const atBottom =
        viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <=
        24;
      if (atBottom) {
        setTrackedActiveId(lastId);
        return;
      }

      const nodes = viewport.querySelectorAll<HTMLElement>("[data-turn-id]");
      if (nodes.length === 0) return;

      const vpRect = viewport.getBoundingClientRect();
      const anchorY = vpRect.top + Math.min(140, vpRect.height * 0.28);

      // Binary search for the last turn whose top is <= anchorY (O(log N) layout reads).
      let lo = 0;
      let hi = nodes.length - 1;
      let match = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (nodes[mid].getBoundingClientRect().top <= anchorY) {
          match = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      const currentId = match >= 0 ? nodes[match].dataset.turnId : firstId;
      if (currentId) setTrackedActiveId(currentId);
    };

    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(computeActive);
    };

    computeActive();
    viewport.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      viewport.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [firstId, lastId, itemCount, viewportRef]);

  // 悬停时让右侧预览卡片的中心对齐当前圆点（使用 useLayoutEffect 避免首帧位置跳动）。
  useLayoutEffect(() => {
    if (!hoveredId) {
      setCardTop(null);
      return;
    }
    const rail = railRef.current;
    const dot = dotRefs.current.get(hoveredId);
    if (!rail || !dot) return;
    const railRect = rail.getBoundingClientRect();
    const dotRect = dot.getBoundingClientRect();
    setCardTop(dotRect.top - railRect.top + dotRect.height / 2);
  }, [hoveredId]);

  if (items.length === 0) return null;

  const hoveredIndex = hoveredId
    ? items.findIndex((item) => item.id === hoveredId)
    : -1;
  const hoveredItem = hoveredIndex >= 0 ? items[hoveredIndex] : null;

  return (
    <nav
      aria-label="消息轮次导航"
      className="pointer-events-none absolute inset-y-0 left-0 @min-[732px]:left-2.5 z-20 flex items-center pb-6"
    >
      <div
        ref={railRef}
        className="pointer-events-auto relative flex max-h-13/20 flex-col items-center"
      >
        <div className="scrollbar-none flex flex-col items-center overflow-y-auto py-1.5">
          {items.map((item, index) => {
            const isActive = item.id === activeId;
            const isHovered = item.id === hoveredId;
            return (
              <Button
                key={item.id}
                ref={(node) => {
                  if (node) dotRefs.current.set(item.id, node);
                  else dotRefs.current.delete(item.id);
                }}
                type="button"
                aria-label={`跳转到第 ${index + 1} 轮：${item.prompt}`}
                aria-current={isActive ? "location" : undefined}
                variant="marker"
                size="icon-xs"
                onMouseEnter={() => setHoveredId(item.id)}
                onMouseLeave={() =>
                  setHoveredId((prev) => (prev === item.id ? null : prev))
                }
                onFocus={() => setHoveredId(item.id)}
                onBlur={() =>
                  setHoveredId((prev) => (prev === item.id ? null : prev))
                }
                onClick={() => {
                  setTrackedActiveId(item.id);
                  onSelect(item.id);
                }}
              >
                <span
                  aria-hidden="true"
                  className={`sl-turn-dot h-3.5 w-0.75 rounded-pill duration-toggle ${
                    isActive
                      ? "scale-y-100 bg-content-primary"
                      : isHovered
                        ? "scale-y-70 bg-content-primary/80"
                        : "scale-y-30 bg-content-secondary/45 group-hover:scale-y-70 group-hover:bg-content-primary/80"
                  }`}
                />
              </Button>
            );
          })}
        </div>

        {hoveredItem && (
          <div
            role="tooltip"
            style={cardTop != null ? { top: `${cardTop}px` } : undefined}
            className="pointer-events-none absolute left-full z-30 ml-2 w-72 max-w-conversation -translate-y-1/2 rounded-panel border border-line-subtle bg-surface-raised p-3.5 text-left shadow-floating"
          >
            <div className="line-clamp-2 text-body font-semibold text-content-primary">
              {hoveredItem.prompt}
            </div>
            {hoveredItem.reply && (
              <p className="mt-1.5 line-clamp-3 text-caption leading-relaxed text-content-secondary">
                {hoveredItem.reply}
              </p>
            )}
            <div className="mt-2.5 flex items-center justify-between text-caption text-content-secondary">
              <span>
                {hoveredIndex + 1} of {items.length}
              </span>
              {hoveredItem.time && <span>{hoveredItem.time}</span>}
            </div>
          </div>
        )}
      </div>
    </nav>
  );
});
