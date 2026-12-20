import { Button } from "@sololab/ui";
import type { Ref } from "react";
import type { LucideIcon } from "lucide-react";
import type { useBrowserAutomation } from "./useBrowserAutomation";

export function Tool({
  icon: Icon,
  label,
  buttonRef,
  shortcut,
  onClick,
  disabled,
  selected,
}: {
  icon: LucideIcon;
  label: string;
  buttonRef?: Ref<HTMLButtonElement>;
  shortcut?: string;
  onClick: () => void;
  disabled?: boolean;
  selected?: boolean;
}) {
  return (
    <Button
      ref={buttonRef}
      aria-label={label}
      title={shortcut ? label + "（" + shortcut + "）" : label}
      type="button"
      size="icon-sm"
      variant="ghost"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon className="size-3.5" strokeWidth={1.8} />
    </Button>
  );
}

export function BrowserHandoff({ automation }: { automation: ReturnType<typeof useBrowserAutomation> }) {
  if (!automation.pause) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line-subtle bg-status-warning-subtle px-3 py-2">
      <div className="min-w-32 flex-1 wrap-anywhere text-status-warning" role="status">
        <div className="font-medium">{automation.owner ? automation.owner + " 请求你接管浏览器" : "你已接管浏览器"}</div>
        {automation.pause.reason && <div>{automation.pause.reason}</div>}
        <div className="text-meta">已暂停此项目中所有 Agent 的浏览器操作。</div>
      </div>
      {automation.stop && <Button variant="outline" size="xs" disabled={automation.pending}
        onClick={() => void automation.stop?.()}>停止任务</Button>}
      <Button size="xs" disabled={automation.pending} onClick={() => void automation.control("resume")}>
        交还控制权
      </Button>
    </div>
  );
}
