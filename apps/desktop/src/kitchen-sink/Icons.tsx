import { Fragment } from "react";
import data, { glyphs } from "virtual:sololab-design";
import { useReadout } from "./readouts";

function IconSample({ name, size }: { name: string; size: string }) {
  const Icon = glyphs[name];
  const [ref, width] = useReadout<SVGSVGElement>((el) => getComputedStyle(el).width);
  return (
    <div className="flex min-w-0 flex-col items-center gap-1 border-r border-b border-line-subtle p-2 text-center">
      <div className="flex h-control-lg items-center"><Icon ref={ref} style={{ width: size, height: size }} aria-hidden="true" /></div>
      <div className="max-w-full text-balance wrap-anywhere font-mono text-meta">
        {name.split(/(?=[A-Z])/).map((word, index) => <Fragment key={index}>{index > 0 && <wbr />}{word}</Fragment>)}
      </div>
      <div className="font-mono text-micro text-content-secondary">{width}</div>
    </div>
  );
}

export function Icons() {
  return (
    <>
      <p className="mb-4 text-caption text-content-secondary">
        Lucide · {new Set(Object.values(glyphs)).size} 个图标，{Object.keys(data.icons).length} 个导入名。优先采用最常见的显式尺寸，未指定时使用标准图标尺寸。
      </p>
      <div className="grid grid-cols-3 border-t border-l border-line-subtle sm:grid-cols-5 lg:grid-cols-7 xl:grid-cols-9">
        {Object.entries(data.icons).map(([name, size]) => <IconSample key={name} name={name} size={size} />)}
      </div>
    </>
  );
}
