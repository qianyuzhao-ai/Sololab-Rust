import { useEffect, useState, type RefObject } from "react";
import { Button } from "@sololab/ui";
import { Check, Copy } from "lucide-react";

interface Props {
  hostRef: RefObject<HTMLDivElement | null>;
}

/** Places a subtle hover-revealed copy button on the hovered code block without altering ProseMirror DOM. */
export function CodeBlockCopyLayer({ hostRef }: Props) {
  const [target, setTarget] = useState<{ el: HTMLElement; top: number; right: number } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let activeCode: HTMLElement | null = null;
    let leaveTimer: ReturnType<typeof setTimeout> | undefined;

    const updateRect = (codeEl: HTMLElement) => {
      const hostRect = host.getBoundingClientRect();
      const box = codeEl.getBoundingClientRect();
      setTarget({
        el: codeEl,
        top: Math.round(box.top - hostRect.top + 8),
        right: Math.round(hostRect.right - box.right + 8),
      });
    };

    const onPointerMove = (e: PointerEvent) => {
      const hit = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(
        '.bn-block-content[data-content-type="codeBlock"], .sl-code-copy-wrap',
      );
      if (!hit) {
        if (activeCode) {
          clearTimeout(leaveTimer);
          leaveTimer = setTimeout(() => {
            activeCode = null;
            setTarget(null);
          }, 160);
        }
        return;
      }
      clearTimeout(leaveTimer);
      if (hit.classList.contains("sl-code-copy-wrap")) return;
      if (hit !== activeCode) {
        activeCode = hit;
        setCopied(false);
        updateRect(hit);
      }
    };

    const onPointerLeave = () => {
      clearTimeout(leaveTimer);
      activeCode = null;
      setTarget(null);
    };

    host.addEventListener("pointermove", onPointerMove);
    host.addEventListener("pointerleave", onPointerLeave);
    return () => {
      clearTimeout(leaveTimer);
      host.removeEventListener("pointermove", onPointerMove);
      host.removeEventListener("pointerleave", onPointerLeave);
    };
  }, [hostRef]);

  if (!target) return null;

  return <div className="sl-code-copy-wrap" style={{ top: target.top, right: target.right }}>
    <Button
      variant="outline"
      size="xs"
      aria-label={copied ? "已复制代码" : "复制代码"}
      title={copied ? "已复制" : "复制代码"}
      onMouseDown={e => e.preventDefault()}
      onClick={() => {
        const code = target.el.querySelector("pre code")?.textContent ?? target.el.querySelector("pre")?.textContent ?? "";
        void navigator.clipboard?.writeText(code).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      <span>{copied ? "已复制" : "复制"}</span>
    </Button>
  </div>;
}
