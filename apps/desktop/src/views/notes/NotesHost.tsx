import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { matchesKey } from "@sololab/ui";
import { isTauriRuntime } from "../../bridge/tauriBridge";
import { notesRequest } from "../../bridge/notes";
import { NotesStore } from "./store";

const Notebook = lazy(() => import("./Notebook"));
const Capture = lazy(() => import("./Capture"));

// The browser resets scrollTop on reparenting. A pixel offset alone would also
// land on a different paragraph after the text wraps in the narrow inspector.
function rememberReading(port: HTMLElement) {
  const scroller = port.querySelector<HTMLElement>(".reading");
  if (!scroller?.clientHeight) return;
  const offset = scroller.scrollTop;
  const top = scroller.getBoundingClientRect().top;
  const anchor = Array.from(scroller.querySelectorAll<HTMLElement>(".bn-block-content"))
    .find(block => block.getBoundingClientRect().bottom > top);
  const gap = anchor ? anchor.getBoundingClientRect().top - top : 0;
  return () => {
    if (!scroller.isConnected) return;
    if (offset && anchor?.isConnected) {
      scroller.scrollTop += anchor.getBoundingClientRect().top - scroller.getBoundingClientRect().top - gap;
    } else {
      scroller.scrollTop = offset;
    }
  };
}

export function useNotesHost(openInspector: () => void) {
  const [store] = useState(() => new NotesStore(notesRequest));
  const [space, switchSpace] = useState(false);
  const restore = useRef<ReturnType<typeof rememberReading>>(undefined);
  const [capture, setCapture] = useState(false);
  const [fullHost, setFullHost] = useState<HTMLDivElement | null>(null);
  const [sideHost, setSideHost] = useState<HTMLDivElement | null>(null);
  const [mounted, setMounted] = useState(false);
  const [port] = useState(() => {
    const el = document.createElement("div");
    el.className = "flex min-h-0 min-w-0 flex-1";
    return el;
  });
  const setSpace = useCallback(
    (full: boolean) => {
      switchSpace((prev) => {
        if (full !== prev) {
          restore.current = rememberReading(port) ?? restore.current;
        }
        return full;
      });
    },
    [port],
  );
  const target = space ? fullHost : sideHost;
  useLayoutEffect(() => {
    if (!target) return;
    // The portal target stays the same. Reparenting the wrapper preserves the
    // BlockNote instance and the undo stack.
    target.appendChild(port);
    restore.current?.();
    restore.current = undefined;
    setMounted(true);
    void store.load().catch(() => {});
    return () => {
      restore.current ??= rememberReading(port);
      port.remove();
      store.saveInBackground();
    };
  }, [target, store, port]);

  useEffect(() => {
    const save = () => store.saveInBackground();
    const unload = (e: BeforeUnloadEvent) => {
      if (!store.pending) return;
      save();
      e.preventDefault();
      e.returnValue = true;
    };
    const shortcut = (event: KeyboardEvent) => {
      if (!event.defaultPrevented && !event.isComposing && event.keyCode !== 229 && !event.repeat
        && matchesKey("captureNote", event) && !document.querySelector('[role="dialog"]')) {
        event.preventDefault();
        event.stopPropagation();
        setCapture(true);
      }
    };
    window.addEventListener("keydown", shortcut, true);
    window.addEventListener("beforeunload", unload);
    document.addEventListener("visibilitychange", save);
    const stop = isTauriRuntime() ? listen("sololab://notes-changed", () => {
      void store.externalChange().catch(console.error);
    }) : null;
    const off = isTauriRuntime() ? getCurrentWindow().onCloseRequested(async event => {
      if (!store.pending) return;
      try {
        await store.flush();
        if (store.pending) event.preventDefault();
      } catch {
        event.preventDefault();
        switchSpace(true);
      }
    }) : null;
    return () => {
      window.removeEventListener("keydown", shortcut, true);
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("visibilitychange", save);
      void stop?.then(fn => fn());
      void off?.then(fn => fn());
    };
  }, [store]);

  const showPane = useCallback(
    (id?: string) => {
      if (id) void store.open(id).catch(() => {});
      openInspector();
      setSpace(false);
    },
    [store, openInspector, setSpace],
  );

  const content = <>
    {space && <div ref={setFullHost} className="flex min-h-0 min-w-0 flex-1 bg-surface-base" />}
    {mounted && createPortal(
      <Suspense fallback={<p className="p-6 text-ui text-content-secondary">正在打开笔记…</p>}>
        <Notebook store={store} space={space} onBack={() => setSpace(false)} onExpand={() => setSpace(true)}
          onWorkbench={() => showPane()} onCapture={() => setCapture(true)} />
      </Suspense>, port,
    )}
    {capture && <Suspense fallback={null}>
      <Capture store={store} close={() => setCapture(false)} />
    </Suspense>}
  </>;

  return { store, space, setSpace, showPane, setSideHost, content };
}
