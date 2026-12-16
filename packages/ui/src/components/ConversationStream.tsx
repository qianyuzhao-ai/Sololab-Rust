import { conversationColumn } from "./conversationLayout";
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
    <Conversation className="@container min-h-0 flex-1">
      <ConversationContent className={`${conversationColumn} px-0 gap-[26px] pt-6 pb-8`}>
        {children}
      </ConversationContent>
      <ConversationScrollButton />
    </Conversation>
  );
}
