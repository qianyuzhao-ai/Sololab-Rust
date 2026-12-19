import type { WorkbenchEvent } from "@sololab/shared-types";

type CoalesceableEvent = Extract<
  WorkbenchEvent,
  { type: "message_delta" | "thought_delta" | "terminal_output_updated" | "usage_updated" }
>;

function isCoalesceable(event: WorkbenchEvent): event is CoalesceableEvent {
  if (event.type === "message_delta" || event.type === "thought_delta" || event.type === "usage_updated") {
    return true;
  }
  return event.type === "terminal_output_updated" && !event.exitStatus;
}

// Keep a single pending run. Tool calls, permissions, session switches and
// completion must never overtake the text or terminal output preceding them.
export function streamFrames(emit: (event: WorkbenchEvent) => void) {
  let pending: CoalesceableEvent | undefined;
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
    if (!isCoalesceable(event)) {
      flush();
      emit(event);
      return;
    }
    if (pending && pending.type === event.type && pending.sessionId === event.sessionId) {
      if (
        (pending.type === "message_delta" && event.type === "message_delta" &&
          pending.phase === event.phase && pending.messageId === event.messageId) ||
        (pending.type === "thought_delta" && event.type === "thought_delta" &&
          pending.messageId === event.messageId)
      ) {
        pending.text += event.text;
        return;
      }
      if (
        pending.type === "terminal_output_updated" &&
        event.type === "terminal_output_updated" &&
        pending.terminalId === event.terminalId
      ) {
        pending.command = event.command;
        pending.output = event.output;
        return;
      }
      if (pending.type === "usage_updated" && event.type === "usage_updated") {
        pending.usage = event.usage;
        return;
      }
    }
    flush();
    pending = { ...event };
    frame = requestAnimationFrame(flush);
    // A minimized or occluded WKWebView may suspend animation callbacks.
    fallback = window.setTimeout(flush, 50);
  }

  return { push, dispose: clear };
}
