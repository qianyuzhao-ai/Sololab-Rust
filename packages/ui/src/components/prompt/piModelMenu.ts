import type { SessionModeInfo, SessionModelInfo } from "@sololab/shared-types";
import type { MenuEntry } from "../../ui/action-menu";

// pi-acp encodes thinking levels as session modes, separate from model IDs.
export function piModelMenu(
  models: SessionModelInfo[],
  modes: SessionModeInfo[],
  currentModelId: string | null | undefined,
  currentModeId: string | null | undefined,
  defaultModel: string | undefined,
  select: (modelId: string, modeId: string) => void,
): MenuEntry[] {
  return models.map(({ name, modelId }) => {
    const active = modelId === currentModelId;
    return {
      label: [
        name,
        active && currentModeId,
        modelId === defaultModel && "默认",
      ].filter(Boolean).join(" · "),
      children: modes.map(({ id, name }) => ({
        label: name.replace(/^Thinking:\s*/i, "") || id,
        checked: active && id === currentModeId,
        action: () => select(modelId, id),
      })),
    };
  });
}
