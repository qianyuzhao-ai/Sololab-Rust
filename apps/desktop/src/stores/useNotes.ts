import type { NotePage } from "@sololab/shared-types";
import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { isTauriRuntime } from "../bridge/tauriBridge";
import { comparePages, pathTo, planMove, position, type Placement } from "./noteTree";
import type { NoteBlock } from "./noteBlocks";

export type Note = NotePage<NoteBlock>;

const lastKey = "sololab-last-note";
const webKey = "sololab-web-note:";
const pendingKey = "sololab-pending-notes";

async function loadNotes(): Promise<Note[]> {
  if (!isTauriRuntime()) {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(webKey))
      .map((key) => JSON.parse(localStorage.getItem(key)!))
      .sort((a, b) => a.createdAt - b.createdAt);
  }
  const pages = await invoke<Note[]>("list_notes");
  // Replay edits that were still waiting for IPC when the window closed.
  const pending: Note[] = JSON.parse(localStorage.getItem(pendingKey) ?? "[]");
  for (const note of pending) {
    const index = pages.findIndex((page) => page.id === note.id);
    if (index >= 0 && pages[index].updatedAt >= note.updatedAt) continue;
    await invoke("save_note", { note });
    if (index < 0) pages.push(note);
    else pages[index] = note;
  }
  localStorage.removeItem(pendingKey);
  return pages;
}

export function useNotes(open: boolean) {
  const [pages, setPages] = useState<Note[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const dirty = useRef(new Map<string, Note>());
  const writing = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!open || loaded) return;
    let ignore = false;
    loadNotes().then((notes) => {
      if (ignore) return;
      setSelected(localStorage.getItem(lastKey));
      setPages(notes);
      setLoaded(true);
      setError("");
    }).catch((err) => { if (!ignore) setError(String(err)); });
    return () => { ignore = true; };
  }, [loaded, open, attempt]);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (writing.current || !dirty.current.size) return;
    writing.current = true;
    setError("");
    setSaving(true);
    try {
      for (const [id, note] of dirty.current) {
        if (isTauriRuntime()) await invoke("save_note", { note });
        else localStorage.setItem(webKey + id, JSON.stringify(note));
        if (dirty.current.get(id) === note) dirty.current.delete(id);
      }
      if (dirty.current.size) timer.current = window.setTimeout(flush, 500);
      else {
        if (isTauriRuntime()) localStorage.removeItem(pendingKey);
        setSaving(false);
      }
    } catch (err) {
      setSaving(false);
      setError(String(err));
    } finally {
      writing.current = false;
    }
  }, []);

  useEffect(() => {
    if (!open) void flush();
    function saveShortcut(event: KeyboardEvent) {
      if (open && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void flush();
      }
    }
    window.addEventListener("pagehide", flush);
    window.addEventListener("blur", flush);
    window.addEventListener("keydown", saveShortcut);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("blur", flush);
      window.removeEventListener("keydown", saveShortcut);
    };
  }, [open, flush]);

  const visible = pages.filter((note) => !pathTo(pages, note).some((page) => page.deletedAt)).sort(comparePages);
  const active = visible.find((note) => note.id === selected) ?? visible[0];

  function select(id: string) {
    void flush();
    setSelected(id);
    localStorage.setItem(lastKey, id);
  }

  function update(note: Note, changes: Partial<Note>, immediate = false) {
    const current = dirty.current.get(note.id) ?? note;
    const next = { ...current, ...changes, updatedAt: Math.max(Date.now(), current.updatedAt + 1) };
    setPages((prev) => prev.some((page) => page.id === next.id)
      ? prev.map((page) => page.id === next.id ? next : page)
      : [...prev, next]);
    dirty.current.set(next.id, next);
    if (isTauriRuntime()) {
      try {
        localStorage.setItem(pendingKey, JSON.stringify([...dirty.current.values()]));
      } catch {
        // A draft may exceed the WebView quota. Write it directly to disk.
        immediate = true;
      }
    }
    setSaving(true);
    clearTimeout(timer.current);
    if (immediate) void flush();
    else timer.current = window.setTimeout(flush, 500);
  }

  function move(source: Note, target: Note | null, placement: Placement) {
    const changes = planMove(visible, source, target, placement);
    for (const { page, parentId, position } of changes) {
      update(page, { parentId, position });
    }
    void flush();
  }

  async function purge(note: Note) {
    if (!note.deletedAt || dirty.current.size || writing.current) throw new Error("请等待笔记保存后重试");
    const ids = isTauriRuntime()
      ? await invoke<string[]>("purge_note", { id: note.id })
      : pages.filter((page) => pathTo(pages, page).includes(note)).map((page) => page.id).reverse();
    if (!isTauriRuntime()) {
      for (const id of ids) localStorage.removeItem(webKey + id);
    }
    setPages((prev) => prev.filter((page) => !ids.includes(page.id)));
  }

  function create(
    parentId: string | null = null,
    content: Pick<Note, "title" | "blocks"> = { title: "", blocks: [] },
  ) {
    const id = crypto.randomUUID();
    const last = visible.filter((page) => page.parentId === parentId).at(-1);
    update({
      id, parentId, ...content, favorite: false,
      position: Math.max(Date.now(), last ? position(last) + 1024 : 0),
      createdAt: Date.now(), updatedAt: Date.now(), deletedAt: null,
    }, {}, true);
    select(id);
  }

  return {
    open, pages, visible, active, select, update, create, move, purge, loaded, saving, error,
    retry: () => loaded ? void flush() : setAttempt((n) => n + 1),
  };
}

export type Notes = ReturnType<typeof useNotes>;
