import { listen } from "@tauri-apps/api/event";
import { useEffect, useState, useSyncExternalStore } from "react";
import { RotateCcw, Search } from "lucide-react";
import {
  binding, bindingProblem, Button, formatKeys, getKeys, keyCombo,
  shortcutIds, shortcuts, subscribeKeys, type Bindings, type RunningSubmitMode, type Shortcut,
} from "@sololab/ui";
import { applyShortcuts } from "../bridge/shortcuts";
import { screenshotAction, supportsScreenshot } from "../bridge/screenshot";
import { supportsVoice, voiceAction } from "../bridge/voice";

function shortcutTitle(id: Shortcut, runningSubmitMode: RunningSubmitMode) {
  if (id === "send") {
    return runningSubmitMode === "interrupt"
      ? "发送消息（回复中引导打断）"
      : "发送消息（回复中加入队列）";
  }
  if (id === "sendAlternate") {
    return runningSubmitMode === "interrupt"
      ? "回复中加入队列"
      : "回复中直接打断插话";
  }
  return shortcuts[id][1];
}

export function ShortcutSettings({
  runningSubmitMode = "queue",
}: {
  runningSubmitMode?: RunningSubmitMode;
}) {
  const keys = useSyncExternalStore(subscribeKeys, getKeys);
  const [query, search] = useState("");
  const [recording, record] = useState<Shortcut>();
  const [error, report] = useState("");
  const [busy, saving] = useState(false);
  const [confirm, ask] = useState(false);
  const visible = shortcutIds.filter(id => {
    if (!supportsVoice && shortcuts[id][0] === "语音输入") return false;
    if (!supportsScreenshot && shortcuts[id][0] === "截屏") return false;
    const title = shortcutTitle(id, runningSubmitMode);
    const names = binding(id).replace("Mod", "Command Ctrl").replace("Control", "Ctrl Control")
      .replace("Meta", "Command").replace("Alt", "Option Alt");
    return [shortcuts[id][0], shortcuts[id][1], title, names, binding(id), formatKeys(binding(id))]
      .join(" ").toLowerCase().includes(query.trim().toLowerCase());
  });

  async function save(next: Bindings) {
    report("");
    record(undefined);
    ask(false);
    saving(true);
    try {
      await applyShortcuts(next);
    } catch (err) {
      report(err instanceof Error ? err.message : "无法保存快捷键");
    } finally {
      saving(false);
    }
  }

  function change(id: Shortcut, combo: string) {
    const problem = bindingProblem(id, combo);
    if (problem) {
      report(problem);
      return;
    }
    const next = { ...keys };
    if (combo === shortcuts[id][2]) delete next[id];
    else next[id] = combo;
    void save(next);
  }

  useEffect(() => {
    if (!recording) return;
    function capture(e: KeyboardEvent) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat || e.isComposing || ["Control", "Alt", "Meta", "Shift", "CapsLock"].includes(e.key)) return;
      const combo = keyCombo(e);
      if (combo === "Escape") {
        report("");
        record(undefined);
      } else if (recording) change(recording, combo);
    }
    // Carbon consumes the active global combination before it reaches the WebView.
    let active = true;
    const voiceSub = supportsVoice ? listen<{ phase: string }>("sololab://voice", event => {
      if (active && event.payload.phase === "shortcut") change(recording, binding("dictate"));
    }) : undefined;
    const screenshotSub = supportsScreenshot ? listen<{ phase: string }>("sololab://screenshot", event => {
      if (active && event.payload.phase === "shortcut") change(recording, binding("screenshot"));
    }) : undefined;
    void voiceSub?.then(() => {
      if (active) return voiceAction("recordShortcut", "on");
    }).catch(() => report("无法暂停全局听写"));
    void screenshotSub?.then(() => {
      if (active) return screenshotAction("recordShortcut", "on");
    }).catch(() => report("无法暂停全局截屏"));
    window.addEventListener("keydown", capture, true);
    return () => {
      active = false;
      window.removeEventListener("keydown", capture, true);
      void voiceSub?.then(off => off()).catch(() => {});
      void screenshotSub?.then(off => off()).catch(() => {});
      if (supportsVoice) void voiceAction("recordShortcut", "off").catch(() => {});
      if (supportsScreenshot) void screenshotAction("recordShortcut", "off").catch(() => {});
    };
  }, [recording, keys]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-3 flex items-center gap-2">
        <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-oreo-border bg-oreo-surface px-3 focus-within:border-oreo-border-focus">
          <Search size={15} aria-hidden="true" className="text-oreo-secondary" />
          <input type="search" className="min-w-0 flex-1 outline-none" aria-label="搜索快捷键"
            placeholder="搜索操作或按键" value={query} onChange={e => search(e.target.value)} />
        </label>
        {confirm ? <>
          <Button variant="outline" size="sm" onClick={() => ask(false)}>取消</Button>
          <Button size="sm" onClick={() => void save({})}>确认全部恢复</Button>
        </> : (
          <Button size="sm" variant="outline" disabled={busy || !Object.keys(keys).length}
            onClick={() => ask(true)}>全部恢复默认</Button>
        )}
      </div>
      {error && <p role="alert" className="mb-2 text-xs text-destructive">{error}</p>}
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        {!visible.length && <p className="py-8 text-center text-oreo-secondary">没有匹配的快捷键</p>}
        {visible.map((id, index) => {
          const [group, , original] = shortcuts[id];
          const title = shortcutTitle(id, runningSubmitMode);
          const active = recording === id;
          const value = formatKeys(binding(id));
          return (
            <div key={id}>
              {(!index || shortcuts[visible[index - 1]][0] !== group) && (
                <h3 className="pt-4 pb-1 text-xs font-medium text-oreo-secondary">{group}</h3>
              )}
              <div className="flex min-h-11 items-center gap-2 border-b border-oreo-border-subtle">
                <span className="mr-auto">{title}</span>
                <Button variant={active ? "default" : "outline"} size="sm" disabled={busy}
                  aria-label={`${title}，${active ? "录入中" : value}`} aria-pressed={active}
                  onBlur={() => { if (active) record(undefined); }}
                  onClick={e => {
                    e.currentTarget.focus();
                    ask(false);
                    report("");
                    record(active ? undefined : id);
                  }}>
                  {active ? "按下新组合键 · Esc 取消" : value}
                </Button>
                <div className="w-7">
                  {keys[id] && <Button variant="ghost" size="icon" disabled={busy}
                    className="size-7" title={`恢复默认 ${formatKeys(original)}`}
                    aria-label={`恢复「${title}」默认快捷键`} onClick={() => change(id, original)}>
                    <RotateCcw size={14} />
                  </Button>}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
