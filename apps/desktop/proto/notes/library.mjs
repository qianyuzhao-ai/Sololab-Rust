export function localDay(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(n => String(n).padStart(2, "0")).join("-");
}

export function block(type, content, props = {}) {
  return { id: crypto.randomUUID(), type, content, props, children: [] };
}

export const reference = pageId => ({ type: "noteLink", props: { pageId } });
const text = (value, styles = {}) => ({ type: "text", text: value, styles });
const heading = title => block("heading", title, { level: 2 });
const task = (title, checked = false) => block("checkListItem", title, { checked });

export function newPage(title, parentId = null, tags = []) {
  return { id: crypto.randomUUID(), title, parentId, tags, blocks: [block("paragraph", "")] };
}

export const pageName = page => page.title.trim() || "未命名笔记";

function rootPage(id, title, intro = "") {
  return { ...newPage(title), id, blocks: [block("paragraph", intro)] };
}

// Only the first prototype stored the parent as a display string. Convert in
// memory on load so simply opening an old library never triggers a write.
export function migratePages(pages) {
  if (pages.every(p => "parentId" in p)) return pages;
  const ids = new Map([
    ["学习笔记", "learning"], ["个人", "personal"], ["工作文档", "work"],
    ["Agent 记忆", "memory"], ["每日笔记", "journal"],
  ]);
  const parents = new Map();
  const result = [];
  for (const original of pages) {
    if ("parentId" in original) {
      result.push(original);
      continue;
    }
    const { group, ...page } = original;
    if (group && group !== "我的页面" && !parents.has(group)) {
      const parent = rootPage(ids.get(group) ?? crypto.randomUUID(), group);
      parents.set(group, parent);
      result.push(parent);
    }
    result.push({ ...page, parentId: parents.get(group)?.id ?? null });
  }
  return result;
}

export function pageTree(pages) {
  const byId = new Map(pages.map(p => [p.id, p]));
  const children = Map.groupBy(pages, p => p.parentId);
  function ancestors(id) {
    const path = [];
    const seen = new Set([id]);
    let parent = byId.get(id)?.parentId;
    while (parent != null) {
      if (seen.has(parent) || !byId.has(parent)) throw Error("无效的父页面");
      seen.add(parent);
      const page = byId.get(parent);
      path.push(page);
      parent = page.parentId;
    }
    return path.reverse();
  }
  function canMove(id, parentId) {
    return byId.has(id) && (parentId === null || (byId.has(parentId) && parentId !== id &&
      !ancestors(parentId).some(p => p.id === id)));
  }
  return { byId, childrenOf: id => children.get(id) ?? [], ancestors, canMove };
}

// A duplicate, missing parent or loop would otherwise hide pages from the sidebar.
export function isPageTree(pages) {
  const tree = pageTree(pages);
  if (tree.byId.size !== pages.length || tree.byId.has("tasks") || tree.byId.has("")) return false;
  const reachable = [...tree.childrenOf(null)];
  for (const page of reachable) {
    for (const child of tree.childrenOf(page.id)) reachable.push(child);
  }
  return reachable.length === pages.length;
}

export function daily(date = new Date()) {
  const day = localDay(date);
  return {
    ...newPage(day.replace(/^(\d+)-(\d+)-(\d+)$/, "$1 年 $2 月 $3 日"), "journal"),
    id: day, day,
    blocks: [heading("今日计划"), block("paragraph", ""), heading("随手记录"), block("paragraph", "")],
  };
}

export function addDaily(pages, entry) {
  if (pages.some(p => p.id === entry.id)) return pages;
  const roots = pages.some(p => p.id === "journal") ? [] : [rootPage("journal", "每日笔记")];
  return [...pages, ...roots, entry];
}

export function captureBlock(value, date) {
  const stamp = date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return block("paragraph", [text(stamp + "  ", { bold: true }), text(value.trim())]);
}

export function seed() {
  const reading = {
    ...newPage("如何阅读一个开源项目", "learning", ["编程", "阅读方法"]),
    id: "reading", favorite: true,
    blocks: [
      block("paragraph", "第一次打开一个陌生仓库，我很容易迷失在目录里。这次换个读法，先选一个自己熟悉的操作，跟着它走完一遍。"),
      block("quote", "在 SoloLab 里按下发送键，一条消息会经过哪些地方？"),
      heading("从一条消息出发"),
      block("numberedListItem", [text("找到入口。", { bold: true }), text("搜输入框里的占位文字，定位到 "), text("PromptComposer", { code: true }), text("。")]),
      block("numberedListItem", [text("跟踪数据。", { bold: true }), text("沿着提交回调往下读，记下正文和附件在哪里变成同一个请求。")]),
      block("numberedListItem", [text("验证猜想。", { bold: true }), text("发一条带图片的消息，再对照日志检查自己的理解。")]),
      heading("把问题留给下一次阅读"),
      block("paragraph", [text("读到陌生的概念时，我会先在 "), reference("rust"), text(" 里记下疑问，等主线走通后再回来补。")]),
      task("画出从输入框到桌面宿主的调用路径", true),
      task("找到会话切换后仍能接收消息的原因"),
      task("补一张带附件的请求时序图"),
      heading("复盘"),
      block("paragraph", "这次最有帮助的一步，是在每次跨过模块边界时停下来，用一句话说清楚刚才传递了什么。"),
    ],
  };
  return [
    rootPage("learning", "学习笔记", "最近在学 Rust。每读完一个项目，记下一个值得动手验证的问题。"),
    reading,
    { ...newPage("Rust 学习笔记", "learning", ["Rust", "编程"]), id: "rust", blocks: [
      heading("所有权与借用"),
      block("paragraph", "在一个小程序里比较传值和传引用，观察编译器在哪一步提示所有权已移动。"),
      block("codeBlock", 'fn length(s: &str) -> usize {\n    s.chars().count()\n}', { language: "rust" }),
      task("给示例加上中文输入，用字符数和字节数做对照"),
      block("paragraph", [text("下一次读代码时参考 "), reference("reading"), text("。")]),
    ] },
    rootPage("personal", "个人", "每周五回顾这周的日记，挑一件下周想继续做的事。"),
    { ...newPage("每周复盘", "personal", ["计划"]), id: "review", favorite: true, blocks: [
      heading("本周做得好的事"),
      block("paragraph", [text("整理了 "), reference("reading"), text("，用一个问题把零散的代码阅读记录串了起来。")]),
      heading("下周想试试"),
      task("挑一个新仓库，用半小时验证这套方法"),
      task("留出周五下午整理零散笔记"),
    ] },
    rootPage("work", "工作文档", "这周优先验证笔记的写作体验，再整理协作时遇到的问题。"),
    { ...newPage("笔记系统需求", "work", ["SoloLab", "需求"]), id: "product", blocks: [
      block("paragraph", "在独立空间阅读和写作。需要讨论时，在工作台的对话里用 @ 引用笔记。"),
      heading("验收场景"),
      { ...block("bulletListItem", "快速捕获"), children: [
        task("没有今日笔记时自动创建"),
        task("新内容追加到当天，保留之前的文字"),
      ] },
      { ...block("bulletListItem", "在对话中引用笔记"), children: [
        task("切换布局不丢失光标和历史"),
        task("笔记改名后，Agent 仍能读到原来的页面"),
      ] },
      heading("对照记录"),
      block("table", { type: "tableContent", rows: [{ cells: ["位置", "主要用途"] }, { cells: ["独立空间", "专注写作"] }, { cells: ["右侧栏", "对照原文讨论"] }] }),
    ] },
    rootPage("memory", "Agent 记忆", "我希望不同的 Agent 都能沿用这里的写作习惯。临时要求只在当次对话里生效。"),
    { ...newPage("日常写作偏好", "memory", ["偏好"]), id: "preferences", blocks: [
      block("paragraph", "讨论需求时使用中文。文档中保留代码里的英文名称，方便回到仓库搜索。"),
      block("paragraph", "整理计划时把还没有决定的事项单独列出。"),
    ] },
  ];
}

export function flatten(blocks) {
  return blocks.flatMap(b => [b, ...flatten(b.children ?? [])]);
}

export function plain(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(plain).join("");
  if (value?.rows) return value.rows.map(r => r.cells.map(plain).join(" ")).join(" ");
  return value?.text ?? (value?.content ? plain(value.content) : "");
}

export function references(blocks, id) {
  return flatten(blocks).some(b => Array.isArray(b.content) && b.content.some(v =>
    v.type === "noteLink" && v.props.pageId === id));
}

export function toggleTask(blocks, id) {
  return blocks.map(b => b.id === id
    ? { ...b, props: { ...b.props, checked: !b.props?.checked } }
    : b.children?.length ? { ...b, children: toggleTask(b.children, id) } : b);
}

const headers = { "x-notes-prototype": "1", "Content-Type": "application/json" };
export async function loadLibrary() {
  const res = await fetch("/api/library", { headers });
  if (!res.ok) throw Error("无法打开本机笔记库");
  return res.json();
}

export async function submitMessage(parts, writes) {
  const revision = await writes.savedRevision();
  const response = await fetch("/api/agent/context", {
    method: "POST", headers, body: JSON.stringify({ parts, revision }),
  });
  if (response.status === 404) throw Error("引用的笔记已找不到，请重新选择。");
  if (response.status === 409) throw Error("笔记库已更新，请刷新后重新引用。");
  if (!response.ok) throw Error("未能读取笔记，请重试。");
  return (await response.json()).parts;
}

// Serialize writes. While a save is in flight, keep only the most recent pending snapshot.
export function writer(revision, notify) {
  let pending, sending, timer, stopped = false;
  async function save() {
    let snapshot;
    try {
      while (pending) {
        snapshot = pending;
        pending = null;
        const response = await fetch("/api/library", {
          method: "PUT", headers, body: JSON.stringify({ pages: snapshot, revision }),
        });
        if (!response.ok) throw Error(String(response.status));
        revision = (await response.json()).revision;
      }
      notify("saved");
    } catch (error) {
      stopped = true;
      pending ??= snapshot;
      notify(error.message === "409" ? "conflict" : error.message === "413" ? "large" : "error");
    }
  }
  function flush() {
    clearTimeout(timer);
    if (!sending && pending && !stopped) sending = save().finally(() => { sending = null; });
    return sending;
  }
  return {
    write(pages) {
      pending = pages;
      if (stopped) return;
      notify("pending");
      clearTimeout(timer);
      timer = setTimeout(flush, 180);
    },
    retry() { stopped = false; notify("pending"); flush(); },
    flush,
    dirty: () => !!(pending || sending),
    async savedRevision() {
      await flush();
      if (stopped || pending) throw Error("笔记尚未保存，请保存后重试。");
      return revision;
    },
  };
}
