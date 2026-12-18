import { Zap } from "lucide-react";
import { cn } from "../../lib/utils";
import { modeLabel } from "./modeLabel";
import { resolveSpeedToggle } from "./speedLabel";
import { buildModelMenu } from "./modelMenu";
import type { PromptComposerProps } from "../PromptComposer";
import { ActionMenu } from "../../ui/action-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../ui/tooltip";
import {
  CliBrandLogo,
  providerDisplayName,
  providerKey,
} from "../AgentStatusBadge";
const agyFullAccess = "sololab-agy-full-access";

export function ModelSelector({
  provider,
  agents,
  models = [],
  modes = [],
  currentModeId,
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
  const name =
    agents.find((a) => providerKey(a.provider) === pKey)?.displayName ??
    providerDisplayName(provider);
  const { modelItems, modelLabel, activeModel } = buildModelMenu({
    providerKey: pKey,
    models,
    modes,
    currentModeId,
    currentModelId,
    defaultModel,
    onSelectModel,
  });
  const separateEffort =
    pKey !== "codex" &&
    pKey !== "agy" &&
    pKey !== "pi" &&
    activeModel?.supportsThinkingEffort;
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
        className={pKey === "agy" || pKey === "pi" ? "w-80" : "w-[232px]"}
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
  switchingMode,
  provider,
  modes = [],
  currentModeId,
  onSelectMode,
  running,
  disabled,
  onLoadOptions,
  loadingOptions,
  optionsError,
}: PromptComposerProps) {
  const isAgy = provider === "agy";
  const activeMode = modes.find((m) => m.id === currentModeId) ?? modes[0];
  const effectiveModeId = activeMode?.id ?? currentModeId ?? undefined;
  const effectiveLabel = activeMode
    ? modeLabel(activeMode.name)
    : effectiveModeId === agyFullAccess
      ? "完全访问"
      : effectiveModeId
        ? modeLabel(effectiveModeId)
        : "默认权限";
  return (
    <div className="-mx-1 min-w-0 max-w-[35%] shrink-0">
      <ActionMenu
        align="end"
        className="max-w-64"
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
          label: modeLabel(mode.name),
          checked: mode.id === activeMode?.id,
          action: () => {
            if (mode.id !== currentModeId) onSelectMode(mode.id);
          },
        }))}
      >
        <button
          aria-label="选择 Agent 权限模式"
          className="flex h-6 max-w-full cursor-pointer items-center rounded-md px-1 hover:bg-oreo-subtle focus-visible:ring-2 focus-visible:ring-ring/20"
          type="button"
        >
          <span
            className={
              isAgy && effectiveModeId === agyFullAccess
                ? "truncate text-status-error"
                : "truncate"
            }
          >
            {switchingMode ? "切换权限中…" : effectiveLabel}
          </span>
        </button>
      </ActionMenu>
    </div>
  );
}

export function SpeedSelector({
  speedOptions = [],
  currentSpeed,
  onSelectSpeed,
  running,
  disabled,
}: PromptComposerProps) {
  if (!onSelectSpeed) return null;
  const toggle = resolveSpeedToggle(speedOptions, currentSpeed);
  if (!toggle) return null;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={toggle.ariaLabel}
          aria-pressed={toggle.active}
          disabled={disabled || running}
          onClick={() => onSelectSpeed(toggle.nextValue)}
          className={cn(
            "-mx-1 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] transition-colors hover:bg-oreo-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 disabled:pointer-events-none disabled:opacity-40",
            toggle.active
              ? "text-status-warning"
              : "text-oreo-secondary hover:text-foreground",
          )}
        >
          <Zap
            className={cn("size-[15px]", toggle.active && "fill-current")}
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={8} className="text-left">
        <div className="font-medium">{toggle.tooltipTitle}</div>
        <div className="text-[11px] opacity-75">
          {toggle.tooltipDescription}
        </div>
      </TooltipContent>
    </Tooltip>
  );
}
