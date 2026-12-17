const labels = new Map([
  ["read only", "只读"],
  ["workspace access", "工作区读写"],
  ["auto review", "自动审核"],
  ["full access", "完全访问"],
  ["default", "默认权限"],
  ["accept edits", "自动接受编辑"],
  ["auto", "自动审批"],
  ["plan", "计划模式"],
  ["agent", "智能体模式"],
  ["ask", "问答模式"],
  ["bypass permissions", "跳过权限确认"],
]);

// The same mode ID can mean different things across CLIs (e.g. "default").
export function modeLabel(name: string) {
  const key = name.trim().toLowerCase().replace(/[-_\s]+/g, " ");
  return labels.get(key) ?? name;
}
