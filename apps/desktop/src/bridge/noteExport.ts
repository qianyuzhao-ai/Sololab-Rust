import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "./tauriBridge";

export async function exportMarkdown(title: string, markdown: string) {
  if (isTauriRuntime()) {
    const path = await invoke<string | null>("export_note_markdown", { title, markdown });
    return path ? `已导出到 ${path}` : "";
  }

  const name = Array.from(title).slice(0, 60).join("")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/^[ .]+|[ .]+$/g, "") || "无标题";
  const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name}.md`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return `已请求下载 ${link.download}`;
}
