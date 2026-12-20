import { useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import type { PromptAttachment } from "@sololab/shared-types";
import type { BrowserCommand, BrowserCommandResult } from "../bridge/browser";
import { nativeReference, type NativePage } from "../bridge/nativeBrowser";
import type { BrowserDevDrawer, DevDrawerTab } from "./BrowserDevDrawer";
import type { useBrowserReferences } from "./BrowserReferences";
import type { BrowserProps } from "./browserTypes";
import type { useBrowserAutomation } from "./useBrowserAutomation";

type Data = Partial<BrowserCommandResult>;
type Drawer = Omit<ComponentProps<typeof BrowserDevDrawer>, "denyActions">;

function textFile(name: string, text: string): PromptAttachment {
  return { name, size: new Blob([text]).size, content: { type: "text", text } };
}

// A navigation invalidates prior requests even when the address stays the same.
// The native side owns recordings, routes and baselines across pane remounts.
export function useBrowserTools(
  page: NativePage | undefined,
  ready: boolean,
  refs: ReturnType<typeof useBrowserReferences>,
  automation: ReturnType<typeof useBrowserAutomation>,
  snapshotInteractive: boolean,
  setSnapshotInteractive: (value: boolean) => void,
  insert: BrowserProps["onInsertIntoChat"],
  notify: (message: string) => void,
) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<DevDrawerTab>("console");
  const [data, setData] = useState<Data>({});
  const [busy, setBusy] = useState<string[]>([]);
  const generation = useRef(0);

  async function run(command: BrowserCommand) {
    if (!page || (!ready && command.type !== "recordStop")) return;
    const current = generation.current;
    setBusy(items => [...items, command.type]);
    try {
      const result = await nativeReference(page, command);
      if (current !== generation.current) return;
      const update: Data = Object.fromEntries(Object.entries(result).filter(([, value]) => value != null));
      if (command.type === "diffCaptureBaseline") {
        update.diffSnapshot = null;
        update.diffScreenshot = null;
      }
      setData(state => ({ ...state, ...update }));
      if (result.notice) notify(result.notice);
      return result;
    } catch (error) {
      if (current === generation.current) notify(String(error));
    } finally {
      if (current === generation.current) setBusy(items => items.filter(item => item !== command.type));
    }
  }

  useLayoutEffect(() => {
    setData({});
    setBusy([]);
    return () => { generation.current++; };
  }, [page?.id, page?.documentId]);

  useLayoutEffect(() => {
    if (ready && open) void run({ type: "toolStatus" });
  }, [page?.id, page?.documentId, ready, open]);

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify(label + "已复制");
    } catch {
      notify("无法复制" + label);
    }
  }

  function addReport(kind: "diagnostics" | "diff") {
    if (!page || !refs.enabled) return;
    const attachments: PromptAttachment[] = [];
    if (kind === "diagnostics") {
      const url = new URL(page.url);
      const report = { page: url.origin + url.pathname, vitals: data.vitals, accessibility: data.a11y };
      attachments.push(textFile("browser-diagnostics.json", JSON.stringify(report, null, 2)));
    } else {
      if (data.diffSnapshot?.diff) attachments.push(textFile("browser-snapshot.diff", data.diffSnapshot.diff));
      const image = data.diffScreenshot?.diffImageBase64;
      if (image) attachments.push({
        name: "browser-visual-diff.png", size: atob(image).length,
        content: { type: "image", data: image, mimeType: "image/png" },
      });
    }
    if (!attachments.length) return notify("当前没有可添加的差异");
    insert({ attachments });
    notify("已添加到对话草稿");
  }

  const drawer: Drawer = {
    tab, onSelectTab: setTab, onClose: () => setOpen(false),
    connected: ready, canReference: refs.enabled && !refs.busy,
    activities: automation.entries,
    consoleLogs: data.consoleLogs ?? [], pageErrors: data.errors ?? [],
    snapshotText: data.snapshot ?? "", snapshotInteractive,
    snapshotLoading: busy.includes("snapshot"),
    a11yReport: data.a11y ?? null, vitalsReport: data.vitals ?? null,
    auditLoading: busy.includes("auditA11y") || busy.includes("inspectVitals"),
    networkRequests: data.networkRequests ?? [], networkRoutes: data.networkRoutes ?? [],
    networkLoading: busy.some(name => name.startsWith("network")),
    harRecording: !!data.harRecording,
    diffBaselineReady: !!data.diffBaselineReady,
    diffSnapshot: data.diffSnapshot ?? null, diffScreenshot: data.diffScreenshot ?? null,
    diffLoading: busy.some(name => name.startsWith("diff")),
    onToggleSnapshotInteractive: setSnapshotInteractive,
    onRefreshSnapshot: async (interactive = snapshotInteractive) =>
      (await run({ type: "snapshot", interactive, references: true }))?.snapshot ?? "",
    onHighlightRef: async selector => { await run({ type: "highlight", selector }); },
    onCopyText: (text, label) => void copy(text, label),
    onRefreshErrors: async () => { await run({ type: "getErrors", clear: false }); },
    onClearLogs: async () => { await run({ type: "clearConsole" }); },
    onClearActivities: () => void automation.control("clear"),
    onSendSnapshotToChat: () => refs.capture("snapshot"),
    onSendErrorsToChat: errorsOnly => void refs.capture("console", { errorsOnly }),
    onRunA11y: async () => { await run({ type: "auditA11y" }); },
    onRunVitals: async () => { await run({ type: "inspectVitals" }); },
    onSendDiagnosticsToChat: () => addReport("diagnostics"),
    onRefreshNetwork: async (filter, resourceType) => {
      await run({ type: "networkRequests", filter, resourceType, clear: false });
    },
    onClearNetwork: async () => { await run({ type: "networkRequests", clear: true }); },
    onAddNetworkRoute: async params => !!await run({ type: "networkRouteAdd", ...params }),
    onRemoveNetworkRoute: async urlPattern => { await run({ type: "networkRouteRemove", urlPattern }); },
    onToggleHar: async () => { await run({ type: data.harRecording ? "networkHarStop" : "networkHarStart" }); },
    onSendNetworkToChat: filter => void refs.capture("network", { errorsOnly: false, filter }),
    onCaptureDiffBaseline: async () => { await run({ type: "diffCaptureBaseline" }); },
    onRunDiffSnapshot: async () => { await run({ type: "diffSnapshot" }); },
    onRunDiffScreenshot: async () => { await run({ type: "diffScreenshot" }); },
    onSendDiffToChat: () => addReport("diff"),
  };
  function reset() {
    generation.current++;
    setData({});
    setBusy([]);
    setOpen(false);
  }

  return { open, setOpen, drawer, copy, run, busy, reset };
}
