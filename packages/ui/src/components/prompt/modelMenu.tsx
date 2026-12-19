import { piModelMenu } from "./piModelMenu";
import type { SessionModelInfo, SessionModeInfo } from "@sololab/shared-types";
import { Check } from "lucide-react";
import { groupAgyModels } from "./agyModelMenu";
import { codexModelMenu } from "./codexModelMenu";
import type { MenuEntry } from "../../ui/action-menu";
import { Badge } from "../../ui/badge";

interface ModelMenuOptions {
  providerKey: string;
  models: SessionModelInfo[];
  currentModelId?: string | null;
  defaultModel?: string;
  modes?: SessionModeInfo[];
  currentModeId?: string | null;
  onSelectModel: (id: string, modeId?: string) => void;
}

export function buildModelMenu({
  providerKey: pKey,
  models,
  currentModelId,
  defaultModel,
  modes,
  currentModeId,
  onSelectModel,
}: ModelMenuOptions) {
  const activeModel = models.find((m) => m.modelId === currentModelId);
  function modelItem(
    m: SessionModelInfo,
    label: string,
  ): NonNullable<MenuEntry> {
    return {
      label: [label, defaultModel === m.modelId && "默认", m.badge]
        .filter(Boolean)
        .join(" · "),
      title: m.description ?? m.name,
      checked: m.modelId === activeModel?.modelId,
      action: () => onSelectModel(m.modelId),
      content: (
        <>
          <span className="truncate">{label}</span>
          {defaultModel === m.modelId && (
            <span className="ml-auto text-caption text-content-tertiary">默认</span>
          )}
          {m.badge && <Badge variant="blue">{m.badge}</Badge>}
        </>
      ),
    };
  }
  let modelLabel = activeModel?.name ?? currentModelId ?? "默认模型";
  let modelItems: MenuEntry[];
  if (pKey === "pi" && modes?.length) {
    modelItems = piModelMenu(
      models,
      modes,
      currentModelId,
      currentModeId,
      defaultModel,
      onSelectModel,
    );
    if (currentModeId) modelLabel += ` (${currentModeId})`;
  } else if (pKey === "agy") {
    const groups = groupAgyModels(models, currentModelId, defaultModel);
    const selected = groups.find((group) => group.active);
    if (selected?.detail) modelLabel = `${selected.name} ${selected.detail}`;
    modelItems = groups.map(({ name, choices, active, detail }) => {
      if (choices.length === 1 && !detail)
        return modelItem(choices[0].model, name);
      return {
        label: [active && "✓", name, detail].filter(Boolean).join(" "),
        content: (
          <>
            <span className="shrink-0">{name}</span>
            <span className="truncate text-content-secondary">{detail}</span>
            {active && <Check className="size-3.5 shrink-0 text-content-primary" />}
          </>
        ),
        children: choices.map(({ model, label }) =>
          modelItem(model, label || "默认"),
        ),
      };
    });
  } else if (pKey === "codex") {
    modelItems = codexModelMenu(models, currentModelId, modelItem);
  } else {
    modelItems = models.map((m) => modelItem(m, m.name));
  }
  return { modelItems, modelLabel, activeModel };
}
