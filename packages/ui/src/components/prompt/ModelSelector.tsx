import { useState } from "react";
import { ShieldCheckIcon } from "lucide-react";
import type { PromptComposerProps } from "../PromptComposer";
import type { ThinkingEffortLevel } from "@sololab/shared-types";
import { cn } from "../../lib/utils";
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
const EFFORT_LABELS: Record<
  ThinkingEffortLevel,
  { short: string; menu: string }
> = {
  low: { short: "Low", menu: "Low" },
  medium: { short: "Medium", menu: "Medium" },
  high: { short: "High", menu: "High" },
};

export function ModelSelector({
  provider,
  agents,
  models = [],
  modes = [],
  currentModeId,
  currentModelId,
  thinkingEffort,
  onSelectProvider,
  onSelectMode,
  onSelectModel,
  onSelectThinkingEffort,
  running,
}: PromptComposerProps) {
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const pKey = providerKey(provider);
  const activeModel =
    models.find((m) => m.modelId === currentModelId) ?? models[0];
  const activeMode = modes.find((m) => m.id === currentModeId) ?? modes[0];
  return (
    <div className="flex min-w-0 items-center gap-1">
      {/* 1. Left Segment: CLI Engine Picker */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={running || !agents.length}>
          <button
            aria-label="切换 Coding CLI"
            className="inline-flex h-[26px] cursor-pointer items-center justify-center rounded-[6px] px-1.5 transition-colors hover:bg-oreo-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
            title={`当前 CLI: ${providerDisplayName(provider)}`}
            type="button"
          >
            <CliBrandLogo provider={provider} size={18} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-60" side="top">
          <DropdownMenuLabel>Coding CLI 引擎</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            onValueChange={(val) => {
              const matched = agents.find(
                (a) => providerKey(a.provider) === val,
              );
              if (matched) onSelectProvider(matched.provider);
            }}
            value={pKey}
          >
            {agents.map((ag) => {
              const key = providerKey(ag.provider);
              return (
                <DropdownMenuRadioItem key={key} value={key}>
                  <CliBrandLogo provider={ag.provider} size={15} />
                  <span className="truncate">{ag.displayName}</span>
                  <span
                    className={cn(
                      "ml-auto size-1.5 shrink-0 rounded-full",
                      ag.acpReady ? "bg-status-success" : "bg-status-warning",
                    )}
                    title={ag.acpReady ? "ACP 就绪" : "待配置"}
                  />
                </DropdownMenuRadioItem>
              );
            })}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* 2. Middle Segment: Model + Thinking Effort (Cascading Submenu) */}
      <DropdownMenu onOpenChange={setModelMenuOpen} open={modelMenuOpen}>
        <DropdownMenuTrigger asChild disabled={running || !models.length}>
          <button
            aria-label="选择模型与思考强度"
            className="inline-flex h-[26px] min-w-0 cursor-pointer items-center gap-1.5 rounded-[6px] px-1.5 text-xs leading-4 whitespace-nowrap transition-colors hover:bg-oreo-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
            type="button"
          >
            <span className="truncate font-medium text-foreground">
              {activeModel?.name ?? "默认模型"}
            </span>
            <span className="hidden @[490px]:inline font-normal whitespace-nowrap text-oreo-tertiary">
              {EFFORT_LABELS[thinkingEffort].short}
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-64" side="top">
          <DropdownMenuLabel>模型与思考强度</DropdownMenuLabel>
          {models.map((m) => {
            const isCurrent = m.modelId === activeModel?.modelId;
            return (
              <DropdownMenuSub key={m.modelId}>
                <DropdownMenuSubTrigger
                  onClick={() => {
                    onSelectModel(m.modelId);
                    setModelMenuOpen(false);
                  }}
                >
                  <span
                    className={cn(
                      isCurrent
                        ? "font-semibold text-foreground"
                        : "font-medium text-foreground",
                    )}
                  >
                    {m.name}
                  </span>
                  <span className="text-[11px] font-normal text-oreo-tertiary">
                    {EFFORT_LABELS[thinkingEffort].short}
                  </span>
                  {m.badge ? (
                    <Badge
                      className="h-[18px] px-1.5 text-[10px]"
                      variant="blue"
                    >
                      {m.badge}
                    </Badge>
                  ) : null}
                </DropdownMenuSubTrigger>

                <DropdownMenuSubContent className="min-w-40">
                  <DropdownMenuLabel>Thinking Effort</DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    onValueChange={(lvl) => {
                      onSelectModel(m.modelId);
                      onSelectThinkingEffort(lvl as ThinkingEffortLevel);
                      setModelMenuOpen(false);
                    }}
                    value={isCurrent ? thinkingEffort : ""}
                  >
                    {(["low", "medium", "high"] as ThinkingEffortLevel[]).map(
                      (lvl) => (
                        <DropdownMenuRadioItem key={lvl} value={lvl}>
                          <span>{EFFORT_LABELS[lvl].menu}</span>
                        </DropdownMenuRadioItem>
                      ),
                    )}
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>

      {/* 3. Right Segment: Shield + Agent Permission Mode */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={running || !modes.length}>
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
              {activeMode?.name ?? "Default"}
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72" side="top">
          <DropdownMenuLabel>Agent 权限与执行模式</DropdownMenuLabel>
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
