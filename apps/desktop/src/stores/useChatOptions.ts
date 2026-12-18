import { useCallback, useEffect, useRef, useState } from "react";
import { providerKey } from "@sololab/ui";
import type {
  ActiveSessionSummary,
  AgentProviderId,
  AgentHealthStatus,
  HostBridge,
  SessionModelInfo,
} from "@sololab/shared-types";
import {
  isPermissionModeProvider,
  readChatDefaults,
  resolveDraftMode,
  resolveDraftSpeed,
  saveProviderMode,
  saveProviderSpeed,
  writeChatDefaults,
} from "./sessionModePreferences";

type Catalog = Pick<ActiveSessionSummary, "models" | "modes" | "speed"> & {
  loading?: boolean;
  requestedModel?: string;
  error?: string;
};

export function useChatOptions(
  bridge: HostBridge,
  agents: AgentHealthStatus[],
) {
  const [defaults, setDefaults] = useState(() => readChatDefaults());
  const [catalogs, setCatalogs] = useState<Record<string, Catalog>>({});
  const pending = useRef(new Set<string>());
  const [override, setOverride] = useState<AgentProviderId>();
  const [model, setModel] = useState<string>();
  const [mode, setMode] = useState<string>();
  const [speed, setSpeedState] = useState<string>();
  const ready = agents.filter((a) => a.acpReady && a.handshakeOk !== false);
  const preferred =
    ready.find((a) => providerKey(a.provider) === defaults.provider) ??
    ready.find((a) => a.provider === "codex") ??
    ready[0] ??
    agents[0];
  const provider = override ?? preferred?.provider ?? "codex";
  const key = providerKey(provider);
  const catalog = catalogs[key];
  const savedModel = defaults.models[key];
  const savedMode = isPermissionModeProvider(provider)
    ? defaults.modes[key]
    : undefined;
  const savedSpeed = defaults.speeds[key];
  const models =
    catalog?.models?.availableModels ?? (savedModel ? [savedModel] : []);

  async function load(target: AgentProviderId, refresh = false, modelId?: string) {
    const id = providerKey(target);
    modelId ??= target === "pi" ? defaults.models[id]?.modelId : undefined;
    if (
      pending.current.has(id) ||
      (!refresh &&
        catalogs[id] &&
        !catalogs[id].error &&
        (!modelId || catalogs[id].models?.currentModelId === modelId))
    )
      return;
    pending.current.add(id);
    setCatalogs((prev) => ({
      ...prev,
      [id]: { ...prev[id], loading: !prev[id]?.models, error: undefined },
    }));
    try {
      const { models, modes, speed } = await bridge.startSession({
        workspaceId: null,
        provider: target,
        preview: true,
        modelId,
      });
      setCatalogs((prev) => ({
        ...prev,
        [id]: { models, modes, speed, requestedModel: modelId },
      }));
    } catch (error) {
      setCatalogs((prev) => ({
        ...prev,
        [id]: { ...prev[id], loading: false, error: String(error) },
      }));
    } finally {
      pending.current.delete(id);
    }
  }

  // Pi reports model-specific thinking modes. Keep the menu available while
  // updating them, including when a second selection overtakes the first.
  useEffect(() => {
    if (provider !== "pi" || !catalog?.models || catalog.error) return;
    const selected = model ?? savedModel?.modelId;
    if (selected && selected !== catalog.requestedModel && selected !== catalog.models.currentModelId)
      void load(provider, false, selected);
  }, [provider, model, savedModel, catalog]);

  function reset(next?: AgentProviderId) {
    setOverride(next);
    setModel(undefined);
    setMode(undefined);
    setSpeedState(undefined);
  }

  const rememberMode = useCallback((target: AgentProviderId, modeId: string) => {
    if (!isPermissionModeProvider(target)) return;
    setDefaults(saveProviderMode(target, modeId));
  }, []);

  function selectMode(modeId: string) {
    setMode(modeId);
    if (isPermissionModeProvider(provider)) {
      setDefaults(saveProviderMode(provider, modeId));
    }
  }

  const rememberSpeed = useCallback((target: AgentProviderId, value: string) => {
    setDefaults(saveProviderSpeed(target, value));
  }, []);

  function selectSpeed(value: string) {
    setSpeedState(value);
    setDefaults(saveProviderSpeed(provider, value));
  }

  function save(
    target: AgentProviderId,
    selection: SessionModelInfo | undefined,
    primary: boolean,
  ) {
    const id = providerKey(target);
    const current = readChatDefaults();
    const next = {
      ...current,
      models: { ...current.models },
      modes: { ...current.modes },
      speeds: { ...current.speeds },
    };
    if (primary) next.provider = id;
    if (selection)
      next.models[id] = { modelId: selection.modelId, name: selection.name };
    else delete next.models[id];
    writeChatDefaults(next);
    setDefaults(next);
    if (primary) reset();
  }
  return {
    defaults,
    catalogs,
    provider,
    preferred: preferred?.provider,
    models,
    catalog,
    modelId: model ?? savedModel?.modelId,
    modeId: resolveDraftMode(
      provider,
      mode,
      savedMode,
      catalog?.modes?.availableModes,
    ),
    speedValue: resolveDraftSpeed(
      speed,
      savedSpeed,
      catalog?.speed?.availableOptions,
    ),
    selectModel(modelId: string, modeId?: string) {
      setModel(modelId);
      if (modeId !== undefined) setMode(modeId);
    },
    setMode: selectMode,
    rememberMode,
    setSpeed: selectSpeed,
    rememberSpeed,
    reset,
    load,
    save,
  };
}
export type ChatOptions = ReturnType<typeof useChatOptions>;
