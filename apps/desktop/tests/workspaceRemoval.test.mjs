import test from "node:test";
import assert from "node:assert/strict";
import {
  canArchiveSession,
  checkWorkspaceRemoval,
  workspaceActiveSessions,
} from "../src/stores/workspaceRemoval.ts";

function makeSession(overrides = {}) {
  return {
    id: "s1",
    workspaceId: "ws-1",
    archivedAt: 0,
    provider: "codex",
    acpSessionId: "acp-1",
    starting: false,
    runningTurn: false,
    pendingPermissions: [],
    ...overrides,
  };
}

test("allows removing a workspace when it has no sessions or only archived sessions", () => {
  const sessions = [
    makeSession({ id: "s1", workspaceId: "ws-1", archivedAt: 1700000000000 }),
    makeSession({ id: "s2", workspaceId: "ws-2", archivedAt: 0 }),
    makeSession({ id: "s3", workspaceId: null, archivedAt: 0 }),
  ];

  assert.deepEqual(workspaceActiveSessions(sessions, "ws-1"), []);
  assert.deepEqual(checkWorkspaceRemoval(sessions, "ws-1"), {
    removable: true,
    activeCount: 0,
    archivableIds: [],
    blockedCount: 0,
  });
  assert.deepEqual(checkWorkspaceRemoval([], "ws-empty"), {
    removable: true,
    activeCount: 0,
    archivableIds: [],
    blockedCount: 0,
  });
});

test("blocks removal when any session under the workspace is unarchived", () => {
  const sessions = [
    makeSession({ id: "archived", workspaceId: "ws-1", archivedAt: 1700000000000 }),
    makeSession({ id: "idle", workspaceId: "ws-1", archivedAt: 0 }),
    makeSession({ id: "running", workspaceId: "ws-1", runningTurn: true }),
    makeSession({
      id: "waiting",
      workspaceId: "ws-1",
      pendingPermissions: [{ approvalId: "p1" }],
    }),
    makeSession({ id: "other", workspaceId: "ws-2", archivedAt: 0 }),
  ];

  assert.deepEqual(
    workspaceActiveSessions(sessions, "ws-1").map((s) => s.id),
    ["idle", "running", "waiting"],
  );
  assert.deepEqual(checkWorkspaceRemoval(sessions, "ws-1"), {
    removable: false,
    activeCount: 3,
    archivableIds: ["idle"],
    blockedCount: 2,
  });
});

test("canArchiveSession rejects custom providers, unindexed, starting, or busy sessions", () => {
  assert.equal(canArchiveSession(makeSession()), true);
  assert.equal(canArchiveSession(makeSession({ acpSessionId: "" })), false);
  assert.equal(canArchiveSession(makeSession({ starting: true })), false);
  assert.equal(canArchiveSession(makeSession({ runningTurn: true })), false);
  assert.equal(
    canArchiveSession(
      makeSession({ pendingElicitations: [{ elicitationId: "e1" }] }),
    ),
    false,
  );
  assert.equal(
    canArchiveSession(makeSession({ provider: { custom: "my-agent" } })),
    false,
  );
});
