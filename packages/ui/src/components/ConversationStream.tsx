import type { ReactNode } from "react";
import { useStickToBottomContext } from "use-stick-to-bottom";
import { useScrollShadow } from "../ui/scroll-shadow";
import { conversationColumn } from "./conversationLayout";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "../ai-elements/conversation";

export interface ConversationStreamProps {
  children: ReactNode;
  watchKey?: unknown;
}

function ConversationShadow() {
  const { scrollRef, contentRef } = useStickToBottomContext();
  // use-stick-to-bottom targets one pixel before the scroll limit.
  useScrollShadow(scrollRef, contentRef, { endTolerance: 1.5 });
  return null;
}

export function ConversationStream({ children }: ConversationStreamProps) {
  return (
    <Conversation className="@container min-h-0">
      <ConversationContent className={`${conversationColumn} px-0`}>
        {children}
      </ConversationContent>
      <ConversationShadow />
      <ConversationScrollButton />
    </Conversation>
  );
}
