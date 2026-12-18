export const searchEngines = {
  Google: ["https://www.google.com/search", "q"],
  Bing: ["https://www.bing.com/search", "q"],
  百度: ["https://www.baidu.com/s", "wd"],
  DuckDuckGo: ["https://duckduckgo.com/", "q"],
} as const;

export type SearchEngine = keyof typeof searchEngines;
const preference = "sololab.browser.searchEngine";

export function readSearchEngine(): SearchEngine {
  try {
    const saved = localStorage.getItem(preference);
    if (saved && Object.hasOwn(searchEngines, saved)) return saved as SearchEngine;
  } catch {
    // Web storage may be unavailable in restricted WebViews.
  }
  return "Google";
}

export function saveSearchEngine(engine: SearchEngine) {
  localStorage.setItem(preference, engine);
}

export function browserAddress(input: string, engine = readSearchEngine()): string {
  const search = () => {
    const [base, param] = searchEngines[engine];
    const url = new URL(base);
    url.searchParams.set(param, value);
    return url.href;
  };
  const value = input.trim();
  if (!value) {
    throw new Error("请输入网址或搜索内容");
  }

  // Block dangerous or non-web URI schemes explicitly instead of silently searching.
  if (/^(?:javascript|data|file|vbscript|blob|chrome|about|ftp|mailto|tauri):/i.test(value)) {
    throw new Error("仅支持不含账号密码的 HTTP 或 HTTPS 网址");
  }

  const explicitHttp = /^https?:\/\//i.test(value);
  if (!explicitHttp && /\s/.test(value)) return search();
  const local = /^(?:localhost|(?:\d{1,3}\.){3}\d{1,3}|\[::1\])(?=[:/?#]|$)/i.test(value);
  const port = /^[\w-]+:\d+(?:[/?#]|$)/.test(value);
  const host = /^(?!\.)(?:[^\s/?#:@]+\.)+[a-z]{2,63}(?::\d+)?(?:[/?#]|$)/i.test(value);

  if (!explicitHttp && !local && !port && !host) {
    return search();
  }

  const prefix = explicitHttp ? "" : local || port ? "http://" : "https://";
  let url: URL;
  try {
    url = new URL(prefix + value);
  } catch {
    if (explicitHttp) {
      throw new Error("网址格式不正确");
    }
    return search();
  }

  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("仅支持不含账号密码的 HTTP 或 HTTPS 网址");
  }
  return url.href;
}
