import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowUpRight, Keyboard } from "lucide-react";
import { Button, Kbd, SegmentedControl, SettingRow, SettingsGroup, Switch } from "@sololab/ui";
import { isTauriRuntime } from "../../bridge/tauriBridge";
import { memoryModeHelp, MemoryModePicker, MemorySuggestions } from "./MemoryControls";
import { pageName } from "./model";
import type { NotesStore } from "./store";

interface Props {
  section: "notes" | "memory";
  store: NotesStore;
  captureKeys: string;
  onOpenNotebook: () => void;
  onOpenShortcuts: () => void;
}

const startPages = [
  ["last", "上次的页面"],
  ["home", "首页"],
  ["today", "今日笔记"],
] as const;

export function NotebookSettings({ section, store, captureKeys, onOpenNotebook, onOpenShortcuts }: Props) {
  const index = useSyncExternalStore(store.subscribe, store.index);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [backup, setBackup] = useState("");
  const result = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (backup) result.current?.scrollIntoView({ block: "nearest" });
  }, [backup]);

  // Reading preferences must not open an editor or create a daily page.
  useEffect(() => {
    let active = true;
    void store.ensureIndex().catch(e => { if (active) setError(String(e)); });
    return () => { active = false; };
  }, [store]);

  async function perform(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const failure = error && (
    <div role="alert" className="flex flex-wrap items-center gap-3 text-status-error">
      <span className="min-w-0 wrap-anywhere">{error}</span>
      {!index && <Button variant="outline" size="sm" onClick={() => void perform(store.ensureIndex)}>重试</Button>}
    </div>
  );
  if (!index) return failure || <p role="status" className="text-content-secondary">正在读取笔记设置…</p>;

  if (section === "memory") {
    const root = index.pages.find(page => page.id === "memory");
    const manual = index.memoryMode === "manual";
    return (
      <div className="space-y-5">
        <SettingsGroup>
          <SettingRow label="自动召回" htmlFor="memory-recall"
            description="随消息向当前 Agent 提供最多 4 页相关记忆的摘录，优先使用记忆首页和带「常驻」标签的页面。">
            <Switch id="memory-recall" checked={index.recallMemory} aria-busy={busy}
              onChange={e => {
                const value = e.currentTarget.checked;
                void perform(() => store.setPreference({ key: "recallMemory", value }));
              }} />
          </SettingRow>
          <SettingRow label="记忆写入模式" description={memoryModeHelp[index.memoryMode]}>
            <MemoryModePicker value={index.memoryMode} busy={busy}
              onChange={mode => void perform(() => store.setMemoryMode(mode))} />
          </SettingRow>
          <SettingRow label="自动提炼" htmlFor="memory-extract"
            description={manual ? "手动模式下不提炼记忆。" : "回复完成后，在本机从「请记住」「我习惯」等表述中提取长期偏好，按写入模式处理。"}>
            <Switch id="memory-extract" checked={!manual && index.extractMemory} disabled={manual} aria-busy={busy}
              onChange={e => {
                const value = e.currentTarget.checked;
                void perform(() => store.setPreference({ key: "extractMemory", value }));
              }} />
          </SettingRow>
        </SettingsGroup>
        <SettingsGroup>
          <SettingRow label="记忆页面"
            description={`设置适用于「${root ? pageName(root) : "Agent 记忆"}」及其子页面。普通笔记不受影响。`}>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void perform(async () => {
              await store.open("memory");
              onOpenNotebook();
            })}>
              打开记忆页 <ArrowUpRight aria-hidden="true" />
            </Button>
          </SettingRow>
        </SettingsGroup>
        {failure}
        {!!index.suggestions.length && (
          <section>
            <h2 className="mb-3 font-medium">待确认的建议 · {index.suggestions.length}</h2>
            <SettingsGroup>
              <MemorySuggestions items={index.suggestions} busy={busy}
                onReview={(id, accept) => void perform(() => store.reviewMemory(id, accept))} />
            </SettingsGroup>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <SettingsGroup>
        <SettingRow label="启动页" description="启动应用后，第一次打开笔记时显示的页面。">
          <SegmentedControl label="笔记启动页" options={startPages} value={index.startPage} aria-busy={busy}
            onValueChange={value => void perform(() => store.setPreference({ key: "startPage", value }))} />
        </SettingRow>
        <SettingRow label="显示反向链接" htmlFor="notes-backlinks" description="在正文下方列出提到此页的笔记。">
          <Switch id="notes-backlinks" checked={index.showBacklinks} aria-busy={busy}
            onChange={e => {
              const value = e.currentTarget.checked;
              void perform(() => store.setPreference({ key: "showBacklinks", value }));
            }} />
        </SettingRow>
        <SettingRow label="快速捕获" description="在应用内随时记录想法，直接追加到今日笔记。">
          <Kbd>{captureKeys}</Kbd>
          <Button variant="outline" size="sm" onClick={onOpenShortcuts}>
            <Keyboard aria-hidden="true" />修改快捷键
          </Button>
        </SettingRow>
      </SettingsGroup>
      <SettingsGroup>
        <SettingRow label="本地笔记库" description={`共 ${index.pages.length} 个页面，不含回收站。`}>
          <Button variant="outline" size="sm" onClick={onOpenNotebook}>
            打开笔记 <ArrowUpRight aria-hidden="true" />
          </Button>
        </SettingRow>
        <SettingRow label="备份笔记库" description={isTauriRuntime()
          ? "创建并校验 SQLite 副本，包含本地图片、版本历史和记忆设置。"
          : "网页预览使用临时库，关闭开发服务器后笔记和备份都会清空。"}>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void perform(async () => {
            setBackup("");
            setBackup(await store.backup());
          })}>创建备份</Button>
        </SettingRow>
        {backup && <p ref={result} role="status" className="py-3 text-caption leading-5 text-content-secondary wrap-anywhere">
          备份已校验并保存到 <span className="select-text font-mono">{backup}</span>
        </p>}
      </SettingsGroup>
      {failure}
    </div>
  );
}
