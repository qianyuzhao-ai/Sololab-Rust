import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { MessageSquarePlusIcon, RefreshCwIcon } from "lucide-react";
import { cn } from "@sololab/ui";
import { DesignSurface } from "./DesignSurface";
import {
  properties, readBounds, readReactLayers, type Bounds, type Property, type ReactLayer,
} from "./designChannel";
import { PropertyField } from "./DesignView";
import { targets } from "./reactPatch";
import { prototypeScript } from "./prototype";
import { chatPrompt, draftCss, reactDocument, type CanvasElement, type Frame, type ReactBundle } from "./model";
import inspector from "./reactInspector.js?raw";

const empty: Bounds = { selection: null, hover: null };
const fields: [Property, string][] = [
  ["width", "宽度"], ["height", "高度"],
  ["display", "布局"], ["position", "定位"], ["padding", "内边距"], ["gap", "间距"],
  ["border-radius", "圆角"], ["font-size", "字号"], ["color", "文字"], ["background-color", "背景"],
];

export default function ReactDesignView({ themeCss, frame, element, onInsertIntoChat, workspaceId, paused, onChange }: {
  frame: Frame;
  themeCss: string;
  workspaceId: string | null;
  paused: boolean;
  onChange: (next: Frame) => void;
  element: React.RefObject<CanvasElement | undefined>;
  onInsertIntoChat: (payload: { text: string }) => void;
}) {
  const preview = frame.react!;
  // CSS-only rebuilds and drafts travel over the channel to preserve live state.
  const doc = useMemo(() => ({ ...preview, edits: undefined }), [preview.bundle.js, preview.props, preview.theme, preview.centered]);
  const documentId = useMemo(() => crypto.randomUUID(), [doc, frame.route]);
  const srcDoc = useMemo(() => {
    const route = frame.route ? prototypeScript({ ...frame, links: [] }) : "";
    return reactDocument(doc, inspector, route);
  }, [doc, frame.route]);
  const styles = preview.bundle.styles + "\n" + themeCss;
  useLayoutEffect(() => { port.current?.postMessage({ type: "styles", css: styles }); }, [styles]);
  const css = draftCss(preview.edits);
  useLayoutEffect(() => { port.current?.postMessage({ type: "draft", css }); }, [css]);
  const port = useRef<MessagePort | null>(null);
  const [layers, setLayers] = useState<ReactLayer[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [reset, setReset] = useState(false);
  const [bounds, setBounds] = useState(empty);
  const { selection } = bounds;
  const selected = selection && layers[selection.id];
  const location = selected?.source;
  const row = useRef<HTMLButtonElement>(null);
  const [target, setTarget] = useState<{ id: number; key: string }>();
  const choices = useMemo(() => {
    try { return location ? targets(preview, location) : []; } catch { return []; }
  }, [preview.bundle, location]);
  const same = (item: { file: string; line: number; column: number }) => !!location &&
    item.file === location.file && item.line === location.line && item.column === location.column;
  const current = preview.edits?.find(same);
  const choice = choices.find((item) => item.key === (target?.id === selected?.instance ? target?.key : current?.target)) ?? choices[0];
  function editReact(changes: Record<string, unknown>, key = choice?.key) {
    if (!choice || !location) throw Error("请先重新构建，确认元素可定位");
    const styles = { ...current?.styles };
    for (const [prop, value] of Object.entries(changes)) {
      if (!properties.includes(prop as Property) || typeof value !== "string" || value.length > 512 ||
        /[;{}<>]/.test(value) || (value && !CSS.supports(prop, value))) throw Error("不支持的 CSS 属性或值 " + prop);
      if (value) styles[prop] = value;
      else delete styles[prop];
    }
    const edits = (preview.edits ?? []).filter((item) => !same(item));
    const { file, line, column } = location;
    if (Object.keys(styles).length) edits.push({ file, line, column, styles, target: key });
    return { ...preview, edits };
  }
  function style(changes: Record<string, string>, key?: string) {
    try {
      const react = editReact(changes, key);
      setError("");
      onChange({ ...frame, react });
    } catch (reason) { setError(String(reason)); }
  }
  const [watched, setWatched] = useState<ReactBundle>();
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState("");
  const watching = watched === preview.bundle && !preview.edits?.length;
  const commit = useRef(onChange);
  useLayoutEffect(() => { commit.current = onChange; });
  useLayoutEffect(() => {
    // Undo, manual rebuild or switching sources must never restart a watcher.
    if (!watching) setWatched(undefined);
    setBuilding(false);
    if (!watching || paused || !workspaceId) return;
    let stopped = false;
    let timer: number;
    async function check() {
      try {
        const changed = await invoke<boolean>("react_preview_changed", {
          workspaceId, sources: preview.bundle.sources,
        });
        if (stopped) return;
        if (!changed) {
          timer = window.setTimeout(check, 1800);
          return;
        }
        setBuilding(true);
        const bundle = await invoke<ReactBundle>("build_react_preview", { workspaceId, source: preview.source });
        if (stopped) return;
        setWatched(bundle);
        commit.current({ ...frame, react: { ...preview, bundle } });
      } catch (reason) {
        if (stopped) return;
        setWatched(undefined);
        setError("自动刷新已暂停，保留上次预览。" + String(reason));
      }
    }
    timer = window.setTimeout(check, 600);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [workspaceId, frame, preview, watching, paused]);

  useLayoutEffect(() => {
    if (selection) setReset(true);
    setLayers([]);
    setBounds(empty);
    setTruncated(false);
    return () => {
      port.current?.close();
      port.current = null;
    };
  }, [documentId]);

  useLayoutEffect(() => {
    if (!selected || !selection) return;
    element.current = {
      info: { ...selected, id: selected.instance, kind: "react", documentId, readOnly: !choice, computed: selection.computed },
      editReact: choice ? editReact : undefined,
    };
    return () => { element.current = undefined; };
  });

  useEffect(() => { row.current?.scrollIntoView({ block: "nearest" }); }, [selected?.instance]);

  function connect(target: Window | null) {
    port.current?.close();
    setLayers([]);
    setBounds(empty);
    if (!target) return;
    const { port1, port2 } = new MessageChannel();
    port.current = port1;
    let count = 0;
    port1.onmessage = ({ data }) => {
      if (port.current !== port1) return;
      if (data?.type === "layers") {
        const next = readReactLayers(data.layers, preview.bundle.sources);
        count = next?.length ?? 0;
        setBounds(empty);
        setLayers(next ?? []);
        setTruncated(data.truncated === true);
      } else {
        const next = readBounds(data, count);
        if (next?.selection) setReset(false);
        if (next) setBounds(next);
      }
    };
    // No original files or native capabilities enter the iframe.
    target.postMessage({ type: "inspect", properties }, "*", [port2]);
    port1.postMessage({ type: "styles", css: styles });
    port1.postMessage({ type: "draft", css });
  }

  function quote() {
    if (!selected) return;
    const where = location
      ? `${location.file} 第 ${location.line} 行第 ${location.column} 列，当前是同一处 JSX 的第 ${location.occurrence}/${location.count} 个实例`
      : "未定位到 JSX";
    onInsertIntoChat({ text: `我选中了 React 画板中的 <${selected.tag}>「${selected.label}」，${where}。请用 canvas_list 核对选区。可编辑时用 element_update 和 documentId 调整样式草稿，共用 JSX 会影响所有实例。\n${chatPrompt(frame)}` });
  }

  return (
    <div className="canvas-design min-h-0 flex-1">
      <div className="canvas-design-layout">
        <DesignSurface frame={frame} documentId={documentId} srcDoc={srcDoc} bounds={bounds} connect={connect}
          notice={error} onDismiss={() => setError("")}
          actions={workspaceId && !preview.edits?.length && (
            <button type="button" className="canvas-action gap-1 px-2 text-xs aria-pressed:bg-blue-500/10 aria-pressed:text-blue-600"
              aria-pressed={watching} title="仅在设计期间检测项目源文件变化并运行 Vite 重新构建。只用于可信项目。"
              onClick={() => { setError(""); setWatched(watching ? undefined : preview.bundle); }}>
              <RefreshCwIcon className={building ? "animate-spin" : undefined} />
              {building ? "构建中" : "自动刷新"}
            </button>
          )} />
        <div className="canvas-design-tools">
          <div className="flex min-h-0 min-w-0 flex-col">
            <h3 className="px-3 py-2 font-medium">图层 · {layers.length}{truncated ? "+" : ""}</h3>
            <div className="min-h-0 flex-1 overflow-auto px-1.5 pb-2">
              {layers.map((layer) => (
                <button type="button" key={layer.instance} ref={selected === layer ? row : null}
                  className={cn("flex h-7 w-full cursor-pointer items-center gap-2 rounded-md pr-2 text-left",
                    selected === layer ? "bg-blue-500/15 text-blue-600 dark:text-blue-300" : "hover:bg-oreo-hover")}
                  style={{ paddingLeft: Math.min(layer.depth, 7) * 10 + 6 }}
                  aria-pressed={selected === layer}
                  onClick={() => port.current?.postMessage({ type: "select", instance: layer.instance })}>
                  <span className="shrink-0 font-mono text-[11px]">{layer.tag}</span>
                  <span className="truncate">{layer.label}</span>
                  {layer.source && layer.source.count > 1 && (
                    <span className="ml-auto text-[11px] tabular-nums">{layer.source.occurrence}/{layer.source.count}</span>
                  )}
                </button>
              ))}
            </div>
          </div>
          <div className="min-h-0 overflow-auto p-3 leading-5">
            {selected && selection ? (
              <>
                <div className="flex items-center gap-2">
                  <strong className="truncate font-mono font-medium">{selected.tag}</strong>
                  <span className="shrink-0 tabular-nums text-oreo-secondary">{Math.round(selection.width)} × {Math.round(selection.height)}</span>
                  <button type="button" className="canvas-action ml-auto" aria-label="引用选中元素到对话" title="引用选中元素到对话" onClick={quote}>
                    <MessageSquarePlusIcon />
                  </button>
                </div>
                {location ? (
                  <div className="mb-3 rounded-lg bg-oreo-subtle px-2 py-1.5">
                    <p className="break-all font-mono text-[11px]">{location.file}:{location.line}:{location.column}</p>
                    {location.count > 1 && <p className="text-oreo-secondary">共用 JSX · 实例 {location.occurrence} / {location.count}</p>}
                  </div>
                ) : <p className="mb-2 text-oreo-secondary">未找到 JSX 位置。旧画板可在 Props 中重新构建。</p>}
                {choice ? (
                  <div key={documentId + selected.instance}>
                    <label className="mb-3 grid gap-1 text-oreo-secondary">同步位置
                      <select className="h-7 min-w-0 rounded-md bg-oreo-subtle px-1 text-foreground" value={choice.key}
                        onChange={(event) => {
                          const key = event.target.value;
                          setTarget({ id: selected.instance, key });
                          if (current) style({}, key);
                        }}>
                        {choices.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
                      </select>
                    </label>
                    {choice.key !== "jsx" && <p className="mb-2 text-oreo-secondary">草稿仅预览当前 JSX，写回共享样式会影响其他引用。</p>}
                    <div className="grid grid-cols-2 gap-2">
                      {properties.map((key) => <PropertyField key={key} name={key} value={selection.computed[key]}
                        inline={current?.styles[key]} onChange={(value) => style({ [key]: value })} />)}
                    </div>
                  </div>
                ) : (
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5">
                    {fields.map(([key, label]) => (
                      <div key={key} className="contents"><dt>{label}</dt><dd className="break-all text-right">{selection.computed[key] || "—"}</dd></div>
                    ))}
                  </dl>
                )}
              </>
            ) : (
              <p className="text-oreo-secondary">{reset ? "画板已更新，请重新选择图层。" : "点击元素或选择图层，查看 JSX 位置和计算样式。通过 Props 调整组件。"}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
