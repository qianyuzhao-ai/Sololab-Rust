import type { AvailableCommandInfo } from "@sololab/shared-types";

const common = new Map([
  ["compact", "压缩上下文"],
  ["compress", "压缩上下文"],
  ["skills", "列出可用技能"],
  ["status", "查看会话状态"],
  ["session", "查看会话统计"],
  ["review", "审查代码"],
  ["plan", "规划任务"],
  ["autocompact", "设置自动压缩"],
]);

export function slashGroups(commands: AvailableCommandInfo[], query: string) {
  const needle = query.trim().toLowerCase();
  const seen = new Set<string>();
  const matches = commands.flatMap(({ name, description, inputHint }) => {
    name = name.trim().replace(/^\//, "");
    if (!name || seen.has(name)) return [];
    seen.add(name);
    const key = name.toLowerCase();
    const skill = /^(\$|skill:)/i.test(name);
    const bare = key.replace(/^(\$|skill:)/, "");
    const alias = common.get(key);
    const group = skill ? "Skills" : alias ? "常用命令" : "CLI 命令";
    const keywords = [alias, description, inputHint, skill && "skill 技能"].filter(Boolean).join(" ");
    const rank = !needle ? 0
      : key === needle ? 0
      : bare === needle ? 1
      : key.startsWith(needle) || bare.startsWith(needle) ? 2
      : key.includes(needle) ? 3
      : keywords.toLowerCase().includes(needle) ? 4 : -1;
    if (rank < 0) return [];
    const label = name.startsWith("$") ? name : "/" + name;
    return [{
      group, rank, skill, key: label, label,
      detail: alias || inputHint || description,
      title: [label, alias, description, inputHint].filter(Boolean).join("\n"),
      priority: key === "compact" || key === "compress" ? 0 : 1,
    }];
  });
  matches.sort((a, b) => a.rank - b.rank || a.priority - b.priority);
  return ["常用命令", "Skills", "CLI 命令"]
    .map((label, i) => ({
      id: "prompt-command-" + i, label,
      items: matches.filter(item => item.group === label),
    }))
    .filter(group => group.items.length)
    .sort((a, b) => a.items[0].rank - b.items[0].rank);
}
