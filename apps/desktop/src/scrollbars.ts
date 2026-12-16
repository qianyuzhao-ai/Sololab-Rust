export const scrollbarOptions = [
  ["system", "跟随系统"],
  ["hidden", "始终隐藏"],
  ["scrolling", "仅在滚动时出现"],
] as const;
type Scrollbars = (typeof scrollbarOptions)[number][0];
const storageKey = "sololab-scrollbars";
const timers = new Map<HTMLElement, number>();

export function readScrollbars(): Scrollbars {
  try {
    const saved = localStorage.getItem(storageKey);
    return scrollbarOptions.find(([key]) => key === saved)?.[0] ?? "system";
  } catch {
    return "system";
  }
}

function onScroll(event: Event) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (!timers.has(target)) target.dataset.scrolling = "";
  clearTimeout(timers.get(target));
  timers.set(
    target,
    window.setTimeout(() => {
      delete target.dataset.scrolling;
      timers.delete(target);
    }, 750),
  );
}

export function applyScrollbars(mode: Scrollbars) {
  document.documentElement.dataset.scrollbars = mode;
  if (mode === "scrolling") {
    document.addEventListener("scroll", onScroll, true);
  } else {
    document.removeEventListener("scroll", onScroll, true);
    for (const [target, timer] of timers) {
      clearTimeout(timer);
      delete target.dataset.scrolling;
    }
    timers.clear();
  }
}

export function saveScrollbars(mode: Scrollbars) {
  applyScrollbars(mode);
  try {
    localStorage.setItem(storageKey, mode);
  } catch {
    // Keep the preference for this window when storage is unavailable.
  }
}
