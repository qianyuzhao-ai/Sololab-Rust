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
    <Conversation>
      <ConversationContent>{children}</ConversationContent>
      <ConversationScrollButton />
    </Conversation>
  );
}
