import { useEffect, useRef, useState } from "react";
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

export function extractTurnNavItems(
  turns: MessageTurn[],
  running?: boolean,
  stopped?: boolean,
) {
  return turns.flatMap((turn) => {
    const first = turn.groups[0];
    if (first?.type !== "entry" || first.entry.kind !== "user") return [];
    const user = first.entry;
    const last = turn.groups.find(
      (g) => g.type === "entry" && g.entry.id === turn.answer,
    );
    const text =
      last?.type === "entry" && last.entry.kind === "assistant"
        ? last.entry.text
        : "";
    const latest = turn === turns.at(-1);
    return [
      {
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
      },
    ];
  });
}

export function CodingTurnNav({ items }: { items: TurnNavItem[] }) {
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
      const nodes = viewport.querySelectorAll<HTMLElement>("[data-turn-id]");
      if (nodes.length === 0) return;

      const atBottom =
        viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <=
        24;
      if (atBottom) {
        setTrackedActiveId(lastId);
        return;
      }

      const vpRect = viewport.getBoundingClientRect();
      const anchorY = vpRect.top + Math.min(140, vpRect.height * 0.28);
      let currentId = firstId;
      for (const node of nodes) {
        const id = node.dataset.turnId;
        if (!id) continue;
        const rect = node.getBoundingClientRect();
        if (rect.top <= anchorY) {
          currentId = id;
        } else {
          break;
        }
      }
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
  }, [firstId, lastId, viewportRef]);

  // 悬停时让右侧预览卡片的中心对齐当前圆点。
  useEffect(() => {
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
                  className={`rounded-pill transition-all duration-toggle ${
                    isActive
                      ? "h-3.5 w-0.75 bg-content-primary"
                      : isHovered
                        ? "h-2.5 w-0.75 bg-content-primary/80"
                        : "size-1 bg-content-secondary/45 group-hover:h-2.5 group-hover:w-0.75 group-hover:bg-content-primary/80"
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
}
