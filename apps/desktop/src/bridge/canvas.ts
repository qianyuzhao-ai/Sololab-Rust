import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";
import type { CanvasRequest } from "../views/canvas/model";
import { isTauriRuntime } from "./tauriBridge";

type Handler = (request: CanvasRequest) => Promise<object>;
let active: Handler | undefined;

// Only one canvas can be active. Keep the listener alive when the view is
// closed so the agent gets an immediate, actionable error instead of a timeout.
export function bindCanvas(handler: Handler) {
  active = handler;
  return () => { if (active === handler) active = undefined; };
}

export function useCanvasBridge() {
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    const stop = listen<CanvasRequest>("sololab://canvas-request", async ({ payload }) => {
      if (disposed) return;
      let result: object = {};
      let error: string | null = null;
      try {
        if (!active) throw new Error("Open the Canvas tab in SoloLab's right pane and retry");
        result = await active(payload);
      } catch (reason) {
        error = String(reason);
      }
      void invoke("canvas_mcp_reply", { id: payload.id, result, error }).catch(console.error);
    });
    return () => {
      disposed = true;
      void stop.then((unlisten) => unlisten());
    };
  }, []);
}
