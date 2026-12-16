import type { SessionModelInfo } from "@sololab/shared-types";
import type { MenuEntry } from "../../ui/action-menu";

type Choice = { model: SessionModelInfo; effort?: string };
type Group = {
  name: string;
  family: string;
  version: string;
  choices: Choice[];
};

const versionOrder = new Intl.Collator("en", { numeric: true });

// Codex ACP exposes each effort as a separate model. Only split the display
// name; the original opaque ID is required when selecting the model.
export function codexModelMenu(
  models: SessionModelInfo[],
  currentId: string | null | undefined,
  makeItem: (model: SessionModelInfo, label: string) => NonNullable<MenuEntry>,
): MenuEntry[] {
  const groups = new Map<string, Group>();
  for (const model of models) {
    const match = model.name.match(/^(.+?)\s+\(([a-z][\w-]*)\)$/i);
    const name = match?.[1] ?? model.name;
    let group = groups.get(name);
    if (!group) {
      const version = name.match(/\d+(?:\.\d+)*/)?.[0] ?? "";
      const family = name
        .replace(version, "")
        .toLowerCase()
        .replace(/[\s_-]+/g, " ")
        .trim();
      group = { name, version, family, choices: [] };
      groups.set(name, group);
    }
    group.choices.push({ model, effort: match?.[2] });
  }

  // Keep the CLI order for ties. Prefer one latest release per family,
  // then fill any remaining slots with the newest other releases.
  const ordered = [...groups.values()].sort((a, b) =>
    versionOrder.compare(b.version, a.version),
  );
  const latest = new Map<string, Group>();
  for (const group of ordered) {
    if (!latest.has(group.family)) latest.set(group.family, group);
  }
  const primary = new Set([...latest.values()].slice(0, 4));
  for (const group of ordered) {
    if (primary.size === 4) break;
    primary.add(group);
  }

  function entry({ name, choices }: Group): NonNullable<MenuEntry> {
    if (choices.length === 1 && !choices[0].effort) {
      return makeItem(choices[0].model, name);
    }
    const active = choices.find(({ model }) => model.modelId === currentId);
    return {
      label: active ? `${name} · ${active.effort ?? "默认"}` : name,
      children: choices.map(({ model, effort }) =>
        makeItem(model, effort ?? "默认"),
      ),
    };
  }

  const items: MenuEntry[] = ordered
    .filter((group) => primary.has(group))
    .map(entry);
  const more = ordered.filter((group) => !primary.has(group)).map(entry);
  if (more.length) items.push(null, { label: "更多", children: more });
  return items;
}
