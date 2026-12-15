import type { ReactNode } from "react";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "../ai-elements/conversation";

export interface ConversationStreamProps {
  children: ReactNode;
  watchKey?: unknown;
}

export function ConversationStream({ children }: ConversationStreamProps) {
  return (
    <Conversation className="min-h-0 flex-1">
      <ConversationContent
        className="mx-auto flex w-full max-w-[700px] flex-col gap-4 px-6 pt-6 pb-5"
        scrollClassName="sl-code-scroll"
      >
        {children}
      </ConversationContent>
      <ConversationScrollButton aria-label="滚动到最新流式消息">
        <span className="text-xs">回到底部</span>
      </ConversationScrollButton>
    </Conversation>
  );
}
