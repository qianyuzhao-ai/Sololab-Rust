import type { SessionModelInfo } from "@sololab/shared-types";

const efforts = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
const orchestratorLabels = new Map([
  ["Neon", "Gemini 4 Neon"],
  ["Carbon", "Gemini 4 Carbon"],
  ["Argon", "Claude Opus 5.5"],
]);

type Choice = { model: SessionModelInfo; label: string };
type Group = {
  name: string;
  choices: Choice[];
  active: boolean;
  detail?: string;
};

export function groupAgyModels(
  models: SessionModelInfo[],
  currentId?: string | null,
  defaultId?: string,
): Group[] {
  const groups = new Map<string, Group>();
  for (const model of models) {
    const match = model.name.match(/^(.+?)\s+\(([^()]+)\)$/);
    // Orchestrator suffixes identify models, not reasoning levels.
    const grouped =
      match &&
      (match[1] === "Orchestrator" || efforts.includes(match[2].toLowerCase()));
    const name = grouped ? match[1] : model.name;
    const suffix = grouped ? match[2] : "";
    const label =
      name === "Orchestrator"
        ? (orchestratorLabels.get(suffix) ?? suffix)
        : suffix;
    const group = groups.get(name) ?? { name, choices: [], active: false };
    group.choices.push({ model, label });
    groups.set(name, group);
  }
  for (const group of groups.values()) {
    const { choices } = group;
    const active = choices.find((c) => c.model.modelId === currentId);
    group.active = !!active;
    group.detail = (
      active ??
      choices.find((c) => c.model.modelId === defaultId) ??
      choices.find((c) => c.label.toLowerCase() === "medium") ??
      choices[0]
    ).label;
    if (group.name !== "Orchestrator") {
      choices.sort(
        (a, b) =>
          efforts.indexOf(a.label.toLowerCase()) -
          efforts.indexOf(b.label.toLowerCase()),
      );
    }
  }
  return [...groups.values()];
}
