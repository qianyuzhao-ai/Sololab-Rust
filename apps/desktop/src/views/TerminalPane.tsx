import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { Button } from "@sololab/ui";
import { isTauriRuntime } from "../bridge/tauriBridge";

interface TerminalProps {
  active: boolean;
  workspaceId: string | null;
}

export default function TerminalPane({ active, workspaceId }: TerminalProps) {
  const container = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal | null>(null);
  const [generation, setGeneration] = useState(0);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const host = container.current;
    if (!host) return;
    const styles = getComputedStyle(host);
    const token = (name: string) => styles.getPropertyValue(name).trim();
    const fontSize = parseFloat(token("--text-ui"));
    const term = new Terminal({
      cursorBlink: true,
      fontFamily: token("--font-mono"),
      fontSize,
      lineHeight: parseFloat(token("--text-ui--line-height")) / fontSize,
      scrollback: 5000,
      theme: {
        background: token("--color-surface-terminal"),
        foreground: token("--color-content-terminal"),
      },
    });
    terminal.current = term;
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    const resize = () => {
      if (host.clientWidth && host.clientHeight) fit.fit();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    let disposed = false;
    let id: string | undefined;
    const dimensions = () => ({ cols: term.cols, rows: term.rows });
    const close = () => {
      if (!id) return;
      void invoke("close_terminal", { id }).catch(console.error);
      id = undefined;
    };

    async function start() {
      if (disposed) return;
      const initial = dimensions();
      const opening = invoke<string>("open_terminal", { workspaceId, ...initial });
      const report = (error: unknown) => {
        if (!disposed && id) setMessage(String(error));
      };
      // Serialize writes so pasted text and subsequent keystrokes stay in order.
      let pending = opening.then(() => {}, report);
      term.onData((data) => {
        pending = pending.then(async () => {
          if (id) await invoke("write_terminal", { id, data });
        }).catch(report);
      });
      id = await opening;
      if (disposed) return;
      const syncSize = () => {
        if (id) void invoke("resize_terminal", { id, ...dimensions() }).catch(report);
      };
      term.onResize(syncSize);
      if (initial.cols !== term.cols || initial.rows !== term.rows) syncSize();

      while (!disposed) {
        const bytes = await invoke<ArrayBuffer>("read_terminal", { id });
        if (disposed || !bytes.byteLength) break;
        // Wait for xterm to consume the bytes before pulling another batch.
        await new Promise<void>((resolve) => term.write(new Uint8Array(bytes), resolve));
      }
      if (!disposed) setMessage("终端会话已结束");
    }

    // Skip the discarded mount in React Strict Mode.
    void Promise.resolve().then(start).catch((error) => {
      if (!disposed) setMessage(String(error));
    }).finally(close);

    return () => {
      disposed = true;
      observer.disconnect();
      close();
      terminal.current = null;
      term.dispose();
    };
  }, [workspaceId, generation]);

  useEffect(() => {
    if (active) terminal.current?.focus();
  }, [active, generation]);

  if (!isTauriRuntime()) {
    return <p className="p-4 text-caption text-content-secondary">请在 Sololab 桌面端打开交互式终端。</p>;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface-terminal p-3">
      <div className="min-h-0 flex-1 overflow-hidden" ref={container} />
      {message && (
        <div className="flex items-center justify-between gap-2 pt-2 text-caption text-content-terminal-muted">
          <span className="break-all">{message}</span>
          <Button
            onClick={() => {
              setMessage("");
              setGeneration((value) => value + 1);
            }}
            size="sm"
            variant="outline"
          >
            重新启动
          </Button>
        </div>
      )}
    </div>
  );
}
