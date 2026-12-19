import { converter, formatHex, formatHex8, wcagContrast, type Rgb } from "culori";
import { TriangleAlert } from "lucide-react";
import { color, design, extra, jobs, useReadout } from "./readouts";

const rgb = converter("rgb");
const samples: Record<string, string> = {
  "content-primary": "今天想聊些什么？",
  "content-secondary": "新消息会在回复完成后发送。",
  "content-tertiary": "上次更新于 2 分钟前",
  "content-placeholder": "搜索设置…",
  "status-progress": "正在读取模型…",
  "status-success": "已连接到本地 CLI",
  "status-warning": "等待确认文件更改",
  "status-error": "添加失败，请重试。",
  "on-action": "添加并设为默认",
  "on-highlight": "开始录音",
  "content-inverse": "复制到剪贴板",
  "selected-content": "新聊天",
  "content-terminal": "pnpm dev:web",
  "content-terminal-muted": "Sololab-Rust · main",
  "on-overlay": "移除附件",
  "badge-gold": "Max 套餐", "badge-silver": "Pro 套餐", "badge-bronze": "基础套餐",
  "tag-blue": "默认模型", "tag-purple": "推理", "tag-brown": "本地",
  "tag-pink": "图像", "tag-mint": "就绪", "tag-orange": "待配置",
  "content-vibrancy": "所有项目", "content-vibrancy-muted": "最近的会话",
};
const baseSurfaces = ["surface-base", "surface-panel", "surface-raised"];
const pairs = extra.contrast.flatMap(({ text, surfaces }) =>
  surfaces.flatMap((surface) => text.map((ink) => ({ ink, surface }))),
);
const others = pairs.filter(({ surface }) => !baseSurfaces.includes(surface));
const vibrancy = ["content-vibrancy", "content-vibrancy-muted"];
const borders = ["line-subtle", "line", "line-inverse", "focus"];
const covered = new Set([
  ...pairs.flatMap(({ ink, surface }) => [ink, surface]),
  ...vibrancy, ...borders, "surface-vibrancy", "surface-muted", "surface-faint",
]);
const remaining = Object.keys(design.colors.light).filter((key) => !covered.has(key));
const families = new Map<string, string[]>();
for (const key of Object.keys(design.colors.scale)) {
  const family = key.split("-")[0];
  if (!families.has(family)) families.set(family, []);
  families.get(family)!.push(key);
}
const usedSteps = new Set([...Object.values(design.colors.light), ...Object.values(design.colors.dark)]);

function hex(input: string) {
  const c = rgb(input)!;
  return (c.alpha ?? 1) < 1 ? formatHex8(c) : formatHex(c);
}

function composite(ink: Rgb, base: Rgb): Rgb {
  const a = ink.alpha ?? 1;
  return {
    mode: "rgb",
    r: ink.r * a + base.r * (1 - a),
    g: ink.g * a + base.g * (1 - a),
    b: ink.b * a + base.b * (1 - a),
  };
}

function Sample({ ink, surface, compact }: { ink: string; surface: string; compact?: boolean }) {
  const [ref, result] = useReadout((element) => {
    const style = getComputedStyle(element);
    const canvas = rgb(getComputedStyle(document.body).backgroundColor)!;
    const background = composite(rgb(style.backgroundColor)!, canvas);
    const foreground = composite(rgb(style.color)!, background);
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    const ratio = wcagContrast(foreground, background);
    return { ratio, low: ratio < (large ? 3 : 4.5), text: hex(style.color), base: hex(style.backgroundColor) };
  });
  return (
    <div
      ref={ref}
      data-pair={ink + "/" + surface}
      data-contrast={result?.ratio}
      data-failing={result?.low}
      className="grid min-w-0 gap-1 px-3 py-2.5"
      style={{ color: color(ink), backgroundColor: color(surface) }}
      title={`${jobs[ink]} ${result?.text ?? ""}\n${jobs[surface]} ${result?.base ?? ""}`}
    >
      <div className="flex items-center justify-between gap-1.5">
        <span>{samples[ink] ?? jobs[ink]}</span>
        <span className="inline-flex shrink-0 items-center gap-1 font-mono text-caption tabular-nums">
          {result?.low && <TriangleAlert className="size-icon-sm" aria-label="对比度偏低" />}
          {result && result.ratio.toFixed(2) + "∶1"}
        </span>
      </div>
      <div className="break-words font-mono text-meta">{ink}{!compact && " / " + surface}</div>
    </div>
  );
}

function Surface({ name }: { name: string }) {
  const [ref, value] = useReadout((el) => hex(getComputedStyle(el).backgroundColor));
  return (
    <div ref={ref} className="min-w-0" style={{ backgroundColor: color(name) }}>
      <div className="flex justify-between gap-1 border-b border-line-subtle px-3 py-2 font-mono text-caption">
        <span title={jobs[name]}>{name}</span>
        <span className="text-content-secondary">{value}</span>
      </div>
      {pairs.filter(({ surface }) => surface === name).map(({ ink }) =>
        <Sample key={ink} ink={ink} surface={name} compact />,
      )}
      <div className="grid grid-cols-2 gap-x-3 gap-y-2 border-t border-line-subtle p-3">
        {borders.map((key) => (
          <div key={key} title={jobs[key]} className="border-t pt-1 font-mono text-meta text-content-secondary" style={{ borderColor: color(key) }}>
            {key}
          </div>
        ))}
      </div>
    </div>
  );
}

function Swatch({ name }: { name: string }) {
  const [ref, value] = useReadout<HTMLSpanElement>((el) => hex(getComputedStyle(el).backgroundColor));
  const background = name.endsWith("-inverse") ? "action" : name === "terminal-hover" ? "surface-terminal" : "surface-base";
  return (
    <div className="flex min-w-0 items-center gap-2" title={jobs[name]}>
      <span className="size-8 shrink-0" style={{ backgroundColor: color(background) }}>
        <span ref={ref} className="block size-full border border-line-subtle" style={{ backgroundColor: color(name) }} />
      </span>
      <div className="min-w-0 break-words font-mono text-meta">
        {name}
        <div className="text-content-secondary">{value}</div>
      </div>
    </div>
  );
}

function Step({ name }: { name: string }) {
  const [ref, value] = useReadout<HTMLSpanElement>((el) => hex(getComputedStyle(el).backgroundColor));
  const used = usedSteps.has(`{colors.scale.${name}}`);
  return (
    <div className="min-w-9 flex-1" title={`${name} · ${value}${used ? "" : " · 未引用"}`}>
      <span className="block h-6" ref={ref} style={{ backgroundColor: design.colors.scale[name] }} />
      <div className="mt-1 text-center font-mono text-micro text-content-secondary">
        {name.split("-").at(-1)}{!used && "*"}
      </div>
    </div>
  );
}

export function Colors() {
  return (
    <div className="space-y-7">
      <div>
        <h3 className="mb-3 text-ui font-medium">工作区、侧栏与浮层</h3>
        <div className="grid divide-y divide-line-subtle border border-line-subtle lg:grid-cols-3 lg:divide-x lg:divide-y-0">
          {baseSurfaces.map((name) => <Surface key={name} name={name} />)}
        </div>
      </div>
      <div>
        <h3 className="mb-3 text-ui font-medium">表面层次与半透明侧栏</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="border border-line-subtle bg-surface-base p-3 font-mono text-meta">
            surface-base
            <div className="mt-2 bg-surface-raised p-3">
              surface-raised
              <div className="mt-2 bg-surface-muted p-2">surface-muted</div>
              <div className="mt-2 bg-surface-faint p-2">surface-faint</div>
            </div>
          </div>
          <div>
            {vibrancy.map((ink) => <Sample key={ink} ink={ink} surface="surface-vibrancy" />)}
            <p className="mt-2 text-caption text-content-secondary">半透明色叠在工作区底色上，实际效果随 macOS 窗口背后的内容变化。</p>
          </div>
        </div>
      </div>
      <div>
        <h3 className="mb-3 text-ui font-medium">操作、选中、终端与状态</h3>
        <div className="grid gap-px sm:grid-cols-2 xl:grid-cols-3">
          {others.map(({ ink, surface }) => <Sample key={ink + surface} ink={ink} surface={surface} />)}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-5">
          {remaining.map((key) => <Swatch key={key} name={key} />)}
        </div>
      </div>
      <div>
        <h3 className="mb-3 text-ui font-medium">基础色阶 <span className="ml-2 text-caption text-content-secondary">* 两种主题均未引用</span></h3>
        <div className="grid gap-4 lg:grid-cols-2">
          {[...families].map(([name, steps]) => (
            <div key={name} className={name === "ink" ? "lg:col-span-2" : ""}>
              <div className="mb-1 font-mono text-meta">{name}</div>
              <div className="flex flex-wrap gap-px">{steps.map((key) => <Step key={key} name={key} />)}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
