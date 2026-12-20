import { memo, useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleCheck,
  CircleSlash,
  CircleX,
  FileOutput,
  GitBranch,
  LoaderCircle,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Chip } from "../../ui/chip";
import { formatDuration } from "./execution";
import { ImagePreview } from "./MessageImage";
import { toolImages } from "./toolImages";
import { reviewReason } from "./adapters";
import { TextActions } from "./TextActions";
import { parseAgySubagent, type ParsedAgySubagent } from "./agyStream";
import type { ExecutionStep } from "./turns";

type ToolExecutionStep = Extract<ExecutionStep, { kind: "tool" }>;

interface AgySubagentClusterProps {
  steps: ToolExecutionStep[];
  stopped?: boolean;
  loadImage?: (path: string) => Promise<Blob>;
}

function SubagentStatusIcon({
  status,
  selected,
}: {
  status: ParsedAgySubagent["status"];
  selected?: boolean;
}) {
  switch (status) {
    case "completed":
      return (
        <CircleCheck
          className={`size-3.5 ${selected ? "text-selected-content" : "text-status-success"}`}
        />
      );
    case "failed":
      return <CircleX className="size-3.5 text-status-error" />;
    case "cancelled":
      return <CircleSlash className="size-3.5 text-content-tertiary" />;
    case "running":
      return <LoaderCircle className="size-3.5 motion-safe:animate-spin" />;
    case "pending":
      return <Circle className="size-3 text-content-disabled" />;
  }
}

export const AgySubagentCluster = memo(function AgySubagentCluster({
  steps,
  stopped,
  loadImage,
}: AgySubagentClusterProps) {
  const agents = useMemo(
    () =>
      steps.map((step) => ({
        ...parseAgySubagent(step.id, step.toolCall, stopped),
        images: toolImages(step.toolCall),
      })),
    [steps, stopped],
  );

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [autoOpenedFailure, setAutoOpenedFailure] = useState(false);

  // Surface the first failure automatically once, without overriding manual user toggles.
  useEffect(() => {
    if (autoOpenedFailure || selectedId !== null) return;
    const failed = agents.find((a) => a.status === "failed");
    if (failed) {
      setSelectedId(failed.id);
      setAutoOpenedFailure(true);
    }
  }, [agents, autoOpenedFailure, selectedId]);

  const selectedIndex =
    selectedId != null ? agents.findIndex((a) => a.id === selectedId) : -1;
  const selected = selectedIndex >= 0 ? agents[selectedIndex] : undefined;

  const stats = useMemo(() => {
    let completed = 0;
    let running = 0;
    let failed = 0;
    let pending = 0;
    let cancelled = 0;
    for (const a of agents) {
      if (a.status === "completed") completed++;
      else if (a.status === "running") running++;
      else if (a.status === "failed") failed++;
      else if (a.status === "cancelled") cancelled++;
      else pending++;
    }
    return { completed, running, failed, pending, cancelled };
  }, [agents]);

  const summaryParts = [
    stats.completed > 0 ? `${stats.completed} 完成` : null,
    stats.running > 0 ? `${stats.running} 运行` : null,
    stats.pending > 0 ? `${stats.pending} 等待` : null,
    stats.failed > 0 ? `${stats.failed} 失败` : null,
    stats.cancelled > 0 ? `${stats.cancelled} 已停止` : null,
  ].filter(Boolean);

  const stepSelected = (delta: number) => {
    if (!agents.length) return;
    const base = selectedIndex >= 0 ? selectedIndex : 0;
    const next = (base + delta + agents.length) % agents.length;
    setSelectedId(agents[next].id);
  };

  return (
    <section
      aria-label={agents.length > 1 ? `并行调度 ${agents.length} 个子代理` : "子代理调用"}
      className="relative min-w-0 py-1.5"
    >
      <div className="flex min-w-0 items-center gap-2 py-0.5 text-ui text-content-secondary">
        <span
          aria-hidden="true"
          className="relative flex size-4 shrink-0 items-center justify-center bg-surface-base"
        >
          <Users className="size-4" />
        </span>

        <span className="shrink-0">
          {agents.length > 1 ? (
            <>
              并行调度{" "}
              <span className="font-mono text-content-primary tabular-nums">
                {agents.length}
              </span>{" "}
              个子代理
            </>
          ) : (
            "子代理"
          )}
        </span>

        <span
          className={`min-w-0 flex-1 truncate text-right font-mono text-caption tabular-nums ${
            stats.failed > 0 ? "text-status-error" : "text-content-tertiary"
          }`}
        >
          {summaryParts.join(" · ")}
        </span>
      </div>

      <div className="mt-1.5 ml-6 flex flex-wrap gap-1.5">
        {agents.map((agent) => {
          const isSelected = selectedId === agent.id;
          const toggle = () =>
            setSelectedId((prev) => (prev === agent.id ? null : agent.id));
          const content = (
            <>
              <span className="flex size-3.5 shrink-0 items-center justify-center">
                <SubagentStatusIcon status={agent.status} selected={isSelected} />
              </span>
              <span className="max-w-52 truncate">{agent.role}</span>
              {agent.durationMs != null && (
                <span
                  className={`shrink-0 font-mono text-micro tabular-nums ${
                    isSelected ? "text-selected-content" : "text-content-tertiary"
                  }`}
                >
                  {formatDuration(agent.durationMs)}
                </span>
              )}
            </>
          );

          if (agent.status === "failed" && !isSelected) {
            return (
              <Button
                key={agent.id}
                type="button"
                variant="destructive"
                size="sm"
                aria-pressed={false}
                title={agent.role}
                onClick={toggle}
                className="max-w-full"
              >
                {content}
              </Button>
            );
          }

          return (
            <Chip
              key={agent.id}
              size="sm"
              selected={isSelected}
              title={agent.role}
              onClick={toggle}
              className="max-w-full"
            >
              {content}
            </Chip>
          );
        })}
      </div>

      {selected && (
        <div
          data-selectable
          className="mt-2 ml-6 overflow-hidden rounded-card border border-line-subtle bg-surface-raised shadow-control"
        >
          <div className="flex items-center justify-between gap-2 border-b border-line-subtle bg-surface-panel px-3 py-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span
                className="min-w-0 truncate text-caption font-medium text-content-primary"
                title={selected.role}
              >
                {selected.role}
              </span>
              {selected.typeLabel && (
                <Badge size="sm" variant={selected.typeBadgeVariant}>
                  {selected.typeLabel}
                </Badge>
              )}
              {selected.status === "failed" && (
                <Badge size="sm" variant="destructive">
                  失败
                </Badge>
              )}
              {selected.status === "running" && (
                <Badge size="sm" variant="progress">
                  运行中
                </Badge>
              )}
              {selected.status === "cancelled" && (
                <Badge size="sm" variant="outline">
                  已停止
                </Badge>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
              {agents.length > 1 && (
                <>
                  <span className="mr-1 font-mono text-meta text-content-tertiary tabular-nums">
                    {selectedIndex + 1}/{agents.length}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label="上一个子代理"
                    onClick={() => stepSelected(-1)}
                  >
                    <ChevronLeft className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label="下一个子代理"
                    onClick={() => stepSelected(1)}
                  >
                    <ChevronRight className="size-3.5" />
                  </Button>
                </>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="收起子代理详情"
                onClick={() => setSelectedId(null)}
              >
                <X className="size-3.5" />
              </Button>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-2.5 px-3.5 py-3 text-caption">
            {(selected.model || selected.workspace || selected.durationMs != null) && (
              <div className="flex flex-wrap items-center gap-3 text-meta text-content-tertiary tabular-nums">
                {selected.model && (
                  <span className="inline-flex items-center gap-1">
                    <Sparkles className="size-3" />
                    {selected.model}
                  </span>
                )}
                {selected.workspace && (
                  <span className="inline-flex items-center gap-1 font-mono">
                    <GitBranch className="size-3" />
                    {selected.workspace}
                  </span>
                )}
                {selected.durationMs != null && (
                  <span>耗时 {formatDuration(selected.durationMs)}</span>
                )}
              </div>
            )}

            {selected.autoReview?.trigger && (
              <p className="text-meta wrap-anywhere text-content-secondary">
                {reviewReason(selected.autoReview)}
              </p>
            )}

            {selected.prompt && (
              <div className="min-w-0">
                <p className="text-micro font-medium text-content-tertiary">任务指令</p>
                <p className="mt-0.5 leading-relaxed whitespace-pre-wrap wrap-anywhere text-content-secondary">
                  {selected.prompt}
                </p>
              </div>
            )}

            {selected.output ? (
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p
                    className={`text-micro font-medium ${
                      selected.status === "failed"
                        ? "text-status-error"
                        : "text-content-tertiary"
                    }`}
                  >
                    {selected.status === "failed" ? "错误信息" : "返回结果"}
                  </p>
                  <TextActions text={selected.output} />
                </div>
                <div
                  className={`mt-1 max-h-60 overflow-auto rounded-control px-2.5 py-2 leading-relaxed whitespace-pre-wrap wrap-anywhere ${
                    selected.status === "failed"
                      ? "bg-status-error-subtle text-status-error"
                      : "bg-surface-panel text-content-primary"
                  }`}
                >
                  {selected.output}
                </div>
              </div>
            ) : (
              <p className="text-content-tertiary">
                {selected.status === "running"
                  ? "子代理正在执行…"
                  : selected.status === "pending"
                    ? "等待分配运行槽位…"
                    : selected.status === "cancelled"
                      ? "已停止执行。"
                      : "无文本输出。"}
              </p>
            )}

            {selected.locations.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {selected.locations.map(({ path, line }, idx) => (
                  <span
                    key={`${path}:${line ?? idx}`}
                    className="inline-flex max-w-full items-center gap-1 rounded-tiny bg-surface-muted px-2 py-0.5 font-mono text-meta text-content-secondary"
                  >
                    <FileOutput className="size-3 shrink-0" />
                    <span className="truncate">
                      {path}
                      {line ? `:${line}` : ""}
                    </span>
                  </span>
                ))}
              </div>
            )}

            {selected.images.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {selected.images.map((src, idx) => (
                  <ImagePreview
                    key={idx}
                    src={src}
                    alt={
                      src.startsWith("data:")
                        ? "子代理输出的图片"
                        : src.split("/").pop() || "图片"
                    }
                    loadImage={loadImage}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
});
