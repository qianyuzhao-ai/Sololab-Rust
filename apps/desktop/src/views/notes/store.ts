import type { MemoryMode, NoteDocument, NotePage, NotePreference, NoteReference, NotesIndex, NoteTask } from "@sololab/shared-types";
import { localDay, mergeDocument } from "./model";

type Call = typeof import("../../bridge/notes").notesRequest;
export type Location = { id: string; blockId?: string; focus?: boolean };

interface State {
  index?: NotesIndex;
  current?: NoteDocument;
  location?: Location;
  editorKey: number;
  dirty: boolean;
  conflict?: NoteDocument;
  error?: string;
  busy: boolean;
}

const key = "sololab-notes-last-page";
const requestId = () => crypto.randomUUID();
const reason = (e: unknown) => e instanceof Error ? e.message : String(e);

// One active document belongs to the application, not to a project, chat session
// or pane. Keep the editor alive between layouts, and only replace it on navigation
// or on a confirmed external change.
export class NotesStore {
  private state: State = { editorKey: 0, dirty: false, busy: false };
  private listeners = new Set<() => void>();
  private base?: NoteDocument;
  private timer?: ReturnType<typeof setTimeout>;
  private saving?: Promise<void>;
  private attempted?: { document: NoteDocument; requestId: string };
  private copying?: { document: NoteDocument; requestId: string };
  private uploads = new Set<Promise<void>>();
  private indexSeq = 0;
  private loading?: Promise<NotesIndex>;
  private external = false;
  composing = false;

  readonly call: Call;
  constructor(call: Call) {
    this.call = call;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  snapshot = () => this.state;
  index = () => this.state.index;
  private patch(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(listener => listener());
  }

  async refresh() {
    const seq = ++this.indexSeq;
    const result = await this.call({ kind: "index" });
    if (seq === this.indexSeq) this.patch({ index: result });
    return result;
  }

  ensureIndex = () => {
    if (this.state.index) return Promise.resolve(this.state.index);
    return this.loading ??= this.refresh().finally(() => { this.loading = undefined; });
  };

  private display(current: NoteDocument | undefined, location?: Location) {
    this.base = current;
    this.attempted = undefined;
    this.copying = undefined;
    this.patch({
      current, location, editorKey: this.state.editorKey + 1,
      dirty: false, conflict: undefined, error: undefined,
    });
    if (current) localStorage.setItem(key, current.id);
  }

  // Keep typing possible while the previous snapshot is being committed.
  edit(change: Partial<Pick<NoteDocument, "title" | "tags" | "favorite" | "parentId" | "blocks">>) {
    if (!this.state.current) return;
    this.patch({ current: { ...this.state.current, ...change }, dirty: true });
    clearTimeout(this.timer);
    if (!this.state.conflict) {
      this.timer = setTimeout(this.saveInBackground, 300);
    }
  }

  saveInBackground = () => {
    if (this.state.dirty && !this.composing && !this.state.conflict) void this.flush().catch(() => {});
  };

  // BlockNote inserts the final URL just after uploadFile resolves. Include that
  // update in any save requested by navigation, a backup, a mention or closing.
  uploadImage = async (file: File) => {
    let done!: () => void;
    const pending = new Promise<void>(resolve => { done = resolve; });
    this.uploads.add(pending);
    try {
      if (file.size > 8 * 1024 * 1024) throw Error("每张图片最大 8 MB");
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(Error("无法读取图片"));
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.readAsDataURL(file);
      });
      return "sololab-image:" + await this.call({ kind: "storeImage", data });
    } finally {
      setTimeout(() => { this.uploads.delete(pending); done(); }, 0);
    }
  };

  get pending() {
    return this.state.dirty || this.uploads.size > 0 || this.composing;
  }

  async flush() {
    clearTimeout(this.timer);
    while (this.uploads.size) await Promise.all(this.uploads);
    if (this.composing) throw Error("请先完成中文输入。");
    if (this.state.conflict) throw Error("请先处理当前笔记的冲突。");
    if (this.saving) return this.saving;
    if (!this.state.dirty) return;
    this.saving = this.saveChanges().catch(error => {
      this.patch({ error: reason(error) });
      throw error;
    }).finally(() => {
      this.saving = undefined;
      if (this.state.dirty && !this.state.error && !this.composing) this.saveInBackground();
      this.resume();
    });
    return this.saving;
  }

  private async saveChanges() {
    let retries = 0;
    while (this.state.dirty && this.state.current && this.base) {
      if (this.composing || this.uploads.size) break;
      const document = this.state.current;
      if (this.attempted?.document !== document) this.attempted = { document, requestId: requestId() };
      let saved: NoteDocument;
      try {
        saved = await this.call({ kind: "save", ...this.attempted });
      } catch (error) {
        if (!reason(error).includes("已在其他位置更新") || ++retries > 2) throw error;
        const remote = await this.call({ kind: "read", id: document.id });
        const merged = mergeDocument(this.base, this.state.current, remote);
        if (!merged || this.composing) {
          this.patch({ conflict: remote });
          throw error;
        }
        this.base = remote;
        this.patch({ current: merged, editorKey: this.state.editorKey + 1 });
        continue;
      }
      this.attempted = undefined;
      this.base = saved;
      const dirty = document !== this.state.current;
      const current = dirty
        ? { ...this.state.current, revision: saved.revision, updatedAt: saved.updatedAt }
        : saved;
      this.patch({ current, dirty, error: undefined });
    }
    await this.refresh();
  }

  private async action(fn: () => Promise<void>, flush = true) {
    if (this.state.busy) throw Error("上一步操作仍在进行。");
    this.patch({ busy: true, error: undefined });
    try {
      if (flush) await this.flush();
      await fn();
    } catch (error) {
      this.patch({ error: reason(error) });
      throw error;
    } finally {
      this.patch({ busy: false });
      this.resume();
    }
  }

  private async show(saved?: NoteDocument, location?: Location) {
    // A keystroke may have arrived after the read started.
    if (this.pending) await this.flush();
    if (this.pending) throw Error("请先完成输入。");
    if (saved && saved.id === this.base?.id && saved.revision < this.base.revision) saved = this.base;
    this.display(saved, location ?? (saved ? { id: saved.id } : undefined));
  }

  load = async () => {
    if (this.state.location || this.state.busy) return;
    return this.action(async () => {
      const index = await this.ensureIndex();
      if (index.startPage === "home") return this.show(undefined, { id: "home" });
      if (index.startPage === "today") return this.showToday();
      const last = localStorage.getItem(key);
      const selected = index.pages.find(p => p.id === last) ?? index.pages.find(p => p.id !== "memory");
      if (selected) await this.show(await this.call({ kind: "read", id: selected.id }));
      else await this.show(undefined, { id: "home" });
    });
  };

  open = async (id: string, blockId?: string) => this.action(async () => {
    const location = { id, blockId };
    if (id === this.state.current?.id) {
      this.patch({ location });
      return;
    }
    await this.ensureIndex();
    if (id === "tasks" || id === "trash" || id === "home") {
      await this.show(undefined, location);
    } else {
      await this.show(await this.call({ kind: "read", id }), location);
    }
  });

  create = (title: string, parentId: string | null) => this.action(async () => {
    const created = await this.call({ kind: "create", title, parentId, requestId: requestId() });
    await this.refresh();
    await this.show(created, { id: created.id, focus: true });
  });

  private async showToday() {
    const day = localDay();
    const doc = await this.call({ kind: "daily", day, requestId: requestId() });
    await this.refresh();
    if (doc.id !== this.base?.id) await this.show(doc);
  }

  today = () => this.action(() => this.showToday());

  async setPreference(preference: NotePreference) {
    await this.call({ kind: "setPreference", ...preference });
    await this.refresh();
  }

  async setMemoryMode(mode: MemoryMode) {
    await this.call({ kind: "setMemoryMode", mode });
    await this.refresh();
  }

  async reviewMemory(id: string, accept: boolean) {
    if (accept) await this.flush();
    await this.call({ kind: "reviewMemory", id, accept });
    await this.externalChange();
  }

  async backup() {
    await this.flush();
    if (this.pending) throw Error("请等待笔记保存后再备份。");
    return this.call({ kind: "backup" });
  }

  capture = (day: string, capture: string, token: string) => this.action(async () => {
    const doc = await this.call({ kind: "daily", day, capture, requestId: token });
    await this.refresh();
    if (doc.id === this.base?.id) await this.show(doc, { id: doc.id, blockId: doc.blocks.at(-1)?.id });
  });

  toggle = (task: NoteTask, page: NotePage) => this.action(async () => {
    await this.call({ kind: "toggleTask", id: page.id, blockId: task.blockId, revision: page.revision,
      checked: !task.checked, requestId: requestId() });
    await this.refresh();
  });

  trash = () => this.action(async () => {
    const current = this.state.current!;
    await this.call({ kind: "trash", id: current.id, revision: current.revision, requestId: requestId() });
    await this.refresh();
    await this.show(undefined, { id: "trash" });
  });

  restore = (id: string) => this.action(async () => {
    const doc = await this.call({ kind: "restore", id, requestId: requestId() });
    await this.refresh();
    await this.show(doc);
  });

  revert = (targetRevision: number) => this.action(async () => {
    const current = this.state.current!;
    const doc = await this.call({ kind: "revert", id: current.id, revision: current.revision,
      targetRevision, requestId: requestId() });
    await this.refresh();
    await this.show(doc);
  });

  // Saving a copy is deliberately non-destructive. Keep the remote page untouched.
  saveCopy = () => this.action(async () => {
    const local = this.state.current!;
    if (this.composing || this.uploads.size) throw Error("请先完成输入。");
    if (this.copying?.document !== local) this.copying = { document: local, requestId: requestId() };
    const saved = await this.call({ kind: "saveCopy", ...this.copying });
    await this.refresh();
    if (local !== this.state.current || this.composing) throw Error("副本已保存。新增的改动仍保留在当前草稿中。");
    this.display(saved, { id: saved.id });
  }, false);

  reload = () => this.action(async () => {
    const current = this.state.current;
    await this.refresh();
    if (current) {
      const latest = await this.call({ kind: "read", id: current.id });
      if (current !== this.state.current || this.composing) throw Error("读取期间有新增改动，已保留本地草稿。");
      this.display(latest, { id: current.id });
    }
  }, false);

  externalChange = async () => {
    this.external = true;
    const index = await this.refresh();
    const previous = this.base;
    if (this.state.busy || this.pending || this.saving || index !== this.index()) return;
    if (!previous) { this.external = false; return; }
    const page = index.pages.find(p => p.id === previous.id);
    if (!page || page.revision <= previous.revision) { this.external = false; return; }
    const doc = await this.call({ kind: "read", id: previous.id });
    if (!this.pending && !this.state.busy && this.base === previous && index === this.index()) {
      this.external = false;
      this.display(doc, { id: doc.id });
    }
  };

  resume = () => {
    if (this.external && !this.state.busy && !this.pending && !this.saving) {
      void this.externalChange().catch(error => this.patch({ error: reason(error) }));
    }
  };

  async references(ids: string[]): Promise<NoteReference[]> {
    if (!ids.length) return [];
    const active = this.state.current?.id;
    if (active && ids.includes(active)) {
      await this.flush();
      if (this.pending) throw Error("引用的笔记仍在编辑中，请完成输入后重试。");
    }
    const { pages } = await this.refresh();
    return Array.from(new Set(ids), pageId => {
      const page = pages.find(p => p.id === pageId);
      if (!page) throw Error("引用的笔记已找不到，请重新选择。");
      return { pageId, revision: page.revision };
    });
  }
}
