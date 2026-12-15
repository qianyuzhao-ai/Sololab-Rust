import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ArrowDown } from "lucide-react";

export interface ConversationStreamProps {
  children: ReactNode;
  watchKey?: unknown;
}

export function ConversationStream({
  children,
  watchKey,
}: ConversationStreamProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  const [showJumpBottom, setShowJumpBottom] = useState(false);

  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distance < 96;
    stickToBottomRef.current = nearBottom;
    setShowJumpBottom(!nearBottom);
  }, []);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    const el = containerRef.current;
    if (!el) return;
    stickToBottomRef.current = true;
    setShowJumpBottom(false);
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !stickToBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [watchKey]);

  return (
    <div style={{ position: "relative", flex: 1, minHeight: 0, display: "flex" }}>
      <div
        ref={containerRef}
        onScroll={handleScroll}
        style={{
          flex: 1,
          overflowY: "auto",
          padding: "26px 24px 20px",
        }}
      >
        <div
          style={{
            maxWidth: "700px",
            margin: "0 auto",
            display: "flex",
            flexDirection: "column",
            gap: "16px",
          }}
        >
          {children}
        </div>
      </div>

      {showJumpBottom ? (
        <button
          type="button"
          className="sl-btn"
          onClick={() => scrollToBottom("smooth")}
          aria-label="滚动到最新流式消息"
          style={{
            position: "absolute",
            left: "50%",
            bottom: "14px",
            transform: "translateX(-50%)",
            borderRadius: "999px",
            padding: "5px 12px",
            boxShadow: "var(--shadow-popover)",
            zIndex: 20,
          }}
        >
          <ArrowDown size={13} strokeWidth={2} />
          <span>回到底部</span>
        </button>
      ) : null}
    </div>
  );
}
