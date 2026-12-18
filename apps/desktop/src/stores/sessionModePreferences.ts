import type {
  AgentProviderId,
  SessionModeInfo,
  SessionModelInfo,
  SessionSpeedOption,
} from "@sololab/shared-types";

export type ChatDefaults = {
  provider?: string;
  models: Record<string, SessionModelInfo>;
  modes: Record<string, string>;
  speeds: Record<string, string>;
};

export const CHAT_DEFAULTS_STORAGE_KEY = "sololab-chat-defaults";
export const SESSION_MODES_STORAGE_KEY = "sololab-session-modes";
export const SESSION_SPEEDS_STORAGE_KEY = "sololab-session-speeds";
const MAX_SESSION_MODES = 500;

export function providerPrefKey(provider: AgentProviderId): string {
  return typeof provider === "string" ? provider : `custom:${provider.custom}`;
}

export function sessionModeKey(provider: AgentProviderId, acpSessionId: string): string {
  return JSON.stringify([providerPrefKey(provider), acpSessionId]);
}

function getStorage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function isPermissionModeProvider(provider: AgentProviderId): boolean {
  // Pi exposes per-model thinking effort levels via ACP modes rather than permission modes.
  return provider !== "pi";
}

export function readChatDefaults(storage: Storage | null = getStorage()): ChatDefaults {
  try {
    const raw = storage?.getItem(CHAT_DEFAULTS_STORAGE_KEY);
    const value = JSON.parse(raw ?? "null");
    if (value && typeof value === "object") {
      const models =
        value.models && typeof value.models === "object" ? { ...value.models } : {};
      const modes: Record<string, string> = {};
      if (value.modes && typeof value.modes === "object") {
        for (const [k, v] of Object.entries(value.modes)) {
          if (typeof v === "string" && v.trim()) modes[k] = v;
        }
      }
      const speeds: Record<string, string> = {};
      if (value.speeds && typeof value.speeds === "object") {
        for (const [k, v] of Object.entries(value.speeds)) {
          if (typeof v === "string" && v.trim()) speeds[k] = v;
        }
      }
      return {
        provider: typeof value.provider === "string" ? value.provider : undefined,
        models,
        modes,
        speeds,
      };
    }
  } catch {
    /* Ignore invalid local preferences. */
  }
  return { models: {}, modes: {}, speeds: {} };
}

export function writeChatDefaults(
  next: ChatDefaults,
  storage: Storage | null = getStorage(),
): ChatDefaults {
  try {
    storage?.setItem(CHAT_DEFAULTS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* Ignore storage quota or access errors. */
  }
  return next;
}

export function readProviderMode(
  provider: AgentProviderId,
  storage: Storage | null = getStorage(),
): string | undefined {
  if (!isPermissionModeProvider(provider)) return undefined;
  return readChatDefaults(storage).modes[providerPrefKey(provider)];
}

export function saveProviderMode(
  provider: AgentProviderId,
  modeId: string | undefined,
  storage: Storage | null = getStorage(),
): ChatDefaults {
  const current = readChatDefaults(storage);
  if (!isPermissionModeProvider(provider)) return current;
  const key = providerPrefKey(provider);
  const modes = { ...current.modes };
  const trimmed = modeId?.trim();
  if (trimmed) modes[key] = trimmed;
  else delete modes[key];
  return writeChatDefaults({ ...current, modes }, storage);
}

function readSessionModesMap(storage: Storage | null = getStorage()): Record<string, string> {
  try {
    const raw = storage?.getItem(SESSION_MODES_STORAGE_KEY);
    const data = JSON.parse(raw ?? "{}");
    const modes: Record<string, string> = {};
    if (data && typeof data === "object") {
      for (const [key, value] of Object.entries(data)) {
        if (typeof value === "string" && value.trim()) modes[key] = value;
      }
    }
    return modes;
  } catch {
    return {};
  }
}

export function readSessionMode(
  provider: AgentProviderId,
  acpSessionId: string,
  storage: Storage | null = getStorage(),
): string | undefined {
  if (!isPermissionModeProvider(provider) || !acpSessionId) return undefined;
  return readSessionModesMap(storage)[sessionModeKey(provider, acpSessionId)];
}

export function saveSessionMode(
  provider: AgentProviderId,
  acpSessionId: string,
  modeId: string,
  storage: Storage | null = getStorage(),
): void {
  const trimmed = modeId.trim();
  if (!isPermissionModeProvider(provider) || !acpSessionId || !trimmed) return;
  const map = readSessionModesMap(storage);
  const key = sessionModeKey(provider, acpSessionId);
  // Refresh insertion order so pruning evicts the oldest entries first.
  delete map[key];
  map[key] = trimmed;
  const keys = Object.keys(map);
  if (keys.length > MAX_SESSION_MODES) {
    for (const staleKey of keys.slice(0, keys.length - MAX_SESSION_MODES)) {
      delete map[staleKey];
    }
  }
  try {
    storage?.setItem(SESSION_MODES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* Ignore storage quota or access errors. */
  }
}

export function resolveDraftMode(
  provider: AgentProviderId,
  selectedMode: string | undefined,
  savedMode: string | undefined,
  availableModes?: SessionModeInfo[],
): string | undefined {
  if (!isPermissionModeProvider(provider)) return selectedMode;
  const candidate = selectedMode ?? savedMode;
  if (!candidate) return undefined;
  if (availableModes?.length && !availableModes.some((mode) => mode.id === candidate)) {
    return undefined;
  }
  return candidate;
}

export function resolveRestoreMode(
  session: {
    provider: AgentProviderId;
    acpSessionId: string;
    live: boolean;
    modes: { currentModeId: string } | null;
  },
  storage: Storage | null = getStorage(),
): string | undefined {
  if (!isPermissionModeProvider(session.provider)) return undefined;
  if (session.live && session.modes?.currentModeId) {
    return session.modes.currentModeId;
  }
  return (
    readSessionMode(session.provider, session.acpSessionId, storage) ??
    readProviderMode(session.provider, storage)
  );
}

export function readProviderSpeed(
  provider: AgentProviderId,
  storage: Storage | null = getStorage(),
): string | undefined {
  return readChatDefaults(storage).speeds[providerPrefKey(provider)];
}

export function saveProviderSpeed(
  provider: AgentProviderId,
  speed: string | undefined,
  storage: Storage | null = getStorage(),
): ChatDefaults {
  const current = readChatDefaults(storage);
  const key = providerPrefKey(provider);
  const speeds = { ...current.speeds };
  const trimmed = speed?.trim();
  if (trimmed) speeds[key] = trimmed;
  else delete speeds[key];
  return writeChatDefaults({ ...current, speeds }, storage);
}

function readSessionSpeedsMap(storage: Storage | null = getStorage()): Record<string, string> {
  try {
    const raw = storage?.getItem(SESSION_SPEEDS_STORAGE_KEY);
    const data = JSON.parse(raw ?? "{}");
    const speeds: Record<string, string> = {};
    if (data && typeof data === "object") {
      for (const [key, value] of Object.entries(data)) {
        if (typeof value === "string" && value.trim()) speeds[key] = value;
      }
    }
    return speeds;
  } catch {
    return {};
  }
}

export function readSessionSpeed(
  provider: AgentProviderId,
  acpSessionId: string,
  storage: Storage | null = getStorage(),
): string | undefined {
  if (!acpSessionId) return undefined;
  return readSessionSpeedsMap(storage)[sessionModeKey(provider, acpSessionId)];
}

export function saveSessionSpeed(
  provider: AgentProviderId,
  acpSessionId: string,
  speed: string,
  storage: Storage | null = getStorage(),
): void {
  const trimmed = speed.trim();
  if (!acpSessionId || !trimmed) return;
  const map = readSessionSpeedsMap(storage);
  const key = sessionModeKey(provider, acpSessionId);
  delete map[key];
  map[key] = trimmed;
  const keys = Object.keys(map);
  if (keys.length > MAX_SESSION_MODES) {
    for (const staleKey of keys.slice(0, keys.length - MAX_SESSION_MODES)) {
      delete map[staleKey];
    }
  }
  try {
    storage?.setItem(SESSION_SPEEDS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* Ignore storage quota or access errors. */
  }
}

export function resolveDraftSpeed(
  selectedSpeed: string | undefined,
  savedSpeed: string | undefined,
  availableOptions?: SessionSpeedOption[],
): string | undefined {
  const candidate = selectedSpeed ?? savedSpeed;
  if (!candidate) return undefined;
  if (availableOptions?.length && !availableOptions.some((opt) => opt.value === candidate)) {
    return undefined;
  }
  return candidate;
}

export function resolveRestoreSpeed(
  session: {
    provider: AgentProviderId;
    acpSessionId: string;
    live: boolean;
    speed: { currentValue: string } | null;
  },
  storage: Storage | null = getStorage(),
): string | undefined {
  if (session.live && session.speed?.currentValue) {
    return session.speed.currentValue;
  }
  return readSessionSpeed(session.provider, session.acpSessionId, storage);
}
