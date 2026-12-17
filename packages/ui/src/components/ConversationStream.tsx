import type { ReactNode } from "react";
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

export function ConversationStream({ children }: ConversationStreamProps) {
  return (
    <Conversation className="@container min-h-0">
      <ConversationContent className={`${conversationColumn} px-0`}>
        {children}
      </ConversationContent>
      <ConversationScrollButton />
    </Conversation>
  );
}
