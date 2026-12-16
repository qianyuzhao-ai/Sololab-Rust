import { providerKey } from "@sololab/ui";
import type { AcpSessionInfo, AgentProviderId } from "@sololab/shared-types";
import type { SessionViewModel } from "./workbenchStore";

export function sessionKey(provider: AgentProviderId, id: string) {
  return JSON.stringify([providerKey(provider), id]);
}

export function canArchive(session: SessionViewModel) {
  return (
    typeof session.provider === "string" &&
    !!session.acpSessionId &&
    !session.starting &&
    !session.runningTurn &&
    !session.pendingPermissions.length
  );
}

const prefix = "sololab-hidden-session:";

export function setHidden(session: SessionViewModel, hidden: boolean) {
  const key = prefix + sessionKey(session.provider, session.acpSessionId);
  if (!hidden) {
    localStorage.removeItem(key);
    return;
  }
  localStorage.setItem(
    key,
    JSON.stringify({
      archivedAt: Date.now(),
      updatedAt: Date.parse(session.updatedAt) || 0,
    }),
  );
}

// A newer CLI update brings a locally hidden session back into the sidebar.
export function archiveTime(provider: AgentProviderId, item: AcpSessionInfo) {
  if (provider === "codex")
    return item.archived ? Date.parse(item.updatedAt ?? "") || 1 : 0;
  const key = prefix + sessionKey(provider, item.sessionId);
  const raw = localStorage.getItem(key);
  if (!raw) return 0;
  let record;
  try {
    record = JSON.parse(raw);
  } catch {
    return 0;
  }
  if (!Number.isFinite(record?.archivedAt)) return 0;
  if (
    Date.parse(item.updatedAt ?? "") >
    Math.max(record.archivedAt, record.updatedAt ?? 0)
  ) {
    localStorage.removeItem(key);
    return 0;
  }
  return record.archivedAt as number;
}
