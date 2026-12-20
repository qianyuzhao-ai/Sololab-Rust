import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createRoot } from "react-dom/client";
import { Badge, Button, Input, SegmentedControl } from "@sololab/ui";
import { invoke } from "@tauri-apps/api/core";
import { Columns2, MousePointerClick, RotateCcw } from "lucide-react";
import { usePaneWidth } from "../../../src/views/usePaneWidth";
import "./lab.css";

const projects = [["a", "项目 A"], ["b", "项目 B"]] as const;
type Project = typeof projects[number][0];

// The WKWebView publishes the placeholder's geometry only. Chromium paints
// into a sibling NSView and receives its own mouse, keyboard and IME events.
function Host() {
  const [project, setProject] = useState<Project>("a");
  const [size, setSize] = useState("");
  const [available, setAvailable] = useState(innerWidth - 310);
  const [failure, setFailure] = useState("");
  const { width, handle } = usePaneWidth("right", available);
  const slot = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    function sync() {
      setAvailable(innerWidth - 310);
      const { x, bottom, width, height } = slot.current!.getBoundingClientRect();
      setSize(Math.round(width) + " × " + Math.round(height));
      void invoke("layout", { project, x, bottom: innerHeight - bottom, width, height }).catch(e => setFailure(String(e)));
    }
    const observer = new ResizeObserver(sync);
    observer.observe(slot.current!);
    window.addEventListener("resize", sync);
    sync();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, [project]);

  return (
    <main className="flex h-full">
      <section className="flex min-w-0 flex-1 flex-col gap-6 overflow-auto bg-surface-panel p-6">
        <header className="flex items-center gap-2">
          <Columns2 className="size-4" />
          <h1 className="text-heading font-semibold">浏览器联调</h1>
          <Badge size="sm">Tauri</Badge>
        </header>
        <SegmentedControl label="预览项目" options={projects} value={project} onValueChange={setProject} />
        <div className="space-y-2 text-body">
          <h2 className="font-medium">检查两个页面的独立状态</h2>
          <p className="text-content-secondary">在右侧输入中文或点击计数按钮。切换项目后再返回，检查输入、计数和滚动位置。</p>
        </div>
        <div className="space-y-2">
          <label htmlFor="host-input" className="font-medium">工作台输入框</label>
          <Input id="host-input" placeholder="在左右两侧切换键盘焦点" />
        </div>
        {failure && <p role="alert">{failure}</p>}
        <p className="mt-auto text-caption text-content-secondary">拖动分隔线调整预览宽度，双击恢复默认宽度。</p>
      </section>
      <aside className="relative flex w-(--inspector-width) flex-col border-l border-line-subtle"
        style={{ "--inspector-width": width + "px" } as CSSProperties}>
        {handle}
        <header className="flex h-11 shrink-0 items-center justify-between border-b border-line-subtle px-4 text-caption">
          <span>Chromium · 项目 {project.toUpperCase()}</span>
          <span className="font-mono text-content-secondary">{size}</span>
        </header>
        <div id="viewport" ref={slot} className="min-h-0 flex-1" />
      </aside>
    </main>
  );
}

function Fixture({ project }: { project: string }) {
  const [count, setCount] = useState(0);
  // The native-only probe reads this title after React has committed the form.
  useLayoutEffect(() => {
    document.title = "项目 " + project;
  }, [project]);

  return (
    <main className="h-full overflow-auto p-6" id="scroll">
      <div className="flex items-center gap-2">
        <Badge variant={project === "A" ? "mint" : "blue"}>项目 {project}</Badge>
        <span className="text-caption text-content-secondary">本地测试页</span>
      </div>
      <h1 className="mt-5 text-title font-semibold">交互测试 {project}</h1>
      <p className="selectable mt-2 text-body text-content-secondary" id="sample">在这里拖动鼠标选择文字</p>
      <div className="my-6 space-y-2">
        <label htmlFor="entry" className="font-medium">项目 {project} 输入框</label>
        <Input id="entry" placeholder="输入中文或英文" autoComplete="off" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button id="bump" onClick={() => setCount(value => value + 1)}>
          <MousePointerClick className="size-4" />计数 {project}
        </Button>
        <Button variant="outline" onClick={() => setCount(0)}><RotateCcw className="size-4" />重置</Button>
        <output id="count" className="ml-auto font-mono text-title">{count}</output>
      </div>
      <h2 className="mt-8 mb-2 text-caption font-medium text-content-secondary">滚动测试</h2>
      {Array.from({ length: 40 }, (_, i) => (
        <div key={i} className="selectable flex items-center justify-between border-t border-line-subtle py-3">
          <span>项目 {project}</span>
          <span className="font-mono text-content-tertiary">{String(i + 1).padStart(2, "0")}</span>
        </div>
      ))}
    </main>
  );
}

const theme = matchMedia("(prefers-color-scheme: dark)");
const update = () => document.documentElement.classList.toggle("dark", theme.matches);
update();
theme.addEventListener("change", update);
const fixture = location.protocol === "http:";
const project = location.pathname.slice(1).toUpperCase();
createRoot(document.getElementById("root")!).render(fixture ? <Fixture project={project} /> : <Host />);
