import type { InspectorTab, RemoteBrowserTab } from "./workbenchStore";

interface TabState {
  inspectorTabs: InspectorTab[];
  activeInspectorTabId: number;
  nextInspectorTabId: number;
}

export function syncBrowserTabs<T extends TabState>(
  state: T,
  action: { workspaceId?: string | null; tabs: RemoteBrowserTab[]; resetBindings?: boolean; focusActive?: boolean; isolated?: boolean },
): T {
  if (!action.tabs.length && !action.resetBindings) return state;
  const belongs = (tab: InspectorTab) => tab.view === "browser" && tab.workspaceId === action.workspaceId;

  const labelFor = (remote: RemoteBrowserTab): string | undefined => {
    if (remote.label?.trim()) return remote.label.trim();
    if (remote.title.trim() && remote.title !== "about:blank") return remote.title.trim();
    if (/^https?:\/\//i.test(remote.url)) {
      try {
        return new URL(remote.url).hostname;
      } catch {
        return remote.url;
      }
    }
    return undefined;
  };

  // Keep one clean launch slot across session changes, even if attach fails.
  const anchor = state.inspectorTabs.find((t) => belongs(t) && t.id === state.activeInspectorTabId)
    ?? state.inspectorTabs.find(belongs);
  if (!anchor) return state;
  // The first inspector mount resets remote bindings before navigation completes.
  // Preserve only a pending local address for this workspace.
  const pending = !action.isolated && !anchor.browserTabId && anchor.browserUrl;
  const sourceTabs: InspectorTab[] = action.resetBindings
    ? state.inspectorTabs
        .filter((t) => !belongs(t) || t === anchor)
        .map((t) => t === anchor ? {
          ...t, browserTabId: undefined, browserTitle: undefined,
          browserUrl: pending ? t.browserUrl : undefined,
          browserActive: false, browserIsolated: action.isolated ?? t.browserIsolated,
        } : t)
    : state.inspectorTabs;

  const usedRemote = new Set<string>();
  const nextTabs: InspectorTab[] = [];
  for (const tab of sourceTabs) {
    if (!belongs(tab)) {
      nextTabs.push(tab);
      continue;
    }
    if (!tab.browserTabId) {
      nextTabs.push(tab);
      continue;
    }
    const match = action.tabs.find((r) => r.id === tab.browserTabId);
    if (match) {
      usedRemote.add(match.id);
      nextTabs.push({
        ...tab,
        browserActive: match.active,
        browserTitle: labelFor(match),
        browserUrl: match.url && match.url !== "about:blank" ? match.url : undefined,
      });
    }
  }

  const remaining = action.tabs.filter((r) => !usedRemote.has(r.id));
  for (let i = 0; i < nextTabs.length; i++) {
    const tab = nextTabs[i];
    if (!belongs(tab) || tab.browserTabId) continue;
    if (!remaining.length) continue;
    // A restored session already has a tab order. Focus the active ID below
    // without moving it to the first local slot.
    const pickIdx =
      !action.focusActive && tab.id === state.activeInspectorTabId
        ? Math.max(0, remaining.findIndex((r) => r.active))
        : 0;
    const [picked] = remaining.splice(pickIdx, 1);
    nextTabs[i] = {
      ...tab,
      browserTabId: picked.id,
      browserActive: picked.active,
      browserTitle: labelFor(picked),
      browserUrl: picked.url && picked.url !== "about:blank" ? picked.url : undefined,
    };
  }

  let nextId = state.nextInspectorTabId;
  if (remaining.length) {
    let insertAt = -1;
    for (let i = nextTabs.length - 1; i >= 0; i--) {
      if (belongs(nextTabs[i])) {
        insertAt = i + 1;
        break;
      }
    }
    const added: InspectorTab[] = remaining.map((remote) => ({
      id: nextId++,
      view: "browser",
      workspaceId: action.workspaceId,
      browserSessionId: anchor.browserSessionId,
      browserIsolated: anchor.browserIsolated,
      browserActive: remote.active,
      browserTabId: remote.id,
      browserTitle: labelFor(remote),
      browserUrl: remote.url && remote.url !== "about:blank" ? remote.url : undefined,
    }));
    if (insertAt >= 0) {
      nextTabs.splice(insertAt, 0, ...added);
    } else {
      nextTabs.push(...added);
    }
  }

  const prevActive = state.inspectorTabs.find((t) => t.id === state.activeInspectorTabId);
  const activeRemote = action.tabs.find((r) => r.active);
  const activeRemoteInspector = activeRemote
    ? nextTabs.find((t) => belongs(t) && t.browserTabId === activeRemote.id)
    : undefined;

  let activeInspectorTabId = state.activeInspectorTabId;
  const stillExists = nextTabs.some((t) => t.id === activeInspectorTabId);
  if (!stillExists) {
    activeInspectorTabId = activeRemoteInspector?.id ?? nextTabs[0]?.id ?? activeInspectorTabId;
  } else if (action.focusActive && prevActive && belongs(prevActive) && activeRemoteInspector) {
    activeInspectorTabId = activeRemoteInspector.id;
  }

  if (activeInspectorTabId === state.activeInspectorTabId &&
      nextTabs.length === state.inspectorTabs.length &&
      nextTabs.every((tab, i) => {
        const prev = state.inspectorTabs[i];
        return tab === prev || (tab.id === prev.id && tab.browserTitle === prev.browserTitle &&
          !!tab.browserActive === !!prev.browserActive && tab.browserIsolated === prev.browserIsolated &&
          tab.browserTabId === prev.browserTabId && tab.browserUrl === prev.browserUrl);
      })) return state;

  return {
    ...state,
    inspectorTabs: nextTabs,
    activeInspectorTabId,
    nextInspectorTabId: nextId,
  };
}
