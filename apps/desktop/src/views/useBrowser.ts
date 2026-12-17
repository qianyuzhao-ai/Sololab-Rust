import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { browserAddress, createBrowserClient, type BrowserStatus } from "../bridge/browser";
import { isTauriRuntime } from "../bridge/tauriBridge";

export interface BrowserProps {
  id: number;
  active: boolean;
  initialUrl: string;
  onTitle: (id: number, title: string) => void;
  onOpenTab: (url: string) => void;
}

const blank: BrowserStatus = {
  url: "",
  title: "",
  loading: false,
  back: false,
  forward: false,
  popup: null,
  notice: null,
};

export function useBrowser(
  { id, active, initialUrl, onTitle, onOpenTab }: BrowserProps,
  covered: boolean,
) {
  const host = useRef<HTMLDivElement>(null);
  const client = useMemo(() => createBrowserClient(id), [id]);
  const [page, setPage] = useState(blank);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [requested, setRequested] = useState("");
  const [history, setHistory] = useState<BrowserStatus[]>([]);
  const [zoom, setZoom] = useState(100);
  const [draft, setDraft] = useState<string | null>(null);
  const send = useCallback(
    (action: Parameters<typeof client>[0]) =>
      client(action).catch((reason) => {
        setError(String(reason));
        return null;
      }),
    [client],
  );

  const navigate = useCallback(
    (input: string) => {
      if (!input.trim() || !isTauriRuntime()) return;
      try {
        const url = browserAddress(input);
        setDraft(null);
        setError("");
        setRequested(url);
        setPage((current) => ({ ...current, url, loading: true }));
        void send({ type: "navigate", url });
      } catch (reason) {
        setNotice((reason as Error).message);
      }
    },
    [send],
  );

  useEffect(() => {
    if (!isTauriRuntime()) return;
    navigate(initialUrl);
    return () => {
      void client({ type: "close" }).catch(console.error);
    };
  }, [client, initialUrl, navigate]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const visible = active && !covered && !error && !!requested;
  useLayoutEffect(() => {
    const element = host.current;
    if (!visible || !element) return;
    let previous = "";
    const sync = () => {
      const rect = element.getBoundingClientRect();
      const bounds = {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
      const key = JSON.stringify(bounds);
      if (key === previous) return;
      previous = key;
      if (bounds.width && bounds.height) void send({ type: "show", bounds });
      else void send({ type: "hide" });
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(element);
    window.addEventListener("resize", sync);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", sync);
      void send({ type: "hide" });
    };
  }, [visible, send]);

  // Read native history, including redirects, in-page navigation and swipe gestures.
  useEffect(() => {
    if (!active || !requested || error) return;
    let cancelled = false;
    let timer: number;
    async function poll() {
      const next = await send({ type: "status" });
      if (cancelled || !next) return;
      if (next.popup) onOpenTab(next.popup);
      if (next.notice) setNotice(next.notice);
      if (!next.loading && !next.url) {
        setError("无法打开网页，请检查网址或网络连接。");
        return;
      }
      setPage((prev) =>
        prev.url === next.url &&
        prev.title === next.title &&
        prev.loading === next.loading &&
        prev.back === next.back &&
        prev.forward === next.forward
          ? prev
          : next,
      );
      timer = window.setTimeout(poll, next.loading ? 180 : 650);
    }
    timer = window.setTimeout(poll, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [active, requested, error, send, onOpenTab]);

  useEffect(() => {
    if (!/^https?:\/\//i.test(page.url) || page.loading) return;
    onTitle(id, page.title || new URL(page.url).hostname);
    setHistory((items) => [page, ...items.filter((entry) => entry.url !== page.url)].slice(0, 80));
  }, [id, page, onTitle]);

  function changeZoom(value: number) {
    setZoom(value);
    void send({ type: "zoom", factor: value / 100 });
  }

  return {
    host,
    page,
    error,
    notice,
    history,
    zoom,
    draft,
    requested,
    setDraft,
    setNotice,
    navigate,
    changeZoom,
    send,
  };
}
