import { invoke } from "@tauri-apps/api/core";
import type { NoteOperations, NoteRequest } from "@sololab/shared-types";
import { isTauriRuntime } from "./tauriBridge";

export async function notesRequest<R extends NoteRequest>(request: R): Promise<NoteOperations[R["kind"]][1]> {
  if (isTauriRuntime()) return invoke("notes_request", { request });
  if (!import.meta.env.DEV) throw Error("请在桌面端打开笔记。");
  const response = await fetch("/__notes", {
    method: "POST",
    headers: { "content-type": "application/json", "x-sololab-preview": "notes" },
    body: JSON.stringify(request),
  });
  if (!response.ok) throw Error("无法连接临时笔记库。");
  const result = await response.json();
  if (result.error) throw Error(result.error);
  return result.data;
}
