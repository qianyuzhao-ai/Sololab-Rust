import { useEffect, useRef, useState } from "react";
import type { PromptDraft } from "@sololab/ui";
import type {
  ProjectContext,
  PromptAttachment,
  WorkspaceProject,
} from "@sololab/shared-types";
import { isTauriRuntime, projectContext } from "../bridge/tauriBridge";
import { evaluateInterruptDispatch } from "../stores/chatPreferences";
import type { SessionViewModel } from "../stores/workbenchStore";

type BufferState = {
  draft: PromptDraft;
  queue: PromptDraft[];
  interrupt?: PromptDraft;
  error?: string;
  recovery?: PromptDraft;
  paused?: boolean;
  stopping?: boolean;
  pending?: boolean;
};

type SubmitKind = "normal" | "queue" | "interrupt";

function blank(): PromptDraft {
  return { text: "", files: [] };
}

function restoreDraft(prev: BufferState, value: PromptDraft) {
  const busy = prev.draft.text || prev.draft.files.length;
  return busy ? { recovery: value } : { draft: value };
}

export function useComposer(
  session: SessionViewModel | null,
  sessions: Record<string, SessionViewModel>,
  project: WorkspaceProject | null,
  send: (
    draft: PromptDraft,
    onTarget: (id: string) => void,
    sessionId?: string,
  ) => Promise<boolean>,
  cancel: (sessionId?: string) => Promise<void>,
) {
  const id = session?.id ?? "new:" + project?.id;
  const [buffers, save] = useState<Record<string, BufferState>>({});
  const buffersRef = useRef(buffers);
  buffersRef.current = buffers;
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const current = buffers[id] ?? { draft: blank(), queue: [] };

  function patchFor(targetId: string, change: Partial<BufferState>) {
    save((all) => ({
      ...all,
      [targetId]: { ...(all[targetId] ?? { draft: blank(), queue: [] }), ...change },
    }));
  }

  function patch(change: Partial<BufferState>) {
    patchFor(id, change);
  }

  const pending = useRef(new Set<string>());
  const cancelling = useRef(new Set<string>());
  const [cancelTick, setCancelTick] = useState(0);
  const running = !!session?.runningTurn;
  const [context, setContext] = useState<ProjectContext & { id: string }>();
  const workspace = project?.id;
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    let active = true;
    if (!workspace || !isTauriRuntime()) return;
    const load = () =>
      projectContext(workspace)
        .then((result) => {
          if (active) setContext({ ...result, id: workspace });
        })
        .catch(() => {
          if (active) setContext(undefined);
        });
    void load();
    const branchChanged = (event: Event) => {
      if ((event as CustomEvent<string>).detail === workspace) void load();
    };
    window.addEventListener("sololab:branch-changed", branchChanged);
    window.addEventListener("focus", load);
    return () => {
      active = false;
      window.removeEventListener("sololab:branch-changed", branchChanged);
      window.removeEventListener("focus", load);
    };
  }, [workspace, id, switching]);

  async function selectBranch(branch: string) {
    if (
      !workspace ||
      switching ||
      running ||
      !window.confirm(
        "将当前项目切换到 " + branch + "？这会改变本地工作区文件。",
      )
    )
      return;
    setSwitching(true);
    try {
      await projectContext(workspace, branch);
      patch({ error: undefined });
    } catch (e) {
      patch({ error: String(e) });
    } finally {
      setSwitching(false);
    }
  }

  async function submitFor(
    targetId: string,
    value: PromptDraft,
    mode: SubmitKind = "normal",
  ) {
    const explicitSessionId = targetId.startsWith("new:") ? undefined : targetId;
    const targetSession = explicitSessionId
      ? sessionsRef.current[explicitSessionId]
      : undefined;
    if (
      pending.current.has(targetId) ||
      targetSession?.runningTurn ||
      switching ||
      (mode === "queue" &&
        (targetSession?.pendingPermissions.length ||
          targetSession?.pendingElicitations.length))
    )
      return;
    pending.current.add(targetId);
    save((all) => {
      const prev = all[targetId] ?? { draft: blank(), queue: [] };
      return {
        ...all,
        [targetId]: {
          ...prev,
          pending: true,
          error: undefined,
          stopping: false,
          ...(mode === "queue" ? { paused: false, queue: prev.queue.slice(1) } : {}),
          ...(mode === "interrupt" ? { interrupt: undefined } : {}),
          ...(mode === "normal" ? { draft: blank() } : {}),
        },
      };
    });
    let target = targetId;
    try {
      if (
        !(await send(
          value,
          (sid) => {
            // Once the session exists, another draft can use the same entry point.
            pending.current.delete(targetId);
            patchFor(targetId, { pending: false });
            target = sid;
            pending.current.add(target);
            save((all) => ({
              ...all,
              [target]: {
                ...(all[target] ?? { draft: blank(), queue: [] }),
                pending: true,
              },
            }));
          },
          explicitSessionId,
        ))
      )
        throw Error("发送未确认，请先核对会话再重试。");
    } catch (e) {
      save((all) => {
        const prev = all[target] ?? { draft: blank(), queue: [] };
        // If this turn was intentionally interrupted by a follow-up, let the interrupt proceed.
        if (prev.interrupt) return all;
        return {
          ...all,
          [target]: {
            ...prev,
            error: String(e),
            paused: true,
            ...restoreDraft(prev, value),
          },
        };
      });
    } finally {
      pending.current.delete(target);
      save((all) => ({
        ...all,
        [target]: {
          ...(all[target] ?? { draft: blank(), queue: [] }),
          pending: false,
        },
      }));
    }
  }

  async function submit(value: PromptDraft, queued = false) {
    await submitFor(id, value, queued ? "queue" : "normal");
  }

  async function interrupt(
    value: PromptDraft,
    options?: { fromQueue?: boolean },
  ) {
    if (!session || !session.live || switching) return;
    const targetId = session.id;
    if (!session.runningTurn) {
      if (options?.fromQueue) {
        save((all) => {
          const prev = all[targetId] ?? { draft: blank(), queue: [] };
          return {
            ...all,
            [targetId]: {
              ...prev,
              queue: prev.queue.filter((x) => x !== value),
            },
          };
        });
      }
      await submitFor(targetId, value, options?.fromQueue ? "interrupt" : "normal");
      return;
    }
    const prevBuf = buffersRef.current[targetId];
    if (prevBuf?.interrupt) return;

    save((all) => {
      const prev = all[targetId] ?? { draft: blank(), queue: [] };
      if (prev.interrupt) return all;
      return {
        ...all,
        [targetId]: {
          ...prev,
          draft: options?.fromQueue ? prev.draft : blank(),
          queue: options?.fromQueue
            ? prev.queue.filter((x) => x !== value)
            : prev.queue,
          interrupt: value,
          stopping: true,
          error: undefined,
        },
      };
    });

    if (!prevBuf?.stopping && !cancelling.current.has(targetId)) {
      cancelling.current.add(targetId);
      try {
        await cancel(targetId);
      } catch (e) {
        save((all) => {
          const prev = all[targetId] ?? { draft: blank(), queue: [] };
          const pendingInterrupt = prev.interrupt;
          return {
            ...all,
            [targetId]: {
              ...prev,
              interrupt: undefined,
              stopping: false,
              error: String(e),
              ...(pendingInterrupt ? restoreDraft(prev, pendingInterrupt) : {}),
            },
          };
        });
      } finally {
        cancelling.current.delete(targetId);
        setCancelTick((n) => n + 1);
      }
    }
  }

  function cancelInterrupt() {
    save((all) => {
      const prev = all[id];
      if (!prev?.interrupt) return all;
      return {
        ...all,
        [id]: {
          ...prev,
          interrupt: undefined,
          paused: true,
          ...restoreDraft(prev, prev.interrupt),
        },
      };
    });
  }

  useEffect(() => {
    for (const [sid, buf] of Object.entries(buffers)) {
      const decision = evaluateInterruptDispatch({
        hasInterrupt: Boolean(buf.interrupt),
        cancelling: cancelling.current.has(sid),
        pending: pending.current.has(sid),
        session: sessions[sid],
      });
      if (decision === "send" && buf.interrupt) {
        void submitFor(sid, buf.interrupt, "interrupt");
      } else if (decision === "abort" && buf.interrupt) {
        save((all) => {
          const prev = all[sid];
          if (!prev?.interrupt) return all;
          return {
            ...all,
            [sid]: {
              ...prev,
              interrupt: undefined,
              stopping: false,
              paused: true,
              error: "会话当前不可用，打断消息已保留到草稿。",
              ...restoreDraft(prev, prev.interrupt),
            },
          };
        });
      }
    }
  }, [sessions, buffers, cancelTick]);

  const previous = useRef({ id, running });
  useEffect(() => {
    const finished =
      previous.current.id === id && previous.current.running && !running;
    previous.current = { id, running };
    if (!finished) return;
    if (current.interrupt) return;
    if (
      current.stopping ||
      current.error ||
      session?.stopReason !== "end_turn"
    ) {
      patch({ stopping: false, paused: true });
      return;
    }
    if (
      current.queue.length &&
      !current.paused &&
      !session.pendingPermissions.length &&
      !session.pendingElicitations.length
    ) {
      // A completion event can arrive before the invoke promise settles.
      if (pending.current.has(id)) {
        previous.current.running = true;
        return;
      }
      void submitFor(id, current.queue[0], "queue");
    }
  }, [running, id, current.pending, current.interrupt, session?.stopReason]);

  async function stop() {
    const targetId = session?.id ?? id;
    save((all) => {
      const prev = all[targetId] ?? { draft: blank(), queue: [] };
      const pendingInterrupt = prev.interrupt;
      return {
        ...all,
        [targetId]: {
          ...prev,
          stopping: true,
          paused: true,
          interrupt: undefined,
          ...(pendingInterrupt ? restoreDraft(prev, pendingInterrupt) : {}),
        },
      };
    });
    if (cancelling.current.has(targetId)) return;
    cancelling.current.add(targetId);
    try {
      await cancel(session?.id);
    } catch (e) {
      patchFor(targetId, { stopping: false, error: String(e) });
    } finally {
      cancelling.current.delete(targetId);
      setCancelTick((n) => n + 1);
    }
  }

  function append(value: string) {
    patch({
      draft: {
        ...current.draft,
        text: [current.draft.text, value].filter(Boolean).join("\n\n"),
      },
    });
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLTextAreaElement>('textarea[aria-label="输入消息"]')
        ?.focus(),
    );
  }

  function insert(payload: { text?: string; attachments?: PromptAttachment[] }) {
    save((all) => {
      const prev = all[id] ?? { draft: blank(), queue: [] };
      return {
        ...all,
        [id]: {
          ...prev,
          draft: {
            ...prev.draft,
            text: payload.text
              ? [prev.draft.text, payload.text].filter(Boolean).join("\n\n")
              : prev.draft.text,
            files: payload.attachments?.length
              ? [...prev.draft.files, ...payload.attachments]
              : prev.draft.files,
          },
        },
      };
    });
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLTextAreaElement>('textarea[aria-label="输入消息"]')
        ?.focus(),
    );
  }

  return {
    ...current,
    interruptingDraft: current.interrupt,
    stopping: running && current.stopping,
    id,
    patch,
    submit,
    interrupt,
    cancelInterrupt,
    stop,
    append,
    insert,
    selectBranch,
    switching,
    context: context?.id === workspace ? context : undefined,
  };
}
