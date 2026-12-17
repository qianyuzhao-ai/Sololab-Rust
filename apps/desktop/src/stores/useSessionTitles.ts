import { useCallback, useState } from "react";
import { sessionKey } from "./sessionArchive";
import type { SessionViewModel } from "./workbenchStore";

const storageKey = "sololab-session-titles";

function keyOf(session: SessionViewModel) {
  return sessionKey(session.provider, session.acpSessionId);
}

function readTitles(): Record<string, string> {
  const data = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
  const titles: Record<string, string> = {};
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === "string" && value.trim()) titles[key] = value;
  }
  return titles;
}

export function useSessionTitles() {
  const [titles, setTitles] = useState<Record<string, string>>(() => {
    try {
      return readTitles();
    } catch {
      return {};
    }
  });

  // Keep automatic titles in the session reducer so restoring one always
  // reveals the latest CLI title, including changes received during a turn.
  const displaySession = useCallback((session: SessionViewModel) => {
    const title = titles[keyOf(session)];
    return title ? { ...session, title } : session;
  }, [titles]);

  function renameSession(session: SessionViewModel, value: string | null) {
    const next = readTitles();
    const key = keyOf(session);
    if (value === null) delete next[key];
    else next[key] = value.trim();
    localStorage.setItem(storageKey, JSON.stringify(next));
    setTitles(next);
  }

  return {
    displaySession,
    renameSession,
    hasCustomTitle: (session: SessionViewModel) => !!titles[keyOf(session)],
  };
}
