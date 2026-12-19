import React, { useLayoutEffect, useRef } from "react";
import { Badge } from "@sololab/ui";
import { MessageSquare } from "lucide-react";
import { NotePrompt } from "./NotePrompt";
import { pageName } from "./library.mjs";

export function AgentChat({ tree, open, currentId, chat }) {
  const thread = useRef(null);
  useLayoutEffect(() => {
    thread.current.scrollTop = thread.current.scrollHeight;
  }, [chat.messages]);

  return <section aria-label="Agent 对话" className="agent">
    <header className="bar"><MessageSquare aria-hidden="true" /><strong>对话</strong>
      <span className="grow" /><Badge>本地原型</Badge>
    </header>
    <div className="agent-inner">
      <div className="thread" role="log" aria-label="对话记录" ref={thread}>
        {chat.messages.map((parts, index) => <p key={index}>
          {parts.map((part, i) => {
            if (typeof part === "string") return part;
            const page = tree.byId.get(part.pageId);
            if (!page) return <span key={i}>@{part.title}（已删除）</span>;
            return <a className="mention" key={i} href={"#note-" + page.id}
              onClick={e => { e.preventDefault(); open(page.id); }}>@{pageName(page)}</a>;
          })}
        </p>)}
      </div>
      {chat.error && <div role="alert" className="chat-error">{chat.error}</div>}
      <NotePrompt {...{ tree, currentId }} draft={chat.draft} busy={chat.busy} send={chat.send} />
    </div>
  </section>;
}
