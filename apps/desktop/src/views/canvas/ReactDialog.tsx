import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { LoaderCircleIcon, RotateCwIcon } from "lucide-react";
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Input } from "@sololab/ui";
import { isTauriRuntime, projectContext } from "../../bridge/tauriBridge";
import {
  maxSize, minSize, validateProps, type Frame, type Page, type ReactBundle, type ReactSource,
} from "./model";

const empty: ReactSource = { appDir: "", entry: "", exportName: "default", css: "", provider: "" };

function componentName(entry: string, exportName: string) {
  return exportName === "default" ? entry.split("/").at(-1)?.replace(/\.[^.]+$/, "") : exportName;
}

export function ReactDialog({ frame, workspaceId, onSave, onClose }: {
  frame?: Frame;
  workspaceId: string;
  onSave: (page: Page) => void;
  onClose: () => void;
}) {
  const preview = frame?.react;
  const [source, setSource] = useState(preview?.source ?? empty);
  const [name, setName] = useState(frame?.name ?? "");
  const [size, setSize] = useState({ width: frame?.width ?? 390, height: frame?.height ?? 320 });
  const [theme, setTheme] = useState(preview?.theme ?? (document.documentElement.classList.contains("dark") ? "dark" : "light"));
  const [centered, setCentered] = useState(preview?.centered ?? true);
  const [props, setProps] = useState(JSON.stringify(preview?.props ?? {}, null, 2));
  const [files, setFiles] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const mounted = useRef(false);
  const rebuild = !preview || source !== preview.source;
  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    if (isTauriRuntime()) {
      void projectContext(workspaceId).then(({ files }) => {
        if (cancelled) return;
        setFiles(files);
        const configs = files.filter((path) => /(^|\/)vite\.config\.[cm]?[jt]s$/.test(path));
        const appDir = configs.length === 1 ? configs[0].split("/").slice(0, -1).join("/") : "";
        const prefix = appDir ? appDir + "/" : "";
        const css = ["src/index.css", "src/globals.css", "src/main.css"]
          .map((file) => prefix + file).find((path) => files.includes(path)) ?? "";
        setSource((prev) => prev === empty ? { ...empty, appDir, css } : prev);
      }).catch(() => { /* A non-Git workspace can still use relative paths. */ });
    }
    return () => { cancelled = true; mounted.current = false; };
  }, [workspaceId]);

  async function save(refresh: boolean) {
    if (busy) return;
    setError("");
    try {
      const values: unknown = JSON.parse(props);
      validateProps(values);
      const title = name.trim() || componentName(source.entry, source.exportName);
      if (!title) throw Error("请选择组件文件");
      if ((refresh || rebuild) && preview?.edits?.length) throw Error("请先审查或清除画板上的样式草稿");
      setBusy(true);
      const bundle = preview && !refresh && !rebuild ? preview.bundle :
        await invoke<ReactBundle>("build_react_preview", { workspaceId, source });
      if (mounted.current) onSave({
        name: title, ...size, html: "", react: { source, props: values, theme, centered, bundle, edits: preview?.edits },
      });
    } catch (reason) {
      if (mounted.current) {
        setBusy(false);
        setError(reason instanceof SyntaxError ? "Props 的 JSON 格式有误，请检查引号和逗号。" : String(reason));
      }
    }
  }

  function field(key: keyof ReactSource, label: string, placeholder: string, choices?: string[]) {
    return (
      <label className="grid min-w-0 gap-1.5">
        {label}
        <Input value={source[key]} required={key === "entry" || key === "exportName"} autoComplete="off"
          placeholder={placeholder} list={choices ? "react-" + key : undefined}
          onChange={(e) => setSource({ ...source, [key]: e.target.value })} />
        {choices && <datalist id={"react-" + key}>{choices.slice(0, 200).map((item) =>
          <option key={item} value={item} />)}</datalist>}
      </label>
    );
  }
  const components = files.filter((file) => /\.[jt]sx?$/.test(file) && !file.endsWith(".d.ts"));
  const packages = files.filter((file) => file.endsWith("/package.json")).map((file) => file.slice(0, -13));
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] w-[min(640px,92vw)] max-w-none overflow-auto rounded-[18px] bg-oreo-base p-5">
        <div>
          <DialogTitle>{preview ? "编辑 React 画板" : "导入 React 组件"}</DialogTitle>
          <DialogDescription className="mt-2 text-xs leading-5">
            路径相对于项目根目录。构建会运行项目已安装的 Vite 和构建依赖，请只使用可信项目。
          </DialogDescription>
        </div>
        <form className="mt-4" onSubmit={(event) => {
          event.preventDefault();
          void save(false);
        }}>
          <fieldset disabled={busy} className="grid min-w-0 gap-3 text-xs">
            <div className="grid grid-cols-[minmax(0,1fr)_9rem] gap-3">
              {field("entry", "组件文件", "src/components/Button.tsx", components.filter((file) => file.includes(source.entry)))}
              {field("exportName", "导出名", "default 或 Button")}
            </div>
            <div className="grid grid-cols-2 gap-3">
              {field("appDir", "应用目录", "留空使用项目根目录", packages)}
              {field("css", "全局样式", "可选 · src/index.css", files.filter((file) => file.endsWith(".css")))}
            </div>
            {field("provider", "Provider 文件", "可选 · 使用默认导出包裹组件", components.filter((file) => file.includes(source.provider)))}
            <div className="grid grid-cols-[minmax(0,1fr)_5rem_5rem] gap-3">
              <label className="grid min-w-0 gap-1.5">画板名称
                <Input value={name} placeholder={componentName(source.entry, source.exportName) || "使用组件名"}
                  onChange={(event) => setName(event.target.value)} maxLength={120} />
              </label>
              {(["width", "height"] as const).map((key) => (
                <label key={key} className="grid min-w-0 gap-1.5">
                  {key === "width" ? "宽度" : "高度"}
                  <Input type="number" required min={minSize} max={maxSize} value={size[key] || ""}
                    onChange={(e) => setSize({ ...size, [key]: Number(e.target.value) })} />
                </label>
              ))}
            </div>
            <div className="flex items-center justify-between">
              <label className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" checked={centered} onChange={(event) => setCentered(event.target.checked)} />
                居中显示组件
              </label>
              <div className="flex rounded-lg bg-oreo-subtle p-0.5">
                {(["light", "dark"] as const).map((mode) => (
                  <button type="button" key={mode} aria-pressed={theme === mode}
                    className="h-6 cursor-pointer rounded-md px-3 text-oreo-secondary aria-pressed:bg-oreo-elevated aria-pressed:text-foreground aria-pressed:shadow-sm"
                    onClick={() => setTheme(mode)}>{mode === "light" ? "浅色" : "深色"}</button>
                ))}
              </div>
            </div>
            <label htmlFor="react-props" className="-mb-1.5">Props · JSON</label>
            <textarea id="react-props" required spellCheck={false} value={props} onChange={(e) => setProps(e.target.value)}
              className="h-28 resize-y rounded-lg border border-oreo-border bg-oreo-subtle p-3 font-mono text-xs leading-5 outline-none focus:border-oreo-border-focus" />
            {error && <p role="alert" className="max-h-28 overflow-auto whitespace-pre-wrap break-all text-destructive">{error}</p>}
            <div className="flex items-center justify-end gap-2">
              {!rebuild && <Button className="mr-auto" type="button" size="sm" variant="outline"
                onClick={(event) => { if (event.currentTarget.form?.reportValidity()) void save(true); }}>
                <RotateCwIcon />重新构建
              </Button>}
              <Button type="button" variant="ghost" size="sm" onClick={onClose}>取消</Button>
              <Button type="submit" size="sm">
                {busy ? <><LoaderCircleIcon className="animate-spin" />正在构建</> : rebuild ? "构建并预览" : "保存"}
              </Button>
            </div>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}
