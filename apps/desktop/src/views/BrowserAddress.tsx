import { useId, useState, type RefObject } from "react";
import { Bot, Globe, History, LockKeyhole, Star } from "lucide-react";
import { Button, cn, Input, matchesKey, NativeSelect } from "@sololab/ui";
import { readSearchEngine, saveSearchEngine, searchEngines, type SearchEngine } from "../bridge/browserAddress";
import type { BrowserLibrary, BrowserLink } from "../bridge/nativeBrowser";
import type { BrowserData } from "./useBrowserData";

function suggestions(library: BrowserLibrary, draft: string | null) {
  const search = draft?.trim().toLocaleLowerCase();
  const rows: (BrowserLink & { bookmark: boolean })[] = [];
  if (!search) return rows;
  for (const list of ["bookmarks", "history"] as const) {
    for (const link of library[list]) {
      if (rows.some(row => row.url === link.url) ||
          !(link.title + " " + link.url).toLocaleLowerCase().includes(search)) continue;
      rows.push({ ...link, bookmark: list === "bookmarks" });
      if (rows.length === 5) return rows;
    }
  }
  return rows;
}

export function BrowserAddress({ input, url, project, isolated, action, data, ready, suggest, zoom, resetZoom,
  onVisit, notice }: {
  input: RefObject<HTMLInputElement | null>;
  url: string;
  project: string;
  isolated: boolean;
  action?: string;
  data: BrowserData;
  ready: boolean;
  suggest: boolean;
  zoom: number;
  resetZoom: () => void;
  onVisit: (address: string, engine: SearchEngine) => void;
  notice: (message: string) => void;
}) {
  const [engine, setEngine] = useState(readSearchEngine);
  const [draft, setDraft] = useState<string | null>(null);
  const [highlight, select] = useState(-1);
  const [composing, setComposing] = useState(false);
  const listId = useId();
  const items = suggestions(data.library, suggest && !composing && !isolated ? draft : null);
  const active = items[highlight];
  return (
    <>
      <div className="flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-card border border-line-subtle bg-surface-panel pr-0.5 pl-2 focus-within:border-focus">
        <label className="relative grid size-5 shrink-0 place-items-center rounded-control text-content-secondary has-focus-visible:outline-2 has-focus-visible:outline-focus"
          title={action || `Chromium · ${project} · 选择搜索引擎`}>
          {isolated ? <LockKeyhole className="size-3.5" /> : action ? <Bot className="size-3.5 text-status-progress" /> : <Globe className="size-3.5" />}
          <NativeSelect variant="overlay" aria-label="选择搜索引擎" value={engine}
            onChange={(event) => {
              const next = event.target.value as SearchEngine;
              setEngine(next);
              try { saveSearchEngine(next); }
              catch { notice("无法保存搜索引擎设置"); }
            }}>
            {Object.keys(searchEngines).map(name => <option key={name}>{name}</option>)}
          </NativeSelect>
        </label>
        <Input ref={input} variant="embedded" aria-label="浏览器地址栏" className="flex-1"
          role="combobox" aria-expanded={!!items.length} aria-autocomplete="list"
          aria-controls={items.length ? listId : undefined}
          aria-activedescendant={active ? listId + highlight : undefined}
          value={draft ?? url} placeholder={`在 ${engine} 中搜索或输入网址`}
          spellCheck={false} autoComplete="off" autoCapitalize="off"
          onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
          onChange={event => { setDraft(event.target.value); select(-1); }}
          onFocus={event => event.target.select()}
          onBlur={() => { setDraft(null); select(-1); setComposing(false); }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if (items.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
              event.preventDefault();
              const index = event.key === "ArrowDown" ? (highlight + 1) % items.length
                : highlight <= 0 ? items.length - 1 : highlight - 1;
              select(index);
              document.getElementById(listId + index)?.scrollIntoView({ block: "nearest" });
            } else if (matchesKey("visit", event)) {
              event.preventDefault();
              onVisit(active?.url ?? event.currentTarget.value, engine);
            } else if (matchesKey("revert", event)) {
              event.preventDefault();
              event.currentTarget.blur();
            } else if (event.key === "Enter") event.preventDefault();
          }} />
        {zoom !== 100 && <Button size="xs" variant="ghost" aria-label="恢复默认缩放" title="恢复默认缩放（⌘0）"
          onClick={resetZoom}>{zoom}%</Button>}
        <span role="status" className="sr-only">{data.announcement}</span>
        {!isolated && <Button size="icon-xs" variant="ghost" disabled={!ready || data.busy}
          aria-pressed={data.bookmarked} aria-label={data.bookmarked ? "移除书签" : "添加书签"}
          title={(data.bookmarked ? "移除书签" : "添加书签") + "（⌘D）"} onClick={() => void data.toggleBookmark()}>
          <Star className="size-3.5" fill={data.bookmarked ? "currentColor" : "none"} />
        </Button>}
      </div>
      {items.length > 0 && (
        <div id={listId} role="listbox" aria-label="项目书签和历史建议"
          className="order-last max-h-40 w-full overflow-y-auto border-t border-line-subtle pt-1">
          {items.map((link, index) => {
            const Icon = link.bookmark ? Star : History;
            return (
              <div key={link.url} role="presentation" className={cn("rounded-control", index === highlight && "bg-selected")}>
                <Button id={listId + index} tabIndex={-1} variant="ghost" size="sm" className="w-full" role="option"
                  aria-selected={highlight === index} onMouseDown={event => event.preventDefault()}
                  title={link.url} onClick={() => onVisit(link.url, engine)}>
                  <Icon aria-hidden /><span className="min-w-0 flex-1 truncate text-left">{link.title || link.url}</span>
                  {link.title && <span className="min-w-0 flex-1 truncate text-right text-meta font-normal">{link.url}</span>}
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
