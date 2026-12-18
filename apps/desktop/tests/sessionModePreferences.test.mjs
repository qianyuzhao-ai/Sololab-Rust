import test from "node:test";
import assert from "node:assert/strict";
import {
  readChatDefaults,
  readProviderMode,
  readSessionMode,
  resolveDraftMode,
  resolveRestoreMode,
  saveProviderMode,
  saveSessionMode,
} from "../src/stores/sessionModePreferences.ts";

function createMemoryStorage() {
  const data = new Map();
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
    clear() {
      data.clear();
    },
    key(index) {
      return [...data.keys()][index] ?? null;
    },
    get length() {
      return data.size;
    },
  };
}

test("persists provider permission modes independently and preserves existing models", () => {
  const storage = createMemoryStorage();
  storage.setItem(
    "sololab-chat-defaults",
    JSON.stringify({
      provider: "agy",
      models: { agy: { modelId: "gemini-4-neon-high", name: "Gemini 4 Neon High" } },
    }),
  );

  saveProviderMode("agy", "sololab-agy-full-access", storage);
  saveProviderMode("codex", "full-access", storage);
  saveProviderMode("pi", "high", storage);

  const defaults = readChatDefaults(storage);
  assert.equal(defaults.provider, "agy");
  assert.equal(defaults.models.agy.modelId, "gemini-4-neon-high");
  assert.equal(readProviderMode("agy", storage), "sololab-agy-full-access");
  assert.equal(readProviderMode("codex", storage), "full-access");
  assert.equal(readProviderMode("pi", storage), undefined);
});

test("resolveDraftMode prefers saved mode unless unavailable in loaded catalog", () => {
  const modes = [
    { id: "default", name: "Default" },
    { id: "sololab-agy-full-access", name: "Full Access" },
  ];

  assert.equal(
    resolveDraftMode("agy", undefined, "sololab-agy-full-access", modes),
    "sololab-agy-full-access",
  );
  assert.equal(
    resolveDraftMode("agy", undefined, "sololab-agy-full-access", undefined),
    "sololab-agy-full-access",
  );
  assert.equal(
    resolveDraftMode("agy", undefined, "removed-mode", modes),
    undefined,
  );
  assert.equal(
    resolveDraftMode("pi", "high", "sololab-agy-full-access", modes),
    "high",
  );
  assert.equal(
    resolveDraftMode("pi", undefined, "high", modes),
    undefined,
  );
});

test("resolveRestoreMode keeps live mode, then session mode, then provider default, ignoring preview defaults", () => {
  const storage = createMemoryStorage();
  saveProviderMode("agy", "sololab-agy-full-access", storage);
  saveSessionMode("agy", "sess-plan", "plan", storage);

  // Live session reloading due to stale keeps its active mode.
  assert.equal(
    resolveRestoreMode(
      {
        provider: "agy",
        acpSessionId: "sess-1",
        live: true,
        modes: { currentModeId: "auto" },
      },
      storage,
    ),
    "auto",
  );

  // Preview session promoted to live must ignore preview's "default" mode and restore saved session mode.
  assert.equal(
    resolveRestoreMode(
      {
        provider: "agy",
        acpSessionId: "sess-plan",
        live: false,
        modes: { currentModeId: "default" },
      },
      storage,
    ),
    "plan",
  );

  // Historical session with no per-session mode inherits the provider's saved permission preference.
  assert.equal(
    resolveRestoreMode(
      {
        provider: "agy",
        acpSessionId: "sess-history",
        live: false,
        modes: { currentModeId: "default" },
      },
      storage,
    ),
    "sololab-agy-full-access",
  );

  // Pi thinking effort is never restored as a permission mode.
  assert.equal(
    resolveRestoreMode(
      {
        provider: "pi",
        acpSessionId: "sess-pi",
        live: true,
        modes: { currentModeId: "high" },
      },
      storage,
    ),
    undefined,
  );
  assert.equal(readSessionMode("agy", "sess-plan", storage), "plan");
});
