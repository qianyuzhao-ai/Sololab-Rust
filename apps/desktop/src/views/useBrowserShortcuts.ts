import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { matchesKey } from "@sololab/ui";
import { onNativeShortcut } from "../bridge/nativeBrowser";

// The address bar belongs to WKWebView. The webpage is an AppKit sibling and
// forwards its shortcuts separately. Keep one listener across toolbar updates.
export function useBrowserShortcuts(root: RefObject<HTMLDivElement | null>, id: string | undefined,
  run: (key: string) => boolean) {
  const latest = useRef(run);
  useLayoutEffect(() => { latest.current = run; });
  useEffect(() => {
    const blocked = () => !root.current || document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"]') ||
      root.current.closest('[inert], [data-settings="true"]');
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || blocked()) return;
      const inside = event.target instanceof Node && root.current?.contains(event.target);
      const mod = (event.metaKey || event.ctrlKey) && !event.altKey;
      const key = event.key.toLowerCase();
      let action: string;
      if (matchesKey("address", event)) action = "l";
      else if (mod && key === "t") action = event.shiftKey ? "restore" : "t";
      else if (event.key === "Escape" && (inside || event.target === document || event.target === document.body)) action = "escape";
      else if (!inside || !mod) return;
      else if (matchesKey("find", event)) action = "f";
      else if (key === "g") action = event.shiftKey ? "previous" : "g";
      else if (["+", "=", "-", "0"].includes(key) || (!event.shiftKey && ["d", "r", "w"].includes(key))) action = key;
      else return;
      if (event.repeat && !["g", "previous", "+", "=", "-"].includes(action)) {
        event.preventDefault();
        return;
      }
      if (latest.current(action)) event.preventDefault();
    };
    window.addEventListener("keydown", shortcut, true);
    const off = onNativeShortcut(event => {
      if (event.id === id && !blocked()) latest.current(event.key);
    });
    return () => { off(); window.removeEventListener("keydown", shortcut, true); };
  }, [root, id]);
}
