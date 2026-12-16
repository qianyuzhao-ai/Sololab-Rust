import type { SessionModelInfo } from "@sololab/shared-types";
import { Check } from "lucide-react";
import { groupAgyModels } from "./agyModelMenu";
import { codexModelMenu } from "./codexModelMenu";
import type { PromptComposerProps } from "../PromptComposer";
import { ActionMenu, type MenuEntry } from "../../ui/action-menu";
import { Badge } from "../../ui/badge";
import {
  CliBrandLogo,
  providerDisplayName,
  providerKey,
} from "../AgentStatusBadge";
export function ModelSelector({
  provider,
  agents,
  models = [],
  onLoadOptions,
  loadingOptions,
  optionsError,
  defaultModel,
  defaultProvider,
  currentModelId,
  thinkingEffort,
  onSelectProvider,
  onSelectModel,
  onSelectThinkingEffort,
  running,
  disabled,
}: PromptComposerProps) {
  const pKey = providerKey(provider);
  const activeModel = models.find((m) => m.modelId === currentModelId);
  const name =
    agents.find((a) => providerKey(a.provider) === pKey)?.displayName ??
    providerDisplayName(provider);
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
            <span className="ml-auto text-xs text-oreo-tertiary">默认</span>
          )}
          {m.badge && <Badge variant="blue">{m.badge}</Badge>}
        </>
      ),
    };
  }
  let modelLabel = activeModel?.name ?? currentModelId ?? "默认模型";
  let modelItems: MenuEntry[];
  if (pKey === "agy") {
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
            <span className="truncate text-oreo-secondary">{detail}</span>
            {active && <Check className="size-3.5 shrink-0 text-foreground" />}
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
  const separateEffort =
    pKey !== "codex" && pKey !== "agy" && activeModel?.supportsThinkingEffort;
  if (separateEffort) {
    const levels = [
      ["low", "低"],
      ["medium", "中"],
      ["high", "高"],
    ] as const;
    modelItems.push({
      label: "思考强度",
      children: levels.map(([level, label]) => ({
        label,
        checked: thinkingEffort === level,
        action: () => onSelectThinkingEffort(level),
      })),
    });
  }
  return (
    <div className="flex min-w-0 items-center gap-1">
      <ActionMenu
        align="start"
        side="top"
        sideOffset={8}
        className="w-[232px]"
        label="切换 CLI"
        disabled={disabled || running || !agents.length}
        items={agents.map((agent) => {
          const key = providerKey(agent.provider);
          const unavailable = !agent.acpReady || agent.handshakeOk === false;
          const status = unavailable
            ? "未就绪"
            : defaultProvider === key
              ? "默认"
              : "";
          return {
            label: status
              ? `${agent.displayName} · ${status}`
              : agent.displayName,
            checked: key === pKey,
            disabled: unavailable,
            action: () => {
              if (key !== pKey) onSelectProvider(agent.provider);
            },
            content: (
              <>
                <CliBrandLogo provider={agent.provider} size={15} />
                <span className="truncate">{agent.displayName}</span>
                <span className="ml-auto text-xs text-oreo-tertiary">
                  {status}
                </span>
              </>
            ),
          };
        })}
      >
        <button
          aria-label="切换 Coding CLI"
          className="inline-flex h-6 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[6px] transition-colors hover:bg-oreo-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
          title={`当前 CLI: ${providerDisplayName(provider)}`}
          type="button"
        >
          <CliBrandLogo provider={provider} size={15} />
        </button>
      </ActionMenu>
      <ActionMenu
        align="start"
        side="top"
        sideOffset={8}
        className={pKey === "agy" ? "w-80" : "w-[232px]"}
        disabled={disabled || running || (!models.length && !onLoadOptions)}
        label={
          loadingOptions
            ? "正在读取模型…"
            : optionsError ||
              (models.length ? `${name} 模型` : "此 CLI 使用内置默认模型")
        }
        onLoad={onLoadOptions}
        loading={loadingOptions}
        error={optionsError}
        items={modelItems}
      >
        <button
          aria-label="选择模型与思考强度"
          className="-mx-1 inline-flex h-6 min-w-0 cursor-pointer items-center gap-[5px] rounded-[6px] px-1 whitespace-nowrap transition-colors hover:bg-oreo-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
          type="button"
        >
          <span className="truncate font-medium text-foreground">
            {modelLabel}
          </span>
          {separateEffort && (
            <span className="font-normal text-oreo-tertiary capitalize">
              {thinkingEffort}
            </span>
          )}
        </button>
      </ActionMenu>
    </div>
  );
}
export function ModeSelector({
  modes = [],
  currentModeId,
  onSelectMode,
  running,
  disabled,
  onLoadOptions,
  loadingOptions,
  optionsError,
}: PromptComposerProps) {
  const activeMode = modes.find((m) => m.id === currentModeId) ?? modes[0];
  return (
    <div className="-mx-1 min-w-0 max-w-[35%] shrink-0">
      <ActionMenu
        align="end"
        className="w-72"
        side="top"
        disabled={disabled || running || (!modes.length && !onLoadOptions)}
        label={
          loadingOptions
            ? "正在读取权限模式…"
            : optionsError ||
              (modes.length ? "权限与执行模式" : "此 CLI 使用默认权限")
        }
        onLoad={onLoadOptions}
        loading={loadingOptions}
        error={optionsError}
        items={modes.map((mode) => ({
          label: mode.description
            ? `${mode.name} — ${mode.description}`
            : mode.name,
          checked: mode.id === activeMode?.id,
          action: () => onSelectMode(mode.id),
          className: mode.description ? "items-start" : undefined,
          content: (
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[13px] font-medium text-foreground">
                {mode.name}
              </span>
              {mode.description && (
                <span className="text-[11px] leading-snug font-normal text-oreo-tertiary">
                  {mode.description}
                </span>
              )}
            </div>
          ),
        }))}
      >
        <button
          aria-label="选择 Agent 权限模式"
          className="flex h-6 max-w-full cursor-pointer items-center rounded-md px-1 hover:bg-oreo-subtle focus-visible:ring-2 focus-visible:ring-ring/20"
          type="button"
        >
          <span className="truncate">{activeMode?.name ?? "默认权限"}</span>
        </button>
      </ActionMenu>
    </div>
  );
}
