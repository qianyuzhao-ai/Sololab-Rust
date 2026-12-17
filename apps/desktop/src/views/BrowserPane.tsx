import { matchesKey } from "@sololab/ui";
import { useEffect, useRef, useState } from "react";
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  BookMarkedIcon,
  CopyIcon,
  GlobeIcon,
  HistoryIcon,
  MinusIcon,
  MoreHorizontalIcon,
  PlusIcon,
  PrinterIcon,
  RefreshCwIcon,
  SearchIcon,
  StarIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import { Button, cn } from "@sololab/ui";
import { isTauriRuntime } from "../bridge/tauriBridge";
import { useBrowser, type BrowserProps } from "./useBrowser";

interface Bookmark {
  url: string;
  title: string;
}
const key = "sololab-browser-bookmarks";

function readBookmarks(): Bookmark[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? "[]");
    return list.filter(
      (entry: Bookmark) => typeof entry?.title === "string" && /^https?:\/\//i.test(entry.url),
    );
  } catch {
    return [];
  }
}

function Tool({
  icon: Icon,
  label,
  onClick,
  disabled,
  selected,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  selected?: boolean;
}) {
  return (
    <Button
      aria-label={label}
      title={label}
      type="button"
      size="icon-sm"
      variant="ghost"
      className={cn(
        "size-7 shrink-0 rounded-md text-oreo-secondary hover:bg-oreo-hover",
        selected && "bg-oreo-subtle text-foreground",
      )}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon className="size-3.5" strokeWidth={1.8} />
    </Button>
  );
}

export function BrowserPane(props: BrowserProps) {
  const [menu, setMenu] = useState(false);
  const [list, setList] = useState<"bookmarks" | "history">("bookmarks");
  const [bookmarks, setBookmarks] = useState(readBookmarks);
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  const address = useRef<HTMLInputElement>(null);
  const browser = useBrowser(props, menu);
  const { page, requested, send, navigate, zoom, changeZoom } = browser;
  const saved = bookmarks.some((item) => item.url === page.url);
  const entries = list === "bookmarks" ? bookmarks : browser.history;
  const ready = !!page.url && !browser.error;

  useEffect(() => {
    if (!props.active) return;
    setBookmarks(readBookmarks());
    if (!requested) address.current?.focus();
    const shortcut = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      if (matchesKey("address", event)) {
        event.preventDefault();
        address.current?.select();
      } else if (matchesKey("find", event) && requested) {
        if (event.target instanceof Element && event.target.closest("[data-message-search-scope]")) return;
        event.preventDefault();
        setMenu(false);
        setFinding(true);
      }
    };
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, [props.active, requested]);

  function bookmark(entry: Bookmark) {
    const items = readBookmarks();
    const next = items.some((item) => item.url === entry.url)
      ? items.filter((item) => item.url !== entry.url)
      : [{ url: entry.url, title: entry.title }, ...items];
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setBookmarks(next);
    } catch {
      browser.setNotice("无法保存书签");
    }
  }

  function visit(value: string) {
    setMenu(false);
    setFinding(false);
    navigate(value);
    address.current?.blur();
  }

  function find(backwards: boolean) {
    if (query) void send({ type: "find", text: query, backwards });
  }

  if (!isTauriRuntime()) {
    return <p className="p-4 text-xs text-oreo-secondary">请在 Sololab 桌面端打开内置浏览器。</p>;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs">
      <form
        className="flex shrink-0 items-center gap-0.5 border-b border-oreo-border-subtle px-2 py-2"
        onSubmit={(event) => {
          event.preventDefault();
          visit(address.current?.value ?? "");
        }}
      >
        <Tool
          icon={ArrowLeftIcon}
          label="后退"
          disabled={!page.back}
          onClick={() => {
            setMenu(false);
            void send({ type: "back" });
          }}
        />
        <Tool
          icon={ArrowRightIcon}
          label="前进"
          disabled={!page.forward}
          onClick={() => {
            setMenu(false);
            void send({ type: "forward" });
          }}
        />
        <Tool
          icon={page.loading && !browser.error ? XIcon : RefreshCwIcon}
          label={page.loading && !browser.error ? "停止加载" : "刷新"}
          disabled={!requested}
          onClick={() => {
            setMenu(false);
            if (browser.error) visit(requested);
            else void send({ type: page.loading ? "stop" : "reload" });
          }}
        />
        <div className="mx-1 flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-oreo-border-subtle bg-oreo-elevated pl-2 focus-within:border-oreo-border-focus">
          <GlobeIcon
            className={cn(
              "size-3.5 shrink-0 text-oreo-tertiary",
              page.loading && !browser.error && "animate-pulse",
            )}
          />
          <input
            ref={address}
            aria-label="浏览器地址栏"
            className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-oreo-tertiary"
            placeholder="搜索或输入网址"
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            value={browser.draft ?? (browser.error ? requested : page.url || requested)}
            onFocus={(event) => event.target.select()}
            onBlur={() => browser.setDraft(null)}
            onChange={(event) => browser.setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (matchesKey("visit", event)) {
                event.preventDefault();
                visit(event.currentTarget.value);
              } else if (matchesKey("revert", event)) {
                event.preventDefault();
                browser.setDraft(null);
                event.currentTarget.blur();
              } else if (event.key === "Enter") event.preventDefault();
            }}
          />
          <Tool
            icon={StarIcon}
            label={saved ? "移除书签" : "添加书签"}
            selected={saved}
            disabled={!ready}
            onClick={() => bookmark(page)}
          />
        </div>
        {requested && (
          <Tool
            icon={menu ? XIcon : MoreHorizontalIcon}
            label={menu ? "返回网页" : "浏览器菜单"}
            selected={menu}
            onClick={() => {
              setMenu(!menu);
              setFinding(false);
            }}
          />
        )}
      </form>

      {finding && (
        <form
          className="flex items-center gap-1 border-b border-oreo-border-subtle px-3 py-1"
          onSubmit={(event) => {
            event.preventDefault();
            find(false);
          }}
        >
          <SearchIcon className="size-3.5 text-oreo-secondary" />
          <input
            autoFocus
            aria-label="在页面中查找"
            placeholder="在页面中查找"
            className="min-w-0 flex-1 bg-transparent outline-none"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (matchesKey("closeFind", event)) {
                event.preventDefault();
                setFinding(false);
              } else if (matchesKey("previous", event) || matchesKey("next", event)) {
                event.preventDefault();
                find(matchesKey("previous", event));
              } else if (event.key === "Enter") event.preventDefault();
            }}
          />
          <Tool icon={ArrowUpIcon} label="上一个匹配项" onClick={() => find(true)} />
          <Tool icon={ArrowDownIcon} label="下一个匹配项" onClick={() => find(false)} />
          <Tool icon={XIcon} label="关闭查找" onClick={() => setFinding(false)} />
        </form>
      )}
      {browser.notice && (
        <div role="status" className="px-3 py-2 text-oreo-secondary">
          {browser.notice}
        </div>
      )}

      {menu || !requested ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-xl px-4 py-4">
            {requested && (
              <div className="mb-4 flex items-center gap-1 border-b border-oreo-border-subtle pb-3">
                <Tool
                  icon={MinusIcon}
                  label="缩小网页"
                  disabled={zoom <= 50}
                  onClick={() => changeZoom(zoom - 10)}
                />
                <button
                  type="button"
                  className="w-12 cursor-pointer font-mono"
                  title="恢复默认缩放"
                  onClick={() => changeZoom(100)}
                >
                  {zoom}%
                </button>
                <Tool
                  icon={PlusIcon}
                  label="放大网页"
                  disabled={zoom >= 200}
                  onClick={() => changeZoom(zoom + 10)}
                />
                <div className="flex-1" />
                <Tool
                  icon={SearchIcon}
                  label="页内查找"
                  disabled={!ready}
                  onClick={() => {
                    setMenu(false);
                    setFinding(true);
                  }}
                />
                <Tool
                  icon={CopyIcon}
                  label="复制网址"
                  disabled={!ready}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(page.url);
                      browser.setNotice("网址已复制");
                    } catch {
                      browser.setNotice("无法复制网址");
                    }
                  }}
                />
                <Tool
                  icon={PrinterIcon}
                  label="打印网页"
                  disabled={!ready}
                  onClick={() => {
                    setMenu(false);
                    void send({ type: "print" });
                  }}
                />
              </div>
            )}
            <div className="flex items-center gap-3">
              {(["bookmarks", "history"] as const).map((kind) => {
                const Icon = kind === "bookmarks" ? BookMarkedIcon : HistoryIcon;
                return (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={list === kind}
                    className={cn(
                      "flex cursor-pointer items-center gap-1.5 py-1 font-medium",
                      list !== kind && "text-oreo-tertiary",
                    )}
                    onClick={() => setList(kind)}
                  >
                    <Icon className="size-3.5" />
                    {kind === "bookmarks" ? "书签" : "本页历史"}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex flex-col gap-1">
              {entries.map((entry) => (
                <div
                  key={entry.url}
                  className="flex min-w-0 items-center gap-2 rounded-lg px-2 hover:bg-oreo-hover"
                >
                  <button
                    type="button"
                    className="min-w-0 flex-1 cursor-pointer py-2 text-left"
                    title={entry.url}
                    onClick={() => visit(entry.url)}
                  >
                    <div className="truncate font-medium">{entry.title || entry.url}</div>
                    <div className="mt-1 truncate text-[11px] text-oreo-tertiary">{entry.url}</div>
                  </button>
                  {list === "bookmarks" && (
                    <Tool icon={XIcon} label="删除书签" onClick={() => bookmark(entry)} />
                  )}
                </div>
              ))}
              {!entries.length && (
                <p className="py-2 leading-5 text-oreo-tertiary">
                  {list === "bookmarks"
                    ? "点击地址栏的星标，将常用网页保存到这里。"
                    : "这个标签页还没有浏览记录。"}
                </p>
              )}
            </div>
          </div>
        </div>
      ) : browser.error ? (
        <div className="m-auto space-y-3 p-6 text-center">
          <p className="text-oreo-secondary">{browser.error}</p>
          <Button size="sm" variant="outline" onClick={() => visit(requested)}>
            重试
          </Button>
        </div>
      ) : (
        <div className="min-h-0 flex-1" ref={browser.host} />
      )}
    </div>
  );
}
