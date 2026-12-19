import { useReducedMotion } from "motion/react";
import { useLayoutEffect, type ReactNode } from "react";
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
  const { scrollRef, contentRef, scrollToBottom, state } = useStickToBottomContext();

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

  // The library observes content growth, but the viewport can also shrink
  // when the composer wraps, attachments load or a status bar appears.
  useLayoutEffect(() => {
    const viewport = scrollRef.current;
    if (!viewport) return;
    const observer = new ResizeObserver(() => {
      if (state.isAtBottom) state.scrollTop = state.targetScrollTop;
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [scrollRef, state]);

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
  const reducedMotion = useReducedMotion();
  return (
    <Conversation
      initial="instant"
      resize={running && !reducedMotion ? streamingScroll : "instant"}
      className="@container min-h-0"
    >
      {navigation && <CodingTurnNav items={navigation} />}
      <ConversationContent
        scrollClassName="overflow-auto sl-conversation-scroll"
        className={`${conversationColumn} gap-8 px-0 pt-6 pb-12`}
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
