// Bindings use physical codes so Option-modified letters and IMEs match Carbon.
export const shortcuts = {
  screenshot: ["截屏", "开始截屏", "Control+Alt+KeyA"],
  dictate: ["语音输入", "开始或结束全局听写", "Control+Alt+KeyD"],
  cancelVoice: ["语音输入", "取消听写", "Escape"],
  toggleSidebar: ["侧栏", "切换左侧栏", "Mod+BracketLeft"],
  toggleInspector: ["侧栏", "切换右侧栏", "Mod+BracketRight"],
  captureNote: ["笔记", "快速捕获到今日笔记", "Mod+Shift+KeyJ"],
  send: ["消息编辑", "发送消息", "Enter"],
  sendAlternate: ["消息编辑", "回复中切换发送方式（打断 / 排队）", "Mod+Enter"],
  newline: ["消息编辑", "插入换行", "Shift+Enter"],
  collapse: ["消息编辑", "收起编辑器或候选列表", "Escape"],
  up: ["消息编辑", "上一条候选项", "ArrowUp"],
  down: ["消息编辑", "下一条候选项", "ArrowDown"],
  choose: ["消息编辑", "选中候选项", "Enter"],
  complete: ["消息编辑", "选中候选项（备用）", "Tab"],
  find: ["查找", "查找消息内容", "Mod+KeyF"],
  next: ["查找", "下一个匹配项", "Enter"],
  previous: ["查找", "上一个匹配项", "Shift+Enter"],
  closeFind: ["查找", "关闭查找或取消引用选择", "Escape"],
  address: ["浏览器", "聚焦地址栏", "Mod+KeyL"],
  visit: ["浏览器", "打开输入的地址", "Enter"],
  revert: ["浏览器", "取消地址编辑", "Escape"],
  left: ["分隔条", "向左移动 8 像素", "ArrowLeft"],
  right: ["分隔条", "向右移动 8 像素", "ArrowRight"],
  fastLeft: ["分隔条", "向左移动 32 像素", "Shift+ArrowLeft"],
  fastRight: ["分隔条", "向右移动 32 像素", "Shift+ArrowRight"],
  min: ["分隔条", "调整到最小宽度", "Home"],
  max: ["分隔条", "调整到最大宽度", "End"],
  resetWidth: ["分隔条", "恢复默认宽度", "Enter"],
  openSetting: ["设置", "打开首个搜索结果", "Enter"],
  hideUsage: ["用量窗口", "隐藏用量窗口", "Escape"],
} as const;

export type Shortcut = keyof typeof shortcuts;
export type Bindings = Partial<Record<Shortcut, string>>;
export const shortcutIds = Object.keys(shortcuts) as Shortcut[];
const storageKey = "sololab.shortcuts.v1";
const labels: Record<string, string> = {
  Control: "⌃", Alt: "⌥", Shift: "⇧", Meta: "⌘", Mod: "⌘/⌃",
  Escape: "Esc", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→",
  Comma: ",", Period: ".", Slash: "/", Minus: "-", Equal: "=", Backquote: "`",
  BracketLeft: "[", BracketRight: "]", Backslash: "\\", Semicolon: ";", Quote: "'",
};

export function formatKeys(combo: string) {
  return combo.split("+").map((part) => labels[part] ?? part.replace(/^(Key|Digit)/, "")).join(" ");
}

type KeyEvent = Pick<KeyboardEvent, "code" | "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">;

export function keyCombo(e: KeyEvent) {
  const key = e.code || (/^[a-z]$/i.test(e.key) ? "Key" + e.key.toUpperCase() : e.key);
  return [e.ctrlKey && "Control", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Meta", key]
    .filter(Boolean).join("+");
}

function read(): Bindings {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
    return Object.fromEntries(shortcutIds.filter(id => typeof raw[id] === "string").map(id => [id, raw[id]]));
  } catch { return {}; }
}

let current = read();
const listeners = new Set<() => void>();
export function subscribeKeys(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const getKeys = () => current;

function publish(keys: Bindings) {
  current = keys;
  listeners.forEach(listener => listener());
}
if (typeof window !== "undefined") {
  window.addEventListener("storage", e => {
    if (!e.key || e.key === storageKey) publish(read());
  });
}

export function saveKeys(keys: Bindings) {
  localStorage.setItem(storageKey, JSON.stringify(keys));
  publish(keys);
}

export function binding(id: Shortcut, keys = current) {
  return keys[id] ?? shortcuts[id][2];
}

function variants(combo: string) {
  if (!combo.startsWith("Mod+")) return [combo];
  const parts = combo.split("+").slice(1);
  const key = parts.pop()!;
  // Keep keyCombo's physical modifier order on both platforms.
  return [[...parts, "Meta", key].join("+"), ["Control", ...parts, key].join("+")];
}

const windowActions: Shortcut[] = ["find", "address", "toggleSidebar", "toggleInspector", "captureNote"];

export function matchesKey(id: Shortcut, event: KeyEvent) {
  return variants(binding(id)).includes(keyCombo(event));
}

export function bindingProblem(id: Shortcut, combo: string, keys = current) {
  const parts = combo.split("+");
  const code = parts.at(-1)!;
  const global = id === "dictate" || id === "cancelVoice" || id === "screenshot";
  const windowWide = windowActions.includes(id);
  if (!/^(Key[A-Z]|Digit[0-9]|F([1-9]|1[0-9]|20)|Space|Enter|Tab|Home|End|Escape|Backspace|Delete|PageUp|PageDown|Arrow(Up|Down|Left|Right)|Comma|Period|Slash|Minus|Equal|Backquote|BracketLeft|BracketRight|Backslash|Semicolon|Quote)$/.test(code))
    return "暂不支持这个按键";
  const needsModifier = global || windowWide ||
    /^(Key|Digit|Space|Backspace|Delete)/.test(code) || code in labels && !/^(Arrow|Escape)/.test(code);
  const modified = parts.some(part => ["Control", "Alt", "Meta", "Mod"].includes(part));
  if (needsModifier && !modified &&
      !/^F\d+$/.test(code) && !(id === "cancelVoice" && combo === "Escape"))
    return "请搭配 ⌘、⌃ 或 ⌥ 使用";
  if (/^Meta\+(Key[QWHMZXCVAS]|Tab|Space|Comma)$/.test(combo))
    return "该组合用于系统或标准编辑操作，请换一组按键";
  for (const other of shortcutIds) {
    if (id === other) continue;
    // Enter accepts a suggestion first, otherwise sends the prompt.
    if ([id, other].every(k => k === "send" || k === "choose")) continue;
    const overlap = shortcuts[id][0] === shortcuts[other][0] ||
      [id, other].some(k => k === "dictate" || k === "screenshot" || windowActions.includes(k));
    if (overlap && variants(combo).some(v => variants(binding(other, keys)).includes(v)))
      return "与「" + shortcuts[other][1] + "」冲突";
  }
}
