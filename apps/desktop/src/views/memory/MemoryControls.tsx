import type { MemoryMode, MemoryIndex, MemorySource } from "@sololab/shared-types";
import { Button, SegmentedControl } from "@sololab/ui";

const memoryModes = [
  ["manual", "手动"],
  ["review", "半自动"],
  ["auto", "自动"],
] as const;

export const memoryModeHelp: Record<MemoryMode, string> = {
  manual: "只有你可以添加、修改和删除记忆。",
  review: "Agent 提出建议，由你确认后写入。",
  auto: "允许 Agent 直接新增、修改和删除记忆。删除会同时清除版本历史。",
};

export function MemoryModePicker({ value, onChange, busy }: {
  value: MemoryMode;
  onChange: (mode: MemoryMode) => void;
  busy: boolean;
}) {
  return <SegmentedControl label="记忆写入模式" options={memoryModes} value={value}
    aria-busy={busy} onValueChange={onChange} />;
}

export function sourceLabel(source?: MemorySource | null) {
  if (!source) return "";
  return { tool: "Agent 工具", extraction: "对话提炼", correction: "用户纠错" }[source.kind];
}

export function MemorySuggestions({ items, onReview, busy, scopeName }: {
  scopeName: (id?: string | null) => string;
  items: MemoryIndex["suggestions"];
  onReview: (id: string, accept: boolean) => void;
  busy: boolean;
}) {
  return items.map(s => (
    <section key={s.id} className="grid min-w-0 gap-2 py-3 wrap-anywhere">
      <h3 className="text-ui font-medium">{{ create: "新增", update: "更新", forget: "删除" }[s.action]} · {s.title}</h3>
      <p className="text-caption text-content-secondary">{scopeName(s.projectId)} · {sourceLabel(s.source) || "历史建议"}</p>
      <p className="select-text text-body whitespace-pre-wrap">{s.text}</p>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => onReview(s.id, false)}>忽略</Button>
        <Button size="sm" disabled={busy} onClick={() => onReview(s.id, true)}>{s.action === "forget" ? "确认删除" : "接受建议"}</Button>
      </div>
    </section>
  ));
}
