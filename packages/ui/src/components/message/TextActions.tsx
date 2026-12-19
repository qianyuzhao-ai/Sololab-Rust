import { memo, useEffect, useState } from "react";
import { Check, Copy, Pencil, Quote, RefreshCw } from "lucide-react";
import { MessageAction, MessageActions } from "../../ai-elements/message";

export const TextActions = memo(function TextActions({
  text,
  copyLabel = "复制",
  className,
  onQuote,
  onReuse,
  onRegenerate,
}: {
  text: string;
  copyLabel?: string;
  className?: string;
  onQuote?: (text: string) => void;
  onReuse?: (text: string) => void;
  onRegenerate?: () => void;
}) {
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(""), 1600);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("已复制");
    } catch {
      setStatus("复制失败");
    }
  }

  return (
    <MessageActions className={className}>
      {onReuse && (
        <MessageAction
          label="编辑"
          tooltip="编辑"
          onClick={() => onReuse(text)}
        >
          <Pencil />
        </MessageAction>
      )}
      <MessageAction
        label={status || copyLabel}
        tooltip={status || copyLabel}
        onClick={copy}
      >
        {status === "已复制" ? <Check /> : <Copy />}
      </MessageAction>
      {status === "复制失败" && <span role="alert">{status}</span>}
      {onQuote && (
        <MessageAction
          label="引用"
          tooltip="引用到输入框"
          onClick={() => onQuote(text)}
        >
          <Quote />
        </MessageAction>
      )}
      {onRegenerate && (
        <MessageAction
          label="重新生成"
          tooltip="重新生成"
          onClick={onRegenerate}
        >
          <RefreshCw />
        </MessageAction>
      )}
    </MessageActions>
  );
});
