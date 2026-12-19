import { useLayoutEffect, useRef, type RefObject } from "react";

export interface PaneTransitionOptions {
  sidebarOpen: boolean;
  inspectorOpen: boolean;
  suspended: boolean;
}

interface ActiveTransition {
  pane: "sidebar" | "inspector";
  cleanup: () => void;
}

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

function readPaneMotion(el: HTMLElement): { duration: number; easing: string } {
  const style = getComputedStyle(el);
  const raw = style.getPropertyValue("--transition-duration-pane").trim();
  const duration = raw.endsWith("ms")
    ? parseFloat(raw)
    : raw.endsWith("s")
      ? parseFloat(raw) * 1000
      : 220;
  const easing =
    style.getPropertyValue("--ease-pane").trim() ||
    "cubic-bezier(0.22, 1, 0.36, 1)";
  return {
    duration: Number.isFinite(duration) && duration > 0 ? duration : 220,
    easing,
  };
}

function collectCenteredTargets(workarea: HTMLElement) {
  const stageBody = workarea.querySelector<HTMLElement>(".sl-stage-body");
  if (!stageBody || stageBody.clientWidth <= 0) return [];
  const bodyWidth = stageBody.clientWidth;
  const targets: { element: HTMLElement; maxShift: number }[] = [];
  const columns = stageBody.querySelectorAll<HTMLElement>(
    ".sl-conversation-scroll > *, [data-prompt-composer]",
  );
  for (const el of columns) {
    if (el.offsetWidth <= 0) continue;
    const maxShift = Math.max(0, (bodyWidth - el.offsetWidth) / 2);
    targets.push({ element: el, maxShift });
  }
  const welcome = stageBody.querySelector<HTMLElement>(".sl-chat-welcome");
  if (welcome && welcome.offsetWidth > 0) {
    targets.push({ element: welcome, maxShift: Infinity });
  }
  return targets;
}

// Drive sidebar and inspector open/close on the compositor (transform + clip-path)
// so toggling panes never triggers per-frame layout reflow or ResizeObserver storms
// while a conversation is streaming.
export function usePaneTransition(
  workbenchRef: RefObject<HTMLDivElement | null>,
  { sidebarOpen, inspectorOpen, suspended }: PaneTransitionOptions,
) {
  const prevRef = useRef({ sidebarOpen, inspectorOpen, suspended });
  const activeRef = useRef<ActiveTransition | null>(null);

  useLayoutEffect(() => {
    const workbench = workbenchRef.current;
    const prev = prevRef.current;
    prevRef.current = { sidebarOpen, inspectorOpen, suspended };

    if (!workbench) return;

    const cancelActive = () => {
      activeRef.current?.cleanup();
    };

    if (suspended || prev.suspended || prefersReducedMotion()) {
      cancelActive();
      return;
    }

    const sidebarChanged = prev.sidebarOpen !== sidebarOpen;
    const inspectorChanged = prev.inspectorOpen !== inspectorOpen;
    if (!sidebarChanged && !inspectorChanged) return;

    const workarea = workbench.querySelector<HTMLElement>(".sl-workarea");
    if (!workarea || workarea.hidden) {
      cancelActive();
      return;
    }

    const { duration, easing } = readPaneMotion(workbench);
    const timing: KeyframeAnimationOptions = {
      duration,
      easing,
      fill: "forwards",
    };

    if (sidebarChanged) {
      if (activeRef.current && activeRef.current.pane !== "sidebar") {
        cancelActive();
      }
      const sidebar = workbench.querySelector<HTMLElement>(".sl-sidebar");
      if (!sidebar || typeof sidebar.animate !== "function") {
        cancelActive();
        return;
      }

      const sidebarWidth = sidebar.offsetWidth;
      if (sidebarWidth <= 0) {
        cancelActive();
        return;
      }

      const workbenchRect = workbench.getBoundingClientRect();
      let fromVisible: number;
      if (activeRef.current?.pane === "sidebar") {
        fromVisible = Math.max(
          0,
          Math.min(
            sidebarWidth,
            sidebar.getBoundingClientRect().right - workbenchRect.left,
          ),
        );
        activeRef.current.cleanup();
      } else {
        fromVisible = sidebarOpen ? 0 : sidebarWidth;
      }

      const toVisible = sidebarOpen ? sidebarWidth : 0;
      if (Math.abs(toVisible - fromVisible) < 0.5) return;

      workbench.dataset.sidebarAnimating = "true";

      const fromRatio = fromVisible / sidebarWidth;
      const toRatio = toVisible / sidebarWidth;
      const animations: Animation[] = [];
      const run = (el: HTMLElement, keyframes: Keyframe[]) => {
        const anim = el.animate(keyframes, timing);
        animations.push(anim);
        return anim;
      };

      const primary = run(sidebar, [
        { transform: `translate3d(${fromVisible - sidebarWidth}px, 0, 0)` },
        { transform: `translate3d(${toVisible - sidebarWidth}px, 0, 0)` },
      ]);

      run(workarea, [
        { clipPath: `inset(0px 0px 0px ${fromVisible}px)` },
        { clipPath: `inset(0px 0px 0px ${toVisible}px)` },
      ]);

      const titlebar = workarea.querySelector<HTMLElement>(".sl-chat-titlebar");
      const titleLeft = titlebar?.firstElementChild as HTMLElement | null;
      if (titlebar && titleLeft && titlebar.offsetWidth > 0) {
        const closedPad = parseFloat(getComputedStyle(titlebar).paddingLeft) || 0;
        const delta = sidebarWidth + 24 - closedPad;
        run(titleLeft, [
          { transform: `translate3d(${delta * fromRatio}px, 0, 0)` },
          { transform: `translate3d(${delta * toRatio}px, 0, 0)` },
        ]);
      }

      const fsBar = workarea.querySelector<HTMLElement>(
        '.sl-inspector[data-fullscreen="true"] > [data-tauri-drag-region]',
      );
      const fsLeft = fsBar?.firstElementChild as HTMLElement | null;
      if (fsBar && fsLeft && fsBar.offsetWidth > 0) {
        const closedPad = parseFloat(getComputedStyle(fsBar).paddingLeft) || 0;
        const delta = sidebarWidth + 12 - closedPad;
        run(fsLeft, [
          { transform: `translate3d(${delta * fromRatio}px, 0, 0)` },
          { transform: `translate3d(${delta * toRatio}px, 0, 0)` },
        ]);
      }

      const turnNav = workarea.querySelector<HTMLElement>(
        'nav[aria-label="消息轮次导航"]',
      );
      if (turnNav) {
        run(turnNav, [
          { transform: `translate3d(${fromVisible}px, 0, 0)` },
          { transform: `translate3d(${toVisible}px, 0, 0)` },
        ]);
      }

      for (const { element, maxShift } of collectCenteredTargets(workarea)) {
        const shift = Math.min(sidebarWidth / 2, maxShift);
        if (shift > 0.5) {
          run(element, [
            { transform: `translate3d(${shift * fromRatio}px, 0, 0)` },
            { transform: `translate3d(${shift * toRatio}px, 0, 0)` },
          ]);
        }
      }

      const cleanup = () => {
        window.removeEventListener("resize", cleanup);
        for (const anim of animations) {
          anim.onfinish = null;
          anim.cancel();
        }
        delete workbench.dataset.sidebarAnimating;
        if (activeRef.current === active) activeRef.current = null;
      };
      const active: ActiveTransition = { pane: "sidebar", cleanup };
      activeRef.current = active;
      window.addEventListener("resize", cleanup);
      primary.onfinish = cleanup;
      return;
    }

    if (inspectorChanged) {
      if (activeRef.current && activeRef.current.pane !== "inspector") {
        cancelActive();
      }
      const inspector = workarea.querySelector<HTMLElement>(".sl-inspector");
      if (
        !inspector ||
        inspector.dataset.fullscreen === "true" ||
        typeof inspector.animate !== "function"
      ) {
        cancelActive();
        return;
      }

      const inspectorWidth = inspector.offsetWidth;
      if (inspectorWidth <= 0) {
        cancelActive();
        return;
      }

      const workareaRect = workarea.getBoundingClientRect();
      let fromVisible: number;
      if (activeRef.current?.pane === "inspector") {
        fromVisible = Math.max(
          0,
          Math.min(
            inspectorWidth,
            workareaRect.right - inspector.getBoundingClientRect().left,
          ),
        );
        activeRef.current.cleanup();
      } else {
        fromVisible = inspectorOpen ? 0 : inspectorWidth;
      }

      const toVisible = inspectorOpen ? inspectorWidth : 0;
      if (Math.abs(toVisible - fromVisible) < 0.5) return;

      workarea.dataset.inspectorAnimating = "true";

      const fromRatio = fromVisible / inspectorWidth;
      const toRatio = toVisible / inspectorWidth;
      const animations: Animation[] = [];
      const run = (el: HTMLElement, keyframes: Keyframe[]) => {
        const anim = el.animate(keyframes, timing);
        animations.push(anim);
        return anim;
      };

      const primary = run(inspector, [
        { transform: `translate3d(${inspectorWidth - fromVisible}px, 0, 0)` },
        { transform: `translate3d(${inspectorWidth - toVisible}px, 0, 0)` },
      ]);

      const titlebar = workarea.querySelector<HTMLElement>(".sl-chat-titlebar");
      const titleRight = titlebar?.lastElementChild as HTMLElement | null;
      if (titlebar && titleRight && titlebar.offsetWidth > 0) {
        run(titleRight, [
          { transform: `translate3d(${-fromVisible}px, 0, 0)` },
          { transform: `translate3d(${-toVisible}px, 0, 0)` },
        ]);
      }

      const summary = workarea.querySelector<HTMLElement>(".sl-project-summary");
      if (summary && summary.offsetWidth > 0) {
        run(summary, [
          { transform: `translate3d(${-fromVisible}px, 0, 0)` },
          { transform: `translate3d(${-toVisible}px, 0, 0)` },
        ]);
      }

      for (const { element, maxShift } of collectCenteredTargets(workarea)) {
        const shift = Math.min(inspectorWidth / 2, maxShift);
        if (shift > 0.5) {
          run(element, [
            { transform: `translate3d(${-shift * fromRatio}px, 0, 0)` },
            { transform: `translate3d(${-shift * toRatio}px, 0, 0)` },
          ]);
        }
      }

      const cleanup = () => {
        window.removeEventListener("resize", cleanup);
        for (const anim of animations) {
          anim.onfinish = null;
          anim.cancel();
        }
        delete workarea.dataset.inspectorAnimating;
        if (activeRef.current === active) activeRef.current = null;
      };
      const active: ActiveTransition = { pane: "inspector", cleanup };
      activeRef.current = active;
      window.addEventListener("resize", cleanup);
      primary.onfinish = cleanup;
    }
  }, [workbenchRef, sidebarOpen, inspectorOpen, suspended]);

  useLayoutEffect(() => {
    return () => {
      activeRef.current?.cleanup();
    };
  }, []);
}
