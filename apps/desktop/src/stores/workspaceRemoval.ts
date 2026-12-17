import type { SessionViewModel } from "./workbenchStore";

export type SessionArchiveSnapshot = Pick<
  SessionViewModel,
  | "id"
  | "workspaceId"
  | "archivedAt"
  | "provider"
  | "acpSessionId"
  | "starting"
  | "runningTurn"
  | "pendingPermissions"
> &
  Partial<Pick<SessionViewModel, "pendingElicitations">>;

export function workspaceActiveSessions<
  T extends Pick<SessionViewModel, "workspaceId" | "archivedAt">,
>(sessions: readonly T[], workspaceId: string): T[] {
  return sessions.filter(
    (session) => session.workspaceId === workspaceId && !session.archivedAt,
  );
}

export function canArchiveSession(
  session: Pick<
    SessionViewModel,
    "provider" | "acpSessionId" | "starting" | "runningTurn" | "pendingPermissions"
  > &
    Partial<Pick<SessionViewModel, "pendingElicitations">>,
): boolean {
  return (
    typeof session.provider === "string" &&
    !!session.acpSessionId &&
    !session.starting &&
    !session.runningTurn &&
    !session.pendingPermissions.length &&
    !(session.pendingElicitations?.length ?? 0)
  );
}

export interface WorkspaceRemovalCheck {
  removable: boolean;
  activeCount: number;
  archivableIds: string[];
  blockedCount: number;
}

export function checkWorkspaceRemoval(
  sessions: readonly SessionArchiveSnapshot[],
  workspaceId: string,
): WorkspaceRemovalCheck {
  const active = workspaceActiveSessions(sessions, workspaceId);
  const archivableIds = active.filter(canArchiveSession).map((s) => s.id);
  return {
    removable: active.length === 0,
    activeCount: active.length,
    archivableIds,
    blockedCount: active.length - archivableIds.length,
  };
}
