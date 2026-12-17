import { matchesKey } from "../../shortcuts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Quote, Search, X } from "lucide-react";
import { Button } from "../../ai-elements/ui/button";

export function ReadingTools({
  children,
  onQuote,
}: {
  children: ReactNode;
  onQuote?: (value: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [selection, setSelection] = useState<{
    text: string;
    x: number;
    y: number;
  }>();
  const [query, setQuery] = useState("");
  const [opened, open] = useState(false);
  const [index, select] = useState(0);
  const [count, setCount] = useState(0);
  useEffect(() => {
    function keyboard(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        document.querySelector('[role="dialog"]') ||
        !root.current?.getClientRects().length
      ) return;
      if (matchesKey("find", e)) {
        e.preventDefault();
        open(true);
        requestAnimationFrame(() => field.current?.select());
      }
      if (matchesKey("closeFind", e) && (field.current || root.current?.contains(e.target as Node))) {
        if (field.current) e.preventDefault();
        open(false);
        setSelection(undefined);
      }
    }
    function selectionChanged() {
      const range = window.getSelection();
      const text = range?.toString().trim();
      if (
        !text ||
        !range?.rangeCount ||
        !root.current?.contains(range.getRangeAt(0).commonAncestorContainer)
      ) {
        setSelection(undefined);
        return;
      }
      const rect = range.getRangeAt(0).getBoundingClientRect();
      setSelection({
        text,
        x: Math.min(window.innerWidth - 148, Math.max(8, rect.left)),
        y: Math.max(4, rect.top - 40),
      });
    }
    const clear = () => setSelection(undefined);
    document.addEventListener("keydown", keyboard);
    if (onQuote) document.addEventListener("selectionchange", selectionChanged);
    document.addEventListener("scroll", clear, true);
    return () => {
      document.removeEventListener("keydown", keyboard);
      document.removeEventListener("selectionchange", selectionChanged);
      document.removeEventListener("scroll", clear, true);
    };
  }, [!!onQuote]);
  useEffect(() => {
    if (!opened || !query.trim()) {
      setCount(0);
      return;
    }
    const found = Array.from(
      root.current?.querySelectorAll<HTMLElement>("[data-message-body]") ?? [],
    ).filter((n) =>
      n.textContent?.toLowerCase().includes(query.trim().toLowerCase()),
    );
    setCount(found.length);
    if (!found.length) return;
    const el = found[index % found.length];
    el.setAttribute("data-search-hit", "true");
    el.scrollIntoView({ block: "center" });
    return () => el.removeAttribute("data-search-hit");
  }, [query, index, opened]);
  return (
    <div
      ref={root}
      data-message-search-scope=""
      className="relative flex min-h-0 flex-1 flex-col [&_[data-search-hit]]:rounded-lg [&_[data-search-hit]]:ring-2 [&_[data-search-hit]]:ring-ring"
    >
      {opened && (
        <div className="absolute top-2 right-5 z-30 flex max-w-[90%] items-center gap-1 rounded-xl border bg-background p-1.5 shadow-md">
          <Search className="ml-1 size-4 text-muted-foreground" />
          <input
            ref={field}
            aria-label="搜索消息"
            placeholder="搜索消息"
            className="min-w-0 flex-1 bg-transparent px-1 text-sm outline-none"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              select(0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || !count) return;
              const previous = matchesKey("previous", e);
              if (previous || matchesKey("next", e)) {
                e.preventDefault();
                select((index + (previous ? -1 : 1) + count) % count);
              }
            }}
          />
          <span className="font-mono text-xs text-muted-foreground">
            {count ? (index % count) + 1 : 0}/{count}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="上一条"
            disabled={!count}
            onClick={() => select((index + count - 1) % count)}
          >
            <ArrowUp />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="下一条"
            disabled={!count}
            onClick={() => select((index + 1) % count)}
          >
            <ArrowDown />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="关闭搜索"
            onClick={() => open(false)}
          >
            <X />
          </Button>
        </div>
      )}
      {selection && onQuote && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="fixed z-40 bg-background shadow-md"
          style={{ left: selection.x, top: selection.y }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onQuote(selection.text);
            setSelection(undefined);
            window.getSelection()?.removeAllRanges();
          }}
        >
          <Quote />
          引用到输入框
        </Button>
      )}
      {children}
    </div>
  );
}
