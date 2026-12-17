import { useEffect, useRef, useState } from "react";
import { providerKey } from "@sololab/ui";
import type {
  ActiveSessionSummary,
  AgentProviderId,
  AgentHealthStatus,
  HostBridge,
  SessionModelInfo,
} from "@sololab/shared-types";

type Defaults = { provider?: string; models: Record<string, SessionModelInfo> };
type Catalog = Pick<ActiveSessionSummary, "models" | "modes"> & {
  loading?: boolean;
  requestedModel?: string;
  error?: string;
};
const storageKey = "sololab-chat-defaults";

function readDefaults(): Defaults {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (value?.models && typeof value.models === "object") return value;
  } catch {
    /* Ignore invalid local preferences. */
  }
  return { models: {} };
}

export function useChatOptions(
  bridge: HostBridge,
  agents: AgentHealthStatus[],
) {
  const [defaults, setDefaults] = useState(readDefaults);
  const [catalogs, setCatalogs] = useState<Record<string, Catalog>>({});
  const pending = useRef(new Set<string>());
  const [override, setOverride] = useState<AgentProviderId>();
  const [model, setModel] = useState<string>();
  const [mode, setMode] = useState<string>();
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
      const { models, modes } = await bridge.startSession({
        workspaceId: null,
        provider: target,
        preview: true,
        modelId,
      });
      setCatalogs((prev) => ({
        ...prev,
        [id]: { models, modes, requestedModel: modelId },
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
  }
  function save(
    target: AgentProviderId,
    selection: SessionModelInfo | undefined,
    primary: boolean,
  ) {
    const id = providerKey(target);
    const next = { ...defaults, models: { ...defaults.models } };
    if (primary) next.provider = id;
    if (selection)
      next.models[id] = { modelId: selection.modelId, name: selection.name };
    else delete next.models[id];
    localStorage.setItem(storageKey, JSON.stringify(next));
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
    modeId: mode,
    selectModel(modelId: string, modeId?: string) {
      setModel(modelId);
      if (modeId !== undefined) setMode(modeId);
    },
    setMode,
    reset,
    load,
    save,
  };
}
export type ChatOptions = ReturnType<typeof useChatOptions>;
