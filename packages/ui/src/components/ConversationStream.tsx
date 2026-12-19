import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { useStickToBottomContext } from "use-stick-to-bottom";
import { useScrollShadow } from "../ui/scroll-shadow";
import { conversationColumn } from "./conversationLayout";
import { CodingTurnNav, type TurnNavItem } from "./message/CodingTurnNav";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "../ai-elements/conversation";

const streamingScroll = { damping: 0.55, stiffness: 0.13, mass: 1 };

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

export interface ConversationStreamProps {
  children: ReactNode;
  watchKey?: unknown;
  running?: boolean;
  navigation?: TurnNavItem[];
}

function ConversationShadow({
  watchKey,
  running,
}: Pick<ConversationStreamProps, "watchKey" | "running">) {
  const { scrollRef, contentRef, scrollToBottom, stopScroll, state } = useStickToBottomContext();

  useEffect(() => {
    const viewport = scrollRef.current;
    if (!viewport) return;
    const handleWheel = (event: WheelEvent) => {
      // Streamdown treats every wheel event as zoom. Reserve Ctrl+wheel
      // (including trackpad pinch) for zoom and keep native scrolling.
      if (event.ctrlKey || !(event.target instanceof Element)) return;
      if (!event.target.closest('[data-streamdown="mermaid"]')) return;
      event.stopPropagation();
      // Capture also bypasses use-stick-to-bottom's upward wheel handler.
      if (event.deltaY < 0 && state.isAtBottom && !state.animation?.ignoreEscapes &&
          viewport.scrollHeight > viewport.clientHeight) {
        stopScroll();
      }
    };
    viewport.addEventListener("wheel", handleWheel, { capture: true, passive: true });
    return () => viewport.removeEventListener("wheel", handleWheel, true);
  }, [scrollRef, state, stopScroll]);

  // Place restored history before first paint, even without a user turn.
  useLayoutEffect(() => {
    state.scrollTop = state.targetScrollTop;
    void scrollToBottom("instant");
  }, [watchKey, scrollToBottom, state]);

  // A resumed reply may not add a new user turn.
  useLayoutEffect(() => {
    if (running) void scrollToBottom("instant");
  }, [running, scrollToBottom]);

  // Restoring a preview can replace the layout without changing the last
  // turn ID. Correct scroll resets before the library treats them as a
  // manual scroll up. Hand control back on the first user interaction.
  useLayoutEffect(() => {
    const viewport = scrollRef.current;
    const content = contentRef.current;
    if (running || !viewport || !content || !state.isAtBottom) return;

    const align = () => {
      const target = state.targetScrollTop;
      if (state.scrollTop < target) state.scrollTop = target;
    };
    const observer = new ResizeObserver(align);
    observer.observe(content);
    const controller = new AbortController();
    const options = { capture: true, passive: true, signal: controller.signal };
    const release = () => {
      observer.disconnect();
      controller.abort();
    };
    viewport.addEventListener("scroll", align, options);
    // The turn navigator and custom scrollbar live outside the viewport.
    document.addEventListener("pointerdown", release, options);
    document.addEventListener("wheel", release, options);
    document.addEventListener("keydown", release, options);
    return release;
  }, [running, watchKey, scrollRef, contentRef, state]);

  // Keep the spring for small streaming updates. A large reflow above the
  // viewport can push the reply offscreen before the spring's first frame.
  // Correct that gap before paint, just as for a composer resize.
  useLayoutEffect(() => {
    const viewport = scrollRef.current;
    const content = contentRef.current;
    if (!viewport) return;
    const observer = new ResizeObserver((entries) => {
      if (!state.isAtBottom) return;
      if (!state.isNearBottom || entries.some((entry) => entry.target === viewport)) {
        state.scrollTop = state.targetScrollTop;
      }
    });
    observer.observe(viewport);
    if (running && content) observer.observe(content);
    return () => observer.disconnect();
  }, [scrollRef, contentRef, running, state]);

  // use-stick-to-bottom targets one pixel before the scroll limit.
  useScrollShadow(scrollRef, contentRef, { endTolerance: 1.5 });
  return null;
}

export function ConversationStream({
  children,
  watchKey,
  running,
  navigation,
}: ConversationStreamProps) {
  const reducedMotion = usePrefersReducedMotion();
  return (
    <Conversation
      initial="instant"
      resize={running && !reducedMotion ? streamingScroll : "instant"}
      className="@container min-h-0"
    >
      {navigation && <CodingTurnNav items={navigation} />}
      {/* 128px plus the scroll controller's 1px offset pairs with the composer's 12px top padding. */}
      <ConversationContent
        scrollClassName="overflow-auto sl-conversation-scroll"
        className={`${conversationColumn} gap-8 px-0 pt-6 pb-32.25`}
      >
        {children}
      </ConversationContent>
      <ConversationShadow watchKey={watchKey ?? navigation?.at(-1)?.id} running={running} />
      <ConversationScrollButton
        aria-label="回到底部"
        className="bottom-2 size-8 shadow-control"
      />
    </Conversation>
  );
}
