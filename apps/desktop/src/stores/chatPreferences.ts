export type RunningSubmitMode = "queue" | "interrupt";
export type RunningSubmitTrigger = "primary" | "alternate";

export const RUNNING_SUBMIT_MODE_STORAGE_KEY = "sololab-running-submit-mode";

function getStorage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function readRunningSubmitMode(
  storage: Storage | null = getStorage(),
): RunningSubmitMode {
  try {
    return storage?.getItem(RUNNING_SUBMIT_MODE_STORAGE_KEY) === "interrupt"
      ? "interrupt"
      : "queue";
  } catch {
    return "queue";
  }
}

export function saveRunningSubmitMode(
  mode: RunningSubmitMode,
  storage: Storage | null = getStorage(),
): void {
  try {
    storage?.setItem(RUNNING_SUBMIT_MODE_STORAGE_KEY, mode);
  } catch {
    // React keeps the selected mode for the current window.
  }
}

export function resolveRunningSubmitAction(
  mode: RunningSubmitMode,
  trigger: RunningSubmitTrigger,
): RunningSubmitMode {
  if (trigger === "primary") return mode;
  return mode === "queue" ? "interrupt" : "queue";
}

export interface InterruptDispatchCheck {
  hasInterrupt: boolean;
  cancelling: boolean;
  pending: boolean;
  session?: {
    runningTurn: boolean;
    live: boolean;
    stale?: boolean;
    archivedAt?: number;
    switchingMode?: boolean;
    starting: boolean;
  };
}

export type InterruptDispatchDecision = "idle" | "wait" | "send" | "abort";

export function evaluateInterruptDispatch(
  input: InterruptDispatchCheck,
): InterruptDispatchDecision {
  if (!input.hasInterrupt) return "idle";
  if (input.cancelling || input.pending || input.session?.runningTurn) {
    return "wait";
  }
  const s = input.session;
  if (
    !s ||
    !s.live ||
    s.stale ||
    s.archivedAt ||
    s.switchingMode ||
    s.starting
  ) {
    return "abort";
  }
  return "send";
}
