import type { BrowserStreamEvent } from "../bridge/browser";

type Frame = Extract<BrowserStreamEvent, { type: "frame" }>;

function jpeg(data: string) {
  const { fromBase64 } = Uint8Array as Uint8ArrayConstructor & {
    fromBase64?: (data: string) => Uint8Array<ArrayBuffer>;
  };
  if (fromBase64) return new Blob([fromBase64(data)], { type: "image/jpeg" });

  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: "image/jpeg" });
}

// ACK pacing allows one outstanding frame. Decode immediately, then let WebKit
// choose the next display tick (including ProMotion) without an idle RAF loop.
export function browserFrames(
  paint: (bitmap: ImageBitmap, metadata: Frame["metadata"]) => void,
  acknowledge: (seq: number) => void,
) {
  let disposed = false;
  let pending: {
    tick: number;
    bitmap: ImageBitmap;
    metadata: Frame["metadata"];
    deferredAck?: number;
  } | null = null;

  return {
    async receive(frame: Frame) {
      let bitmap: ImageBitmap;
      try {
        bitmap = await createImageBitmap(jpeg(frame.data));
      } catch {
        if (!disposed) acknowledge(frame.seq);
        return;
      }
      if (disposed) {
        bitmap.close();
        return;
      }
      // Overlap the next transfer with the wait for vsync. If it beats the
      // display, keep only the newest bitmap and pause delivery until paint.
      if (pending) {
        pending.bitmap.close();
        pending = { tick: pending.tick, bitmap, metadata: frame.metadata, deferredAck: frame.seq };
        return;
      }
      const tick = requestAnimationFrame(() => {
        if (!pending) return;
        const ready = pending;
        pending = null;
        try {
          paint(ready.bitmap, ready.metadata);
        } finally {
          ready.bitmap.close();
          if (ready.deferredAck !== undefined) acknowledge(ready.deferredAck);
        }
      });
      pending = { tick, bitmap, metadata: frame.metadata };
      acknowledge(frame.seq);
    },
    dispose() {
      disposed = true;
      if (pending) {
        cancelAnimationFrame(pending.tick);
        pending.bitmap.close();
        pending = null;
      }
    },
  };
}
