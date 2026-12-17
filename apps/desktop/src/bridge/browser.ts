import { invoke } from "@tauri-apps/api/core";

export interface BrowserStatus {
  url: string;
  title: string;
  back: boolean;
  forward: boolean;
  loading: boolean;
  popup: string | null;
  notice: string | null;
}

type BrowserAction =
  | { type: "navigate"; url: string }
  | { type: "show"; bounds: { x: number; y: number; width: number; height: number } }
  | { type: "find"; text: string; backwards: boolean }
  | { type: "zoom"; factor: number }
  | { type: "hide" | "close" | "status" | "back" | "forward" | "reload" | "stop" | "print" };

// Keep layout, navigation and disposal in order, including React's development remount.
export function createBrowserClient(id: number) {
  let queue = Promise.resolve();
  return (action: BrowserAction) => {
    const result = queue.then(() => invoke<BrowserStatus | null>("browser_action", { id, action }));
    queue = result.then(
      () => {},
      () => {},
    );
    return result;
  };
}

export function browserAddress(input: string): string {
  const value = input.trim();
  const local = /^(?:localhost|(?:\d{1,3}\.){3}\d{1,3}|\[::1\])(?=[:/?#]|$)/i.test(value);
  const host = /^[^\s/?#:]+\.[^\s/?#:]+(?=[:/?#]|$)/.test(value);
  const port = /^[\w-]+:\d+(?:[/?#]|$)/.test(value);
  const explicit = /^[a-z][\w+.-]*:/i.test(value);
  if (!value || /^[~/]/.test(value)) throw new Error("请输入网址或搜索关键词");
  if (!local && !host && !port && !explicit) {
    return "https://www.bing.com/search?q=" + encodeURIComponent(value);
  }
  const prefix = local || port ? "http://" : explicit ? "" : "https://";
  let url: URL;
  try {
    url = new URL(prefix + value);
  } catch {
    throw new Error("网址格式不正确");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("仅支持不含账号密码的 HTTP 或 HTTPS 网址");
  }
  return url.href;
}
