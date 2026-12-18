import type { BrowserTabInfo } from "../bridge/browser";

export function placeholderTitle(tab: BrowserTabInfo) {
  if (!/^https?:\/\//i.test(tab.url)) return false;
  const title = tab.title.trim();
  if (!title || title === "about:blank") return true;
  const compact = (s: string) => s.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");
  return compact(title) === compact(tab.url) || compact(title) === compact(tab.url).split("/")[0];
}

export function mergeTitles(previous: BrowserTabInfo[], incoming: BrowserTabInfo[]) {
  return incoming.map((tab) => {
    const old = previous.find((item) => item.id === tab.id && item.url === tab.url);
    return old && placeholderTitle(tab) && !placeholderTitle(old)
      ? { ...tab, title: old.title }
      : tab;
  });
}

export interface PopupIntent {
  source: string;
  known: Set<string>;
  expires: number;
  focus: boolean;
}

export function newPopup(intent: PopupIntent, tabs: BrowserTabInfo[], now: number) {
  if (!intent.focus || now > intent.expires || !tabs.some((t) => t.active && t.id === intent.source)) {
    return undefined;
  }
  // Multiple rapid clicks can arrive in a single tab snapshot.
  for (let i = tabs.length - 1; i >= 0; i--) {
    if (!intent.known.has(tabs[i].id)) return tabs[i];
  }
  return undefined;
}

export function verificationPage(url: string) {
  try {
    const { hostname, pathname } = new URL(url);
    return (/(^|\.)google\.com$/.test(hostname) && pathname.startsWith("/sorry/")) ||
      (hostname === "bioc-static.cdn.bcebos.com" && pathname.endsWith("/ds_svcp.html")) ||
      hostname === "wappass.baidu.com";
  } catch {
    return false;
  }
}
