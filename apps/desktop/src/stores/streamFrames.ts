import type { WorkbenchEvent } from "@sololab/shared-types";

type TextDelta = Extract<WorkbenchEvent, { type: "message_delta" | "thought_delta" }>;

// Keep a single pending run. Tool calls, permissions, session switches and
// completion must never overtake the text preceding them.
export function streamFrames(emit: (event: WorkbenchEvent) => void) {
  let pending: TextDelta | undefined;
  let frame: number;
  let fallback: number;

  function clear() {
    if (!pending) return;
    cancelAnimationFrame(frame);
    window.clearTimeout(fallback);
    pending = undefined;
  }

  function flush() {
    const event = pending;
    if (!event) return;
    clear();
    emit(event);
  }

  function push(event: WorkbenchEvent) {
    if (event.type !== "message_delta" && event.type !== "thought_delta") {
      flush();
      emit(event);
      return;
    }
    if (
      pending && pending.type === event.type &&
      (pending.type !== "message_delta" || event.type !== "message_delta" || pending.phase === event.phase) &&
      pending.sessionId === event.sessionId && pending.messageId === event.messageId
    ) {
      pending.text += event.text;
      return;
    }
    flush();
    pending = { ...event };
    frame = requestAnimationFrame(flush);
    // A minimized or occluded WKWebView may suspend animation callbacks.
    fallback = window.setTimeout(flush, 50);
  }

  return { push, dispose: clear };
}
