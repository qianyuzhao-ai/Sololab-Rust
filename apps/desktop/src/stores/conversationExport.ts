import type { TimelineEntry } from "@sololab/ui";
import type { SessionViewModel } from "./workbenchStore";

type User = Extract<TimelineEntry, { kind: "user" }>;

// Only interpret the suffix beyond the visible input. Never look up today's
// versions of notes or memories to fill holes in a historical replay.
function contextSections(text: string | undefined, visible: string) {
  if (!text || !text.startsWith(visible) || text === visible) return;
  const suffix = text.slice(visible.length);
  const sections = [];
  for (const match of suffix.matchAll(/<sololab-(note-context|memory-context|mcp-hint)>\n([\s\S]*?)\n<\/sololab-\1>/g)) {
    const [, kind, body] = match;
    const lines = body.split("\n");
    if (kind !== "mcp-hint") {
      try {
        const items = JSON.parse(lines.at(-1) ?? "");
        if (Array.isArray(items)) {
          sections.push({ kind, instruction: lines.slice(0, -1).join("\n"), items });
          continue;
        }
      } catch { /* Preserve unrecognized sections as text. */ }
    }
    sections.push({ kind, text: body });
  }
  return sections.length ? sections : undefined;
}

function turnInput(entry: User, sessionId: string) {
  const { files, attachments, preparedText, replayText, ...user } = entry;
  const source = preparedText !== undefined ? "acp_prepared" :
    replayText !== undefined ? "history_replay" : "local_draft";
  const prompt = preparedText === undefined ? undefined : [
    ...(preparedText.trim() ? [{ type: "text", text: preparedText }] : []),
    ...(files ?? []).map(file => file.content),
  ];
  return {
    ...user,
    source,
    attachments: files?.length ? files.map(({ name, size }) => ({ name, size })) : attachments,
    replayText,
    contextSections: contextSections(preparedText ?? replayText, user.text),
    request: prompt && { method: "session/prompt", params: { sessionId, prompt } },
    localAttachments: !prompt && files?.length ? files.map(file => file.content) : undefined,
  };
}

export function conversationExport(session: SessionViewModel) {
  const turns: { input: ReturnType<typeof turnInput>; entries: TimelineEntry[] }[] = [];
  const beforeFirstTurn: TimelineEntry[] = [];
  let entries = beforeFirstTurn;
  for (const entry of session.timeline) {
    if (entry.kind === "user") {
      entries = [];
      turns.push({ input: turnInput(entry, session.acpSessionId), entries });
    } else {
      entries.push(entry);
    }
  }
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    scope: "SoloLab 可见的会话快照。CLI 内部的系统指令、历史拼接、压缩及模型服务请求不可见。",
    sources: {
      acp_prepared: "本次运行中为 CLI 组装的 ACP 请求，不代表模型已接收。附件按原顺序排列。",
      history_replay: "CLI 回放的用户消息，replayText 保留回放中可见的上下文，可能不完整。",
      local_draft: "只有本地输入记录，未获得 ACP 请求。",
    },
    session: {
      id: session.id, acpSessionId: session.acpSessionId, title: session.title,
      provider: session.provider, cwd: session.cwd, updatedAt: session.updatedAt,
      running: session.runningTurn, stopReason: session.stopReason,
      model: session.models?.currentModelId, mode: session.modes?.currentModeId,
      speed: session.speed?.currentValue, contextUsage: session.contextUsage,
    },
    beforeFirstTurn,
    turns,
    terminals: session.terminals,
    fileChanges: session.fileChanges,
  };
}
