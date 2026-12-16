import { useState } from "react";
import { Check, Copy, FileCode2, Pencil, Quote } from "lucide-react";
import { Button } from "../../ui/button";
import type { TimelineEntry } from "./turns";

export function UserMessage({
  entry,
  onQuote,
  onReuse,
}: {
  entry: Extract<TimelineEntry, { kind: "user" }>;
  onQuote?: (text: string) => void;
  onReuse?: (text: string) => void;
}) {
  const [copy, setCopy] = useState("");
  const [expanded, toggle] = useState(false);
  const long = entry.text.length > 720 || entry.text.split("\n").length > 10;
  return (
    <div className="group/user relative flex max-w-full flex-col items-end gap-2 self-end">
      {!!entry.attachments?.length && (
        <div className="flex max-w-full flex-wrap justify-end gap-2">
          {entry.attachments.map((name, i) => (
            <span
              key={i}
              className="inline-flex min-w-0 items-center gap-1.5 rounded-lg border border-oreo-border-subtle bg-oreo-elevated px-2.5 py-1.5 text-xs"
            >
              <FileCode2 className="size-3.5 shrink-0 text-oreo-secondary" />
              <span className="truncate" title={name}>
                {name}
              </span>
            </span>
          ))}
        </div>
      )}
      {entry.text && (
        <div className="max-w-[min(100%,580px)] rounded-[18px] bg-oreo-subtle px-[17px] py-3 text-[15px] leading-6">
          <div
            data-message-body=""
            className={
              long && !expanded
                ? "line-clamp-6 whitespace-pre-wrap wrap-anywhere"
                : "whitespace-pre-wrap wrap-anywhere"
            }
          >
            {entry.text}
          </div>
          {long && (
            <button
              type="button"
              className="text-xs text-oreo-secondary"
              onClick={() => toggle(!expanded)}
            >
              {expanded ? "收起" : "展开全文"}
            </button>
          )}
        </div>
      )}
      {entry.text && (
        <div className="absolute top-full right-0 z-10 flex items-center gap-1 rounded-lg bg-oreo-base text-xs text-oreo-secondary opacity-0 transition-opacity group-hover/user:opacity-100 focus-within:opacity-100">
          <span role="status">{copy}</span>
          {onReuse && (
            <Button
              size="icon-xs"
              variant="ghost"
              title="放入草稿重新编辑"
              aria-label="放入草稿重新编辑"
              onClick={() => onReuse(entry.text)}
            >
              <Pencil />
            </Button>
          )}
          {onQuote && (
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label="引用提问"
              onClick={() => onQuote(entry.text)}
            >
              <Quote />
            </Button>
          )}
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="复制提问"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(entry.text);
                setCopy("已复制");
              } catch {
                setCopy("复制失败");
              }
              setTimeout(() => setCopy(""), 1500);
            }}
          >
            {copy === "已复制" ? <Check /> : <Copy />}
          </Button>
        </div>
      )}
    </div>
  );
}
