import { useCallback, useEffect, useRef, useState } from "react";
import {
  nativeDownloads, nativeLibrary, onDownloadsChange, onLibraryChange,
  type BrowserDownload, type BrowserLibrary, type DownloadAction, type LibraryAction, type NativePage,
} from "../bridge/nativeBrowser";

const emptyLibrary: BrowserLibrary = {
  bookmarks: [], history: [], previous: [], closed: [], clearOnExit: false, error: null,
};

// BrowserPane is keyed by inspector tab. Never display another project's cached
// results while a request for this tab is pending.
export function useBrowserData(page: NativePage | undefined, notice: (message: string) => void) {
  const [library, setLibrary] = useState(emptyLibrary);
  const [downloads, setDownloads] = useState<BrowserDownload[]>([]);
  const [busy, setBusy] = useState(false);
  const [announcement, announce] = useState("");
  const id = page?.id;
  const isolated = page?.isolated;
  const workspace = page?.workspaceId ?? null;
  const version = useRef(0);
  const downloadsVersion = useRef(0);

  const update = useCallback(async (action: LibraryAction) => {
    if (!id || isolated) return false;
    const seq = ++version.current;
    if (action.type !== "read") setBusy(true);
    try {
      const next = await nativeLibrary(workspace, id, action);
      if (next && version.current === seq) setLibrary(next);
      return true;
    } catch (reason) {
      if (version.current === seq) notice(String(reason));
      return false;
    } finally {
      if (action.type !== "read") setBusy(false);
    }
  }, [workspace, id, isolated, notice]);

  const transfer = useCallback(async (action: DownloadAction) => {
    if (!id) return;
    const seq = ++downloadsVersion.current;
    try {
      const next = await nativeDownloads(workspace, id, action);
      if (next && downloadsVersion.current === seq) setDownloads(next);
    } catch (reason) { notice(String(reason)); }
  }, [workspace, id, notice]);

  useEffect(() => {
    if (!id) return;
    const load = () => void update({ type: "read" });
    const list = () => void transfer({ type: "read" });
    const offLibrary = !isolated && onLibraryChange(key => { if (key === workspace) load(); });
    const offDownloads = onDownloadsChange(key => { if (key === workspace) list(); });
    if (!isolated) load();
    list();
    return () => {
      version.current++;
      downloadsVersion.current++;
      if (offLibrary) offLibrary();
      offDownloads();
    };
  }, [workspace, id, isolated, update, transfer]);

  const bookmarked = library.bookmarks.some(b => b.url === page?.url);
  const toggleBookmark = async () => {
    if (!page || busy || isolated || page.loading || page.error || page.url === "about:blank") return;
    const { url } = page;
    if (await update(bookmarked ? { type: "forget", list: "bookmarks", url } : { type: "bookmark", url })) {
      announce(bookmarked ? "已移除书签" : "已添加到项目书签");
    }
  };

  return { library, update, downloads, transfer, busy, bookmarked, toggleBookmark, announcement };
}

export type BrowserData = ReturnType<typeof useBrowserData>;
