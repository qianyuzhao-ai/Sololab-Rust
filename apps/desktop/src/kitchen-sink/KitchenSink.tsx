import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AppWindow, Boxes, Moon, Monitor, Palette, Shapes, Sun, Timer, Type, Waypoints } from "lucide-react";
import type { ThemePreference } from "@sololab/shared-types";
import { NativeSelect, NavigationItem, SegmentedControl } from "@sololab/ui";
import { applyDocumentTheme } from "../theme";
import { ReadoutContext } from "./readouts";
import { Colors } from "./Colors";
import { Typography } from "./Typography";
import { Shape } from "./Shape";
import { Motion } from "./Motion";
import { Icons } from "./Icons";
import { Components } from "./Components";
import { Together } from "./Together";

const sections = [
  ["color", "色彩", Palette, Colors],
  ["type", "字体", Type, Typography],
  ["shape", "形状与间距", Shapes, Shape],
  ["motion", "动效", Timer, Motion],
  ["icons", "图标", Waypoints, Icons],
  ["components", "组件", Boxes, Components],
  ["together", "外观设置", AppWindow, Together],
] as const;

const themes = [
  ["system", <><Monitor className="size-icon-sm" />系统</>],
  ["light", <><Sun className="size-icon-sm" />浅色</>],
  ["dark", <><Moon className="size-icon-sm" />深色</>],
] as const;

function initialTheme(): ThemePreference {
  const saved = document.documentElement.dataset.theme;
  return saved === "dark" || saved === "light" ? saved : "system";
}

export function KitchenSink() {
  const main = useRef<HTMLElement>(null);
  const [active, setActive] = useState<string>(sections[0][0]);
  const [theme, setTheme] = useState(initialTheme);
  const [revision, setRevision] = useState(0);
  const jump = (id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    target.scrollIntoView({ block: "start" });
    history.replaceState(null, "", `#${id}`);
    setActive(id);
  };

  useLayoutEffect(() => {
    const system = matchMedia("(prefers-color-scheme: dark)");
    const update = () => {
      applyDocumentTheme(theme);
      setRevision((value) => value + 1);
    };
    update();
    system.addEventListener("change", update);
    return () => system.removeEventListener("change", update);
  }, [theme]);

  useEffect(() => {
    document.title = "设计系统 · SoloLab";
    const area = main.current!;
    const anchors = sections.map(([id]) => document.getElementById(id)!);
    function sync() {
      const top = area.getBoundingClientRect().top;
      const current = anchors.filter((el) => el.getBoundingClientRect().top <= top + 1).at(-1);
      setActive(area.scrollTop + area.clientHeight >= area.scrollHeight - 1
        ? anchors.at(-1)!.id : current?.id ?? anchors[0].id);
    }
    const refresh = () => setRevision((value) => value + 1);
    const observer = new ResizeObserver(refresh);
    observer.observe(area);
    let mounted = true;
    void document.fonts.ready.then(() => {
      if (!mounted) return;
      refresh();
      jump(location.hash.slice(1));
    });
    document.fonts.addEventListener("loadingdone", refresh);
    area.addEventListener("scroll", sync, { passive: true });
    return () => {
      mounted = false;
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", refresh);
      area.removeEventListener("scroll", sync);
    };
  }, []);

  return (
    <div className="flex h-full flex-col">
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line-subtle px-4 py-3 sm:px-6">
        <h1 className="flex items-center gap-3 text-heading">
          <span className="hidden sm:block">SoloLab</span>
          <span className="hidden h-4 border-l border-line sm:block" />
          设计系统
        </h1>
        <SegmentedControl label="预览外观" size="sm" options={themes} value={theme} onValueChange={setTheme} />
      </header>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <nav aria-label="预览章节" className="shrink-0 border-b border-line-subtle bg-surface-panel px-4 py-2 md:w-48 md:space-y-1 md:border-r md:border-b-0 md:px-3 md:py-5">
          <div className="md:hidden">
            <NativeSelect aria-label="跳转到章节" fieldSize="sm" value={active} onChange={(event) => jump(event.target.value)} className="w-full">
              {sections.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
            </NativeSelect>
          </div>
          <div className="hidden space-y-1 md:block">
            {sections.map(([id, title, Icon]) => (
              <NavigationItem key={id} aria-current={active === id ? "page" : undefined} onClick={() => jump(id)}>
                <Icon aria-hidden="true" />{title}
              </NavigationItem>
            ))}
          </div>
        </nav>
        <main ref={main} className="min-w-0 flex-1 overflow-y-auto" aria-label="设计系统预览">
          <ReadoutContext.Provider value={revision}>
            <div className="mx-auto max-w-6xl divide-y divide-line-subtle px-4 sm:px-8 lg:px-10">
              {sections.map(([id, title, , Panel]) => (
                <section key={id} id={id} aria-labelledby={id + "-title"} className="py-7 sm:py-9">
                  <h2 id={id + "-title"} className="mb-5 text-title">{title}</h2>
                  <Panel theme={theme} setTheme={setTheme} />
                </section>
              ))}
            </div>
          </ReadoutContext.Provider>
        </main>
      </div>
    </div>
  );
}
