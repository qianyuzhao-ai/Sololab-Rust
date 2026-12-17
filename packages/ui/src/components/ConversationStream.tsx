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

export interface ConversationStreamProps {
  children: ReactNode;
  watchKey?: unknown;
  navigation?: TurnNavItem[];
}

function ConversationShadow({ lastTurnId }: { lastTurnId?: string }) {
  const { scrollRef, contentRef, scrollToBottom } = useStickToBottomContext();
  // A new prompt resumes following. Streaming chunks leave manual scroll alone.
  useLayoutEffect(() => {
    if (lastTurnId) void scrollToBottom("instant");
  }, [lastTurnId, scrollToBottom]);
  // use-stick-to-bottom targets one pixel before the scroll limit.
  useScrollShadow(scrollRef, contentRef, { endTolerance: 1.5 });
  return null;
}

export function ConversationStream({
  children,
  navigation,
}: ConversationStreamProps) {
  return (
    <Conversation
      initial="instant"
      resize="instant"
      className="@container min-h-0"
    >
      {navigation && <CodingTurnNav items={navigation} />}
      <ConversationContent className={`${conversationColumn} gap-8 px-0 pt-6 pb-8`}>
        {children}
      </ConversationContent>
      <ConversationShadow lastTurnId={navigation?.at(-1)?.id} />
      <ConversationScrollButton
        aria-label="回到底部"
        className="bottom-2 size-8 shadow-sm"
      />
    </Conversation>
  );
}
