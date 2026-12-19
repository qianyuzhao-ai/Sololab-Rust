import { design, extra, jobs, useReadout, variable } from "./readouts";

const content: Record<string, string> = {
  micro: "默认模型 · 已连接",
  meta: "最近同步于 2 分钟前",
  caption: "选择右键菜单和下拉菜单的显示方式。",
  ui: "添加并设为默认",
  body: "新消息会等当前回复完成后再发送。使用备用键可以立即打断并发送。你也可以在设置中更改回车键的默认行为。",
  heading: "允许修改这个工作区的文件吗？",
  lead: "本周剩余额度",
  title: "从本机检测到的 CLI 中选择一个，设置新对话使用的模型。",
  display: "今天想聊些什么？",
  metric: "87%",
};

function Sample({ name, family }: { name: string; family: string }) {
  const key = `text-${name}`;
  const type = design.typography[name];
  const [ref, info] = useReadout((element) => {
    const { fontFamily, fontWeight, fontSize, lineHeight } = getComputedStyle(element);
    const loaded = document.fonts.check(`${fontWeight} ${fontSize} ${fontFamily}`, element.innerText);
    return { fontFamily, fontSize, fontWeight, lineHeight, loaded };
  });
  return (
    <div className="grid min-w-0 items-center gap-3 py-4 lg:grid-cols-12" data-font={family} data-font-ready={info?.loaded}>
      <div className="font-mono text-caption text-content-secondary lg:col-span-2" title={jobs[key]}>{key}</div>
      <div
        ref={ref}
        className="max-w-sm text-balance lg:col-span-6"
        style={{
          fontFamily: variable(`font-${family}`),
          fontSize: variable(key),
          lineHeight: variable(`${key}--line-height`),
          fontWeight: type.fontWeight ? variable(`${key}--font-weight`) : undefined,
          letterSpacing: type.letterSpacing ? variable(`${key}--letter-spacing`) : undefined,
        }}
      >
        {family === "mono" ? "pnpm dev:web" : content[name] ?? jobs[key]}
      </div>
      <div className="space-y-1 text-caption text-content-secondary lg:col-span-4">
        <div className="flex flex-wrap gap-x-2" title={info?.fontFamily}>
          <span>{info?.fontFamily.split(",")[0].replaceAll('"', "")}</span>
          {info && !info.loaded && <span className="text-status-error">字体未就绪</span>}
        </div>
        <div className="grid grid-cols-3 font-mono text-meta tabular-nums">
          <span>{info?.fontSize}</span><span>{info?.fontWeight}</span><span>{info?.lineHeight}</span>
        </div>
      </div>
    </div>
  );
}

export function Typography() {
  return (
    <>
      <div className="border-b border-line-subtle pb-3 text-caption text-content-secondary">
        字体栈首选项 · 字号 / 字重 / 行高
      </div>
      <div className="divide-y divide-line-subtle">
        {Object.keys(design.typography).map((name) => <Sample name={name} family="sans" key={name} />)}
        {Object.keys(extra.fonts).filter((family) => family !== "sans").map((family) =>
          <Sample name="caption" family={family} key={family} />,
        )}
      </div>
      <div className="mt-4 flex max-w-sm justify-between gap-3 text-ui">
        <div>Token 用量</div>
        <dl className="grid flex-1 grid-cols-2 gap-y-1 text-right tabular-nums">
          <dt className="text-content-secondary">今日</dt><dd>18,640</dd>
          <dt className="text-content-secondary">本周</dt><dd>187,294</dd>
          <dt className="text-content-secondary">本月</dt><dd>1,221,028</dd>
        </dl>
      </div>
    </>
  );
}
