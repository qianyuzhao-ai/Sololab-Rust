import { useState } from "react";
import {
  ArrowUpRight, BookMarked, Download, File, FolderOpen, Globe, History, LockKeyhole,
  Monitor, Pause, Play, RotateCcw, Star, Trash2, X,
} from "lucide-react";
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle,
  Progress, SearchField, Tabs, TabsContent, TabsList, TabsTrigger,
} from "@sololab/ui";
import type { BrowserDownload, BrowserLink, LinkList } from "../bridge/nativeBrowser";
import { Tool } from "./BrowserControls";
import type { BrowserData } from "./useBrowserData";

const lists = {
  bookmarks: { label: "书签", icon: Star },
  history: { label: "历史记录", icon: History },
  previous: { label: "上次打开", icon: Monitor },
  closed: { label: "最近关闭", icon: RotateCcw },
} as const;
const sections = { bookmarks: "书签", history: "历史", restore: "恢复标签", downloads: "下载" };
export type LibrarySection = keyof typeof sections;
const date = new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

type Source = {
  project: string;
  isolated: boolean;
  data: BrowserData;
  onOpen: (url: string) => void;
};

function LinkRow({ link, list, onOpen, onRemove }: {
  link: BrowserLink;
  list: LinkList;
  onOpen: (url: string) => void;
  onRemove?: () => void;
}) {
  const Icon = lists[list].icon;
  const title = link.title || link.url;
  return (
    <li className="flex min-w-0 items-center gap-1">
      <Button variant="ghost" size="multiline" className="min-w-0 flex-1"
        title={link.url} onClick={() => onOpen(link.url)}>
        <Icon className="size-3.5" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-caption text-content-primary"><span className="sr-only">打开</span>{title}</span>
          <span className="block truncate text-meta font-normal text-content-secondary">
            {link.title ? link.url : date.format(link.time)}
          </span>
        </span>
        {onRemove && list !== "bookmarks" && link.title &&
          <time className="shrink-0 text-meta font-normal text-content-secondary @max-sm/browser:hidden">
            {date.format(link.time)}
          </time>}
      </Button>
      {onRemove && <Tool icon={X} label={`从${lists[list].label}移除${title}`} onClick={onRemove} />}
    </li>
  );
}

export function BrowserStart({ project, isolated, data, onOpen, onShow, onFocus }: Source & {
  onShow: (section: LibrarySection) => void;
  onFocus: () => void;
}) {
  const { library } = data;
  const used = new Set<string>();
  const groups = (["previous", "closed", "bookmarks", "history"] as const).map(list => {
    const entries = library[list].filter(row => !used.has(row.url)).slice(0, list === "bookmarks" ? 4 : 3);
    entries.forEach(row => used.add(row.url));
    return { list, entries };
  }).filter(group => group.entries.length);
  if (isolated || !groups.length) {
    const Icon = isolated ? LockKeyhole : Globe;
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 overflow-y-auto p-5 text-center">
        <Icon className="size-6 text-content-secondary" strokeWidth={1.5} aria-hidden />
        <div className="max-w-full truncate text-body font-medium">{isolated ? "独立标签页" : project}</div>
        <p className="max-w-64 leading-5 text-content-secondary">
          {isolated ? "此页不记入历史，Agent 无法访问。关闭此页及其弹窗后清除网站数据，已下载的文件会保留。"
            : "输入网址或搜索内容。本项目的书签和最近访问的网页会显示在这里。"}
        </p>
        <Button variant="outline" size="sm" className="mt-2" onClick={onFocus}>
          前往地址栏 <span className="text-meta text-content-secondary">⌘L</span>
        </Button>
      </div>
    );
  }
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-xl space-y-4 px-3 py-4">
        <div className="flex min-w-0 items-center gap-2 px-2 text-content-secondary">
          <BookMarked className="size-4 shrink-0" aria-hidden />
          <span className="truncate text-body font-medium text-content-primary">{project}</span>
        </div>
        {groups.map(({ list, entries }) => (
          <section key={list}>
            <div className="flex items-center justify-between border-b border-line-subtle pb-1 pl-2">
              <h3 className="font-medium text-content-secondary">{lists[list].label}</h3>
              <Button variant="ghost" size="xs" aria-label={`查看全部${lists[list].label}`}
                onClick={() => onShow(list === "closed" || list === "previous" ? "restore" : list)}>
                查看全部 <ArrowUpRight aria-hidden />
              </Button>
            </div>
            <ul className="mt-1">
              {entries.map(link => <LinkRow key={link.url} list={list} link={link} onOpen={onOpen} />)}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

export function ClearBrowserData({ action, project, data }: {
  action: "history" | "sites";
  project: string;
  data: BrowserData;
}) {
  const [confirm, setConfirm] = useState(false);
  const history = action === "history";
  const label = history ? "清除历史记录" : "退出时清除网站数据";
  if (!history && data.library.clearOnExit) {
    return <Button size="sm" variant="outline" disabled={data.busy}
      onClick={() => void data.update({ type: "scheduleClear", enabled: false })}>撤销清除</Button>;
  }
  return (
    <>
      <Button size="sm" variant="ghost" disabled={data.busy} onClick={() => setConfirm(true)}>
        <Trash2 aria-hidden />{label}
      </Button>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent size="sm">
          <DialogTitle>{label}？</DialogTitle>
          <DialogDescription>
            <span className="wrap-anywhere">「{project}」</span>
            {history ? "的历史记录、上次打开和最近关闭列表会立即清空。书签、已打开的网页和网站登录状态会保留。"
              : "的 Cookie、本地存储和缓存将在退出 SoloLab 后清除。下次打开网站时可能需要重新登录。书签和历史记录会保留，退出前可撤销。"}
          </DialogDescription>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(false)}>取消</Button>
            <Button variant="destructive" disabled={data.busy} onClick={async () => {
              const saved = await data.update(history ? { type: "clearHistory" } : { type: "scheduleClear", enabled: true });
              if (saved) setConfirm(false);
            }}>{history ? "确认清除" : "确认退出时清除"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function bytes(count: number) {
  if (count >= 1024 ** 3) return (count / 1024 ** 3).toFixed(1) + " GB";
  if (count >= 1024 ** 2) return (count / 1024 ** 2).toFixed(1) + " MB";
  if (count >= 1024) return (count / 1024).toFixed(1) + " KB";
  return Math.max(0, count) + " B";
}

const status = { running: "下载中", paused: "已暂停", cancelled: "已取消", failed: "下载中断", complete: "已完成" };
export function transferring(row: BrowserDownload) {
  return row.status === "running" || row.status === "paused";
}

function Downloads({ data }: { data: BrowserData }) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 text-meta text-content-secondary">
        <p className="min-w-36 flex-1 leading-5">显示本次使用期间的下载。关闭来源标签页会取消未完成的下载。</p>
        {data.downloads.some(d => !transferring(d)) &&
          <Button variant="ghost" size="xs" onClick={() => void data.transfer({ type: "clear" })}>清除已结束记录</Button>}
      </div>
      {data.downloads.length === 0 && <p className="py-8 text-center text-content-secondary">暂无下载</p>}
      <ul className="divide-y divide-line-subtle">
        {data.downloads.map(row => {
          const paused = row.status === "paused";
          const active = transferring(row);
          const Icon = active ? Download : File;
          return (
            <li key={row.key} className="flex min-w-0 items-center gap-2 py-3">
              <Icon className="size-4 shrink-0 text-content-secondary" aria-hidden />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="truncate font-medium" title={row.name}>{row.name}</p>
                <p className="text-meta text-content-secondary">{status[row.status]} · {bytes(row.received)}
                  {active && row.total > 0 && " / " + bytes(row.total)}</p>
                {active && <Progress size="xs" aria-label={row.name} max={row.total > 0 ? row.total : 100}
                  value={row.total > 0 ? row.received : null} />}
              </div>
              {active && <>
                <Tool label={(paused ? "继续下载" : "暂停下载") + row.name} icon={paused ? Play : Pause}
                  onClick={() => void data.transfer({ type: "control", key: row.key, command: paused ? "resume" : "pause" })} />
                <Tool label={"取消下载" + row.name} icon={X}
                  onClick={() => void data.transfer({ type: "control", key: row.key, command: "cancel" })} />
              </>}
              {row.status === "complete" &&
                <Tool label={"在访达中显示" + row.name} icon={FolderOpen}
                  onClick={() => void data.transfer({ type: "control", key: row.key, command: "reveal" })} />}
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function BrowserLibraryPanel({ data, isolated, project, onOpen, section, onShow, onClose }: Source & {
  section: LibrarySection;
  onShow: (section: LibrarySection) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const search = query.trim().toLocaleLowerCase();
  const groups: LinkList[] = section === "downloads" ? [] : section === "restore" ? ["previous", "closed"] : [section];
  const results = groups.map(list => ({
    list, entries: data.library[list].filter(link => !search ||
      (link.title + " " + link.url).toLocaleLowerCase().includes(search)),
  })).filter(group => group.entries.length);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-xl space-y-3 px-4 py-3">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <h2 className="truncate text-body font-medium">{isolated ? "独立标签页" : project}</h2>
          <Tool icon={X} label="关闭浏览记录面板" onClick={onClose} />
        </div>
        <Tabs value={section} onValueChange={value => { setQuery(""); onShow(value as LibrarySection); }}>
          <TabsList aria-label="浏览记录" size="sm">
            {(Object.keys(sections) as LibrarySection[]).filter(s => !isolated || s === "downloads").map(key =>
              <TabsTrigger key={key} value={key}>{sections[key]}</TabsTrigger>)}
          </TabsList>
          <TabsContent value={section} className="mt-3">
            <div className="flex min-w-0 flex-col gap-3">
              {section === "downloads" ? <Downloads data={data} /> : <>
                <SearchField fieldSize="sm" aria-label="筛选浏览记录" value={query} onValueChange={setQuery}
                  placeholder="按标题或网址搜索" autoComplete="off" />
                {data.library.error && <p role="alert" className="text-status-error">{data.library.error}</p>}
                {section === "restore" && <p className="text-meta text-content-secondary">打开时会重新加载网址。按 ⇧⌘T 可恢复最近关闭的标签页。</p>}
                {results.length === 0 && <p className="py-8 text-center text-content-secondary">
                  {search ? "没有匹配的网页" : section === "bookmarks" ? "按 ⌘D 为当前网页添加书签" :
                    section === "history" ? "还没有历史记录" : "暂无可恢复的标签页"}
                </p>}
                {results.map(({ list, entries }) => (
                  <section key={list}>
                    {section === "restore" && <h3 className="mb-1 border-b border-line-subtle pb-2 font-medium text-content-secondary">{lists[list].label}</h3>}
                    <ul>
                      {entries.map(link => <LinkRow key={link.url} list={list} link={link} onOpen={onOpen}
                        onRemove={() => void data.update({ type: "forget", list, url: link.url })} />)}
                    </ul>
                  </section>
                ))}
                {section === "history" && (data.library.history.length > 0 || data.library.closed.length > 0 ||
                  data.library.previous.length > 0) && (
                  <div className="flex justify-end border-t border-line-subtle pt-2">
                    <ClearBrowserData action="history" project={project} data={data} />
                  </div>
                )}
              </>}
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
