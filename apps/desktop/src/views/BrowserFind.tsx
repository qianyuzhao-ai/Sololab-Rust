import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { SearchField } from "@sololab/ui";
import { nativeCommand, type NativePage } from "../bridge/nativeBrowser";
import { Tool } from "./BrowserControls";

export function useBrowserFind(page: NativePage | undefined, notice: (value: string) => void) {
  const [visible, show] = useState(false);
  const [query, setQuery] = useState("");
  const [composing, setComposing] = useState(false);
  const [pending, setPending] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const sent = useRef("");
  const id = page?.id;
  const workspace = page?.workspaceId ?? null;

  function open() {
    if (visible) {
      input.current?.focus();
      input.current?.select();
    } else show(true);
  }
  useLayoutEffect(() => {
    if (!visible) return;
    input.current?.focus();
    input.current?.select();
  }, [visible]);

  useEffect(() => {
    if (!id || !visible) return;
    return () => {
      sent.current = "";
      void nativeCommand(workspace, { id, type: "find", text: "" }).catch(() => {});
    };
  }, [visible, id, workspace]);

  useEffect(() => {
    if (!id || !visible || composing || page?.loading || (!query && !sent.current)) return;
    const timer = window.setTimeout(() => {
      sent.current = query;
      void nativeCommand(workspace, { id, type: "find", text: query })
        .catch(error => notice(String(error))).finally(() => setPending(false));
    }, query ? 80 : 0);
    return () => window.clearTimeout(timer);
  }, [id, visible, query, composing, workspace, page?.loading, page?.documentId, notice]);

  function close(focus = true) {
    show(false);
    setComposing(false);
    setPending(false);
    if (id && focus) void nativeCommand(workspace, { id, type: "focus" }).catch(() => {});
  }

  function move(previous: boolean) {
    if (!id || !query || composing) return;
    if (query !== sent.current) return;
    void nativeCommand(workspace, { id, type: "find", text: query, step: previous ? "previous" : "next" })
      .catch(error => notice(String(error)));
  }

  const result = !query || pending || composing ? null : page?.matches;
  const disabled = !query || result?.[1] === 0 || pending;
  const bar = visible && (
    <div role="search" aria-label="页内查找" className="flex shrink-0 flex-wrap items-center gap-1 border-b border-line-subtle px-2 py-1.5">
      <SearchField ref={input} fieldSize="sm" className="min-w-20 flex-1" placeholder="在网页中查找"
        aria-label="在网页中查找" clearLabel="清空查找" value={query} maxLength={1024} autoComplete="off"
        onValueChange={text => { setQuery(text); setPending(!!text); }}
        onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.key !== "Enter") return;
          event.preventDefault();
          move(event.shiftKey);
        }} />
      <span role="status" className="px-1 text-meta text-content-secondary tabular-nums">
        {result && (result[1] ? (result[0] || "…") + " / " + result[1] : "无匹配")}
      </span>
      <Tool icon={ChevronUp} label="上一个匹配项" disabled={disabled} onClick={() => move(true)} />
      <Tool icon={ChevronDown} label="下一个匹配项" disabled={disabled} onClick={() => move(false)} />
      <Tool icon={X} label="关闭页内查找" onClick={() => close()} />
    </div>
  );
  return { visible, open, close, move, bar };
}
