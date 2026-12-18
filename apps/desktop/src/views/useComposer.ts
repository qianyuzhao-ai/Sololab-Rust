import { useEffect, useRef, useState } from "react";
import type { PromptDraft } from "@sololab/ui";
import type {
  ProjectContext,
  PromptAttachment,
  WorkspaceProject,
} from "@sololab/shared-types";
import { isTauriRuntime, projectContext } from "../bridge/tauriBridge";
import type { SessionViewModel } from "../stores/workbenchStore";

type BufferState = {
  draft: PromptDraft;
  queue: PromptDraft[];
  error?: string;
  recovery?: PromptDraft;
  paused?: boolean;
  stopping?: boolean;
  pending?: boolean;
};
function blank(): PromptDraft {
  return { text: "", files: [] };
}

export function useComposer(
  session: SessionViewModel | null,
  project: WorkspaceProject | null,
  send: (
    draft: PromptDraft,
    onTarget: (id: string) => void,
  ) => Promise<boolean>,
  cancel: () => Promise<void>,
) {
  const id = session?.id ?? "new:" + project?.id;
  const [buffers, save] = useState<Record<string, BufferState>>({});
  const current = buffers[id] ?? { draft: blank(), queue: [] };
  function patch(change: Partial<BufferState>) {
    save((all) => ({
      ...all,
      [id]: { ...(all[id] ?? { draft: blank(), queue: [] }), ...change },
    }));
  }
  const pending = useRef(new Set<string>());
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
    window.addEventListener("focus", load);
    return () => {
      active = false;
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
  async function submit(value: PromptDraft, queued = false) {
    if (
      pending.current.has(id) ||
      running ||
      switching ||
      (queued &&
        (session?.pendingPermissions.length ||
          session?.pendingElicitations.length))
    )
      return;
    pending.current.add(id);
    patch({
      pending: true,
      error: undefined,
      stopping: false,
      ...(queued ? { paused: false } : {}),
      ...(queued ? { queue: current.queue.slice(1) } : { draft: blank() }),
    });
    let target = id;
    try {
      if (
        !(await send(value, (sid) => {
          // Once the session exists, another draft can use the same entry point.
          pending.current.delete(id);
          patch({ pending: false });
          target = sid;
          pending.current.add(target);
          save((all) => ({
            ...all,
            [target]: {
              ...(all[target] ?? { draft: blank(), queue: [] }),
              pending: true,
            },
          }));
        }))
      )
        throw Error("发送未确认，请先核对会话再重试。");
    } catch (e) {
      save((all) => {
        const prev = all[target] ?? { draft: blank(), queue: [] };
        const busy = prev.draft.text || prev.draft.files.length;
        return {
          ...all,
          [target]: {
            ...prev,
            error: String(e),
            paused: true,
            ...(busy ? { recovery: value } : { draft: value }),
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
  const previous = useRef({ id, running });
  useEffect(() => {
    const finished =
      previous.current.id === id && previous.current.running && !running;
    previous.current = { id, running };
    if (!finished) return;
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
      void submit(current.queue[0], true);
    }
  }, [running, id, current.pending, session?.stopReason]);
  async function stop() {
    patch({ stopping: true, paused: true });
    try {
      await cancel();
    } catch (e) {
      patch({ stopping: false, error: String(e) });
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
    stopping: running && current.stopping,
    id,
    patch,
    submit,
    stop,
    append,
    insert,
    selectBranch,
    switching,
    context: context?.id === workspace ? context : undefined,
  };
}
