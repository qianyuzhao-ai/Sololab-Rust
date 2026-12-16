import { ShieldCheckIcon, ChevronDownIcon } from "lucide-react";
import type { PromptComposerProps } from "../PromptComposer";
import type { ThinkingEffortLevel } from "@sololab/shared-types";
import { Badge } from "../../ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu";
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
  return (
    <div className="flex min-w-0 items-center gap-1">
      {/* 1. Left Segment: CLI Engine Picker */}
      <DropdownMenu>
        <DropdownMenuTrigger
          asChild
          disabled={disabled || running || !agents.length}
        >
          <button
            aria-label="切换 Coding CLI"
            className="inline-flex h-[26px] cursor-pointer items-center justify-center rounded-[6px] px-1.5 transition-colors hover:bg-oreo-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
            title={`当前 CLI: ${providerDisplayName(provider)}`}
            type="button"
          >
            <CliBrandLogo provider={provider} size={15} />
            <span className="mx-1.5 max-w-32 truncate text-[13px] font-medium">
              {name}
            </span>
            <ChevronDownIcon size={13} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          sideOffset={98}
          className="w-[232px]"
          side="top"
        >
          <DropdownMenuLabel>切换 CLI</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            onValueChange={(val) => {
              const matched = agents.find(
                (a) => providerKey(a.provider) === val,
              );
              if (matched && val !== pKey) onSelectProvider(matched.provider);
            }}
            value={pKey}
          >
            {agents.map((ag) => {
              const key = providerKey(ag.provider);
              return (
                <DropdownMenuRadioItem
                  key={key}
                  value={key}
                  disabled={!ag.acpReady || ag.handshakeOk === false}
                >
                  <CliBrandLogo provider={ag.provider} size={15} />
                  <span className="truncate">{ag.displayName}</span>
                  <span className="ml-auto text-xs text-oreo-tertiary">
                    {!ag.acpReady || ag.handshakeOk === false
                      ? "未就绪"
                      : defaultProvider === key
                        ? "默认"
                        : ""}
                  </span>
                </DropdownMenuRadioItem>
              );
            })}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* 2. Middle Segment: Model + Thinking Effort (Cascading Submenu) */}
      <span className="h-3.5 w-px bg-oreo-border" />
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) onLoadOptions?.();
        }}
      >
        <DropdownMenuTrigger
          asChild
          disabled={disabled || running || (!models.length && !onLoadOptions)}
        >
          <button
            aria-label="选择模型与思考强度"
            className="inline-flex h-[26px] min-w-0 cursor-pointer items-center gap-1.5 rounded-[6px] px-1.5 text-[13px] leading-4 whitespace-nowrap transition-colors hover:bg-oreo-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
            type="button"
          >
            <span className="truncate font-medium text-foreground">
              {activeModel?.name ?? currentModelId ?? "默认模型"}
            </span>
            <ChevronDownIcon size={13} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          sideOffset={98}
          className="w-[232px]"
          side="top"
        >
          <DropdownMenuLabel>{name} 模型</DropdownMenuLabel>
          {loadingOptions && (
            <DropdownMenuLabel>正在读取模型…</DropdownMenuLabel>
          )}
          {optionsError && (
            <DropdownMenuLabel className="break-words text-status-error">
              {optionsError}
            </DropdownMenuLabel>
          )}
          {!loadingOptions && !optionsError && !models.length && (
            <DropdownMenuLabel>此 CLI 使用内置默认模型</DropdownMenuLabel>
          )}
          <DropdownMenuRadioGroup
            value={activeModel?.modelId}
            onValueChange={onSelectModel}
          >
            {models.map((m) => (
              <DropdownMenuRadioItem
                key={m.modelId}
                value={m.modelId}
                title={m.description ?? m.name}
              >
                <span className="truncate">{m.name}</span>
                {defaultModel === m.modelId && (
                  <span className="ml-auto text-xs text-oreo-tertiary">
                    默认
                  </span>
                )}
                {m.badge && <Badge variant="blue">{m.badge}</Badge>}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          {activeModel?.supportsThinkingEffort && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>思考强度</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup
                  value={thinkingEffort}
                  onValueChange={(level) =>
                    onSelectThinkingEffort(level as ThinkingEffortLevel)
                  }
                >
                  <DropdownMenuRadioItem value="low">低</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="medium">
                    中
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="high">高</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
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
    <div className="ml-auto">
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) onLoadOptions?.();
        }}
      >
        <DropdownMenuTrigger
          asChild
          disabled={disabled || running || (!modes.length && !onLoadOptions)}
        >
          <button
            aria-label="选择 Agent 权限模式"
            className="inline-flex h-[26px] shrink-0 cursor-pointer items-center gap-1 rounded-[6px] px-1.5 text-xs leading-4 font-medium whitespace-nowrap text-oreo-secondary transition-colors hover:bg-oreo-subtle hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
            type="button"
          >
            <ShieldCheckIcon
              className="size-[13px] text-oreo-secondary"
              strokeWidth={1.75}
            />
            <span className="hidden @[420px]:inline max-w-24 truncate">
              {activeMode?.name ?? "默认权限"}
            </span>
            <ChevronDownIcon size={13} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72" side="top">
          <DropdownMenuLabel>
            {loadingOptions
              ? "正在读取权限模式…"
              : optionsError ||
                (modes.length ? "权限与执行模式" : "此 CLI 使用默认权限")}
          </DropdownMenuLabel>
          <DropdownMenuRadioGroup
            onValueChange={onSelectMode}
            value={activeMode?.id ?? "default"}
          >
            {modes.map((mode) => (
              <DropdownMenuRadioItem
                className="h-auto items-start py-2"
                key={mode.id}
                value={mode.id}
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[13px] font-medium text-foreground">
                    {mode.name}
                  </span>
                  {mode.description ? (
                    <span className="text-[11px] leading-snug font-normal text-oreo-tertiary">
                      {mode.description}
                    </span>
                  ) : null}
                </div>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
