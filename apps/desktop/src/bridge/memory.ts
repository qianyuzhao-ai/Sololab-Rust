import { invoke } from "@tauri-apps/api/core";
import type { MemoryEntry, MemoryIndex, MemoryRequest } from "@sololab/shared-types";
import { isTauriRuntime } from "./tauriBridge";

export async function memoryRequest<R extends MemoryRequest>(
  request: R,
): Promise<R extends { kind: "history" } ? MemoryEntry[] : R extends { kind: "search" } ? string[] : MemoryIndex> {
  if (isTauriRuntime()) return invoke("memory_request", { request });
  if (!import.meta.env.DEV) throw Error("请在桌面端打开记忆。");
  const response = await fetch("/__memory", {
    method: "POST",
    headers: { "content-type": "application/json", "x-sololab-preview": "memory" },
    body: JSON.stringify(request),
  });
  if (!response.ok) throw Error("无法连接临时记忆库。");
  const result = await response.json();
  if (result.error) throw Error(result.error);
  return result.data;
}

export function undoMemory(token: string) {
  return invoke<void>("memory_request", { request: { undo_token: token } });
}
