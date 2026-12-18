import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  Check,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { CliBrandLogo, cn } from "@sololab/ui";
import type { UsageProvider as Provider } from "@sololab/shared-types";
import {
  compact,
  dash,
  days,
  dollars,
  names,
  percent,
  providers,
  useUsage,
  type Row,
} from "./usage";
import {
  formatRateHint,
  lookupModelRate,
  resolveRowCost,
  type ModelRate,
} from "./pricing";

type TimeRange = "1d" | "7d" | "30d" | "90d" | "all";
type PivotTab = "models" | "providers" | "days";
type SortCol =
  | "input"
  | "cacheRead"
  | "output"
  | "reasoning"
  | "calls"
  | "total"
  | "cost";

const TIME_RANGE_OPTIONS: { id: TimeRange; label: string; count: number | null }[] = [
  { id: "1d", label: "今日", count: 1 },
  { id: "7d", label: "7 天", count: 7 },
  { id: "30d", label: "30 天", count: 30 },
  { id: "90d", label: "90 天", count: 90 },
  { id: "all", label: "全部", count: null },
];

interface AggregatedMetrics {
  total: number;
  input: number;
  output: number;
  cacheRead: number | null;
  reasoning: number | null;
  calls: number;
  turns: number;
  tools: number;
  cost: number | null;
  estimatedCost: boolean;
  partialCost: boolean;
  cacheHitRate: number | null;
  avgTokensPerTurn: number | null;
}

interface ModelRow extends AggregatedMetrics {
  key: string;
  provider: Provider;
  model: string;
  rate: ModelRate | null;
}

interface DayBucket {
  day: string;
  total: number;
  input: number;
  output: number;
  cacheRead: number | null;
  reasoning: number | null;
  calls: number;
  cost: number | null;
  estimatedCost: boolean;
  partialCost: boolean;
}

function addOptional(current: number | null, value: number | null): number | null {
  if (value == null) return current;
  return (current ?? 0) + value;
}

function aggregateRows(rows: Row[]): AggregatedMetrics {
  let total = 0;
  let input = 0;
  let output = 0;
  let cacheRead: number | null = null;
  let reasoning: number | null = null;
  let calls = 0;
  let turns = 0;
  let tools = 0;
  let cost: number | null = null;
  let hasPriced = false;
  let hasEstimated = false;
  let hasUnpriced = false;

  for (const r of rows) {
    total += r.total;
    input += r.input;
    output += r.output;
    cacheRead = addOptional(cacheRead, r.cacheRead);
    reasoning = addOptional(reasoning, r.reasoning);
    calls += r.calls;
    turns += r.turns;
    tools += r.tools;
    const resolved = resolveRowCost(r);
    if (resolved.cost != null) {
      cost = (cost ?? 0) + resolved.cost;
      hasPriced = true;
      if (resolved.source === "estimated") hasEstimated = true;
    } else if (r.total > 0) {
      hasUnpriced = true;
    }
  }

  // Some CLIs report cacheRead as a subset of input, others separately.
  let cacheHitRate: number | null = null;
  if (cacheRead != null && cacheRead > 0) {
    const denom = cacheRead <= input ? input : input + cacheRead;
    if (denom > 0) {
      cacheHitRate = Math.min(100, (cacheRead / denom) * 100);
    }
  }

  return {
    total,
    input,
    output,
    cacheRead,
    reasoning,
    calls,
    turns,
    tools,
    cost,
    estimatedCost: hasEstimated,
    partialCost: hasPriced && hasUnpriced,
    cacheHitRate,
    avgTokensPerTurn: turns > 0 ? Math.round(total / turns) : null,
  };
}

function groupByModel(rows: Row[]): ModelRow[] {
  const map = new Map<string, Row[]>();
  for (const r of rows) {
    const key = `${r.provider}::${r.model}`;
    const list = map.get(key);
    if (list) list.push(r);
    else map.set(key, [r]);
  }
  return Array.from(map.entries()).map(([key, items]) => ({
    key,
    provider: items[0].provider,
    model: items[0].model,
    rate: lookupModelRate(items[0].model),
    ...aggregateRows(items),
  }));
}

function buildDailySeries(rows: Row[], dateList: string[]): DayBucket[] {
  const map = new Map<
    string,
    {
      bucket: DayBucket;
      hasPriced: boolean;
      hasEstimated: boolean;
      hasUnpriced: boolean;
    }
  >();
  for (const day of dateList) {
    map.set(day, {
      bucket: {
        day,
        total: 0,
        input: 0,
        output: 0,
        cacheRead: null,
        reasoning: null,
        calls: 0,
        cost: null,
        estimatedCost: false,
        partialCost: false,
      },
      hasPriced: false,
      hasEstimated: false,
      hasUnpriced: false,
    });
  }

  for (const r of rows) {
    const entry = map.get(r.day);
    if (!entry) continue;
    const b = entry.bucket;
    b.total += r.total;
    b.input += r.input;
    b.output += r.output;
    b.cacheRead = addOptional(b.cacheRead, r.cacheRead);
    b.reasoning = addOptional(b.reasoning, r.reasoning);
    b.calls += r.calls;
    const resolved = resolveRowCost(r);
    if (resolved.cost != null) {
      b.cost = (b.cost ?? 0) + resolved.cost;
      entry.hasPriced = true;
      if (resolved.source === "estimated") entry.hasEstimated = true;
    } else if (r.total > 0) {
      entry.hasUnpriced = true;
    }
  }

  return Array.from(map.values()).map(
    ({ bucket, hasPriced, hasEstimated, hasUnpriced }) => ({
      ...bucket,
      estimatedCost: hasEstimated,
      partialCost: hasPriced && hasUnpriced,
    }),
  );
}

function formatShortDate(iso: string): string {
  if (!iso) return "";
  const [, m, d] = iso.split("-");
  return `${Number(m)}/${Number(d)}`;
}

function formatSyncTime(updated: number, now: number): string {
  if (!updated) return "尚未同步";
  const diff = Math.max(0, Math.round(now - updated));
  if (diff < 60) return "刚刚同步";
  const mins = Math.floor(diff / 60);
  if (mins < 60) return `${mins} 分钟前同步`;
  return new Date(updated * 1000).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatInt(value: number): string {
  return value.toLocaleString("en-US");
}

export function UsageSettings() {
  const { data, rows: allRows, pending, refresh, now, warnings } = useUsage(false);
  const [range, setRange] = useState<TimeRange>("30d");
  const [enabled, setEnabled] = useState<Set<Provider>>(() => new Set(providers));
  const [pivotTab, setPivotTab] = useState<PivotTab>("models");
  const [sortCol, setSortCol] = useState<SortCol>("total");
  const [unitMode, setUnitMode] = useState<"count" | "share">("count");
  const [query, setQuery] = useState("");
  const [inspectedDay, setInspectedDay] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const toggleProvider = (provider: Provider) => {
    setEnabled((prev) => {
      const next = new Set(prev);
      if (next.has(provider)) {
        if (next.size === 1) return prev;
        next.delete(provider);
      } else {
        next.add(provider);
      }
      return next;
    });
  };

  const providerRows = useMemo(
    () => allRows.filter((r) => enabled.has(r.provider)),
    [allRows, enabled],
  );

  const rangeOption = useMemo(
    () => TIME_RANGE_OPTIONS.find((opt) => opt.id === range) ?? TIME_RANGE_OPTIONS[2],
    [range],
  );

  const scopedRows = useMemo(() => {
    if (!rangeOption.count) return providerRows;
    const windowDays = days(rangeOption.count, now);
    const cutoff = windowDays[0];
    return providerRows.filter((r) => r.day >= cutoff);
  }, [providerRows, rangeOption, now]);

  const totals = useMemo(() => aggregateRows(scopedRows), [scopedRows]);

  const sparkDays = useMemo(() => {
    const count =
      range === "1d" ? 7 : range === "7d" ? 7 : range === "30d" ? 30 : 42;
    return buildDailySeries(providerRows, days(count, now));
  }, [providerRows, range, now]);

  const maxSpark = useMemo(
    () => Math.max(1, ...sparkDays.map((d) => d.total)),
    [sparkDays],
  );

  const activeSparkDay = useMemo(
    () =>
      (inspectedDay ? sparkDays.find((d) => d.day === inspectedDay) : undefined) ??
      null,
    [sparkDays, inspectedDay],
  );

  const sortedModels = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = groupByModel(scopedRows).filter(
      (m) =>
        !q ||
        m.model.toLowerCase().includes(q) ||
        names[m.provider].toLowerCase().includes(q),
    );
    return [...list].sort((a, b) => {
      const av = a[sortCol] ?? -1;
      const bv = b[sortCol] ?? -1;
      return bv - av;
    });
  }, [scopedRows, query, sortCol]);

  const providerSummary = useMemo(
    () =>
      providers
        .filter((p) => enabled.has(p))
        .map((provider) => ({
          provider,
          ...aggregateRows(scopedRows.filter((r) => r.provider === provider)),
        }))
        .sort((a, b) => b.total - a.total),
    [scopedRows, enabled],
  );

  const activeDaysList = useMemo(() => {
    const count = rangeOption.count ?? 90;
    const series = buildDailySeries(scopedRows, days(count, now));
    return [...series].reverse().filter((d) => d.total > 0);
  }, [scopedRows, rangeOption, now]);

  const scopedWarnings = useMemo(
    () =>
      warnings.filter((text) => {
        const matched = providers.find((p) => text.startsWith(names[p] + " "));
        return !matched || enabled.has(matched);
      }),
    [warnings, enabled],
  );

  const lastUpdated = useMemo(
    () =>
      Math.max(
        0,
        ...providers
          .filter((p) => enabled.has(p))
          .map((p) => data[p]?.updated ?? 0),
      ),
    [data, enabled],
  );

  const isInitialLoading = pending.length > 0 && allRows.length === 0;
  const hasAnyData = allRows.length > 0;

  const formatMetricCell = (value: number | null, rowTotal: number) => {
    if (value == null) return dash;
    if (unitMode === "share") {
      return rowTotal > 0 ? percent(Math.min(100, (value / rowTotal) * 100)) : "0%";
    }
    return compact(value);
  };

  const formatCostCell = (
    cost: number | null,
    estimated: boolean,
    partial: boolean,
  ) => {
    if (cost == null) return dash;
    const prefix = estimated ? "~" : "";
    const suffix = partial ? "*" : "";
    return `${prefix}${dollars(cost)}${suffix}`;
  };

  return (
    <div className="usage-console flex flex-col gap-4 pt-2 text-[13px] text-foreground tabular-nums">
      {/* Unified Command Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-[22px] leading-[1.2] font-semibold tracking-[-0.015em] text-foreground [text-wrap:balance]">
            用量统计
          </h1>
          <span className="text-xs text-oreo-tertiary">
            {pending.length > 0 ? "正在同步…" : formatSyncTime(lastUpdated, now)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Multi-select CLI Filter Chips */}
          <div
            className="flex flex-wrap items-center gap-1"
            role="group"
            aria-label="多选 CLI 数据源"
          >
            {providers.map((p) => {
              const on = enabled.has(p);
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleProvider(p)}
                  className={cn(
                    "usage-pressable inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring",
                    on
                      ? "border-foreground/30 bg-oreo-subtle text-foreground"
                      : "border-oreo-border-subtle bg-transparent text-oreo-tertiary opacity-60 hover:opacity-100",
                  )}
                >
                  <CliBrandLogo provider={p} size={13} />
                  <span>{names[p]}</span>
                  {on && <Check className="size-3 text-oreo-secondary" aria-hidden="true" />}
                </button>
              );
            })}
          </div>

          <span className="hidden h-4 w-px bg-oreo-border-subtle sm:block" aria-hidden="true" />

          {/* Period Switcher */}
          <div
            role="radiogroup"
            aria-label="统计周期"
            className="inline-flex rounded-lg bg-oreo-subtle p-0.5"
          >
            {TIME_RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={range === opt.id}
                onClick={() => {
                  setRange(opt.id);
                  setInspectedDay(null);
                }}
                className={cn(
                  "usage-pressable h-7 cursor-pointer rounded-[6px] px-2 text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring",
                  range === opt.id
                    ? "bg-oreo-surface text-foreground shadow-xs"
                    : "text-oreo-secondary hover:text-foreground",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={pending.length > 0}
            onClick={refresh}
            aria-label="刷新统计数据"
            className="usage-pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-oreo-border bg-oreo-surface px-2.5 text-xs font-medium text-foreground hover:bg-oreo-hover disabled:cursor-default disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-ring"
          >
            <RefreshCw
              className={cn("size-3.5", pending.length > 0 && "animate-spin")}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>刷新</span>
          </button>
        </div>
      </header>

      {/* Inline Warnings Strip */}
      {scopedWarnings.length > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-status-warning/30 bg-status-warning-subtle/60 px-3 py-2 text-[11.5px] text-oreo-secondary"
        >
          <AlertTriangle
            className="size-3.5 shrink-0 text-status-warning"
            aria-hidden="true"
          />
          {scopedWarnings.map((text, idx) => (
            <span key={idx}>{text}</span>
          ))}
        </div>
      )}

      {isInitialLoading ? (
        <UsageSkeleton />
      ) : !hasAnyData ? (
        <section className="usage-card flex min-h-[340px] flex-col items-center justify-center rounded-xl p-10 text-center">
          <SlidersHorizontal
            className="mb-3 size-6 text-oreo-tertiary"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <h2 className="text-sm font-semibold text-foreground">暂无本地 Token 消耗记录</h2>
          <p className="mt-1.5 max-w-[44ch] text-xs leading-[1.6] text-oreo-secondary [text-wrap:pretty]">
            SoloLab 会读取本机 Codex、Antigravity、Grok 与 Pi 的对话日志。完成任意一次会话后刷新，即可按模型、日期与 CLI 交叉统计。
          </p>
          <button
            type="button"
            disabled={pending.length > 0}
            onClick={refresh}
            className="usage-pressable mt-4 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-medium text-primary-foreground disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-ring"
          >
            <RefreshCw
              className={cn("size-3.5", pending.length > 0 && "animate-spin")}
              aria-hidden="true"
            />
            <span>扫描本地日志</span>
          </button>
        </section>
      ) : (
        <>
          {/* 5-Column KPI Ribbon */}
          <section aria-label="核心 Token 指标" className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            <KpiTile
              label="总消耗 Token"
              value={compact(totals.total)}
              sub={
                totals.turns > 0
                  ? `${formatInt(totals.turns)} 轮 · 均 ${compact(totals.avgTokensPerTurn)}`
                  : `${formatInt(totals.calls)} 次调用`
              }
            />
            <KpiTile
              label="输入"
              value={compact(totals.input)}
              sub={
                totals.total > 0
                  ? `占比 ${percent(Math.min(100, (totals.input / totals.total) * 100))}`
                  : "0%"
              }
            />
            <KpiTile
              label="缓存读取"
              value={compact(totals.cacheRead)}
              sub={
                totals.cacheHitRate != null
                  ? `命中率 ${percent(totals.cacheHitRate)}`
                  : "无缓存记录"
              }
              highlight={totals.cacheRead != null && totals.cacheRead > 0}
            />
            <KpiTile
              label="输出"
              value={compact(totals.output)}
              sub={
                totals.reasoning != null
                  ? `含推理 ${compact(totals.reasoning)}`
                  : "无独立推理计数"
              }
            />
            <KpiTile
              label="调用 / 估算费用"
              value={formatCostCell(totals.cost, totals.estimatedCost, totals.partialCost)}
              sub={
                totals.tools > 0
                  ? `${formatInt(totals.calls)} 次 · ${formatInt(totals.tools)} 工具`
                  : `${formatInt(totals.calls)} 次调用`
              }
            />
          </section>

          {/* Dual Sparkstrip: Velocity + Provider Share */}
          <section
            aria-label="趋势速览"
            className="grid grid-cols-1 gap-2.5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]"
          >
            <div className="usage-card flex flex-col justify-between gap-2 rounded-xl px-3.5 py-3">
              <div className="flex items-center justify-between gap-2 text-[11px] text-oreo-tertiary">
                <span className="font-medium text-foreground">每日速率走势</span>
                <span className="truncate">
                  {activeSparkDay
                    ? `${activeSparkDay.day} · ${compact(activeSparkDay.total)} Token · ${formatInt(activeSparkDay.calls)} 次`
                    : `${formatShortDate(sparkDays[0]?.day ?? "")} – ${formatShortDate(sparkDays[sparkDays.length - 1]?.day ?? "")}`}
                </span>
              </div>
              <div className="flex h-11 items-end gap-[2px]" role="group" aria-label="每日消耗柱状图">
                {sparkDays.map((d) => {
                  const pct = d.total > 0 ? Math.max(8, (d.total / maxSpark) * 100) : 0;
                  const active = activeSparkDay?.day === d.day;
                  return (
                    <button
                      key={d.day}
                      type="button"
                      onClick={() =>
                        setInspectedDay((cur) => (cur === d.day ? null : d.day))
                      }
                      aria-label={`${d.day}，消耗 ${compact(d.total)} Token`}
                      aria-pressed={active}
                      title={`${d.day} · ${compact(d.total)} Token`}
                      className="group flex h-full min-w-0 flex-1 cursor-pointer items-end rounded-xs focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <span
                        className={cn(
                          "w-full rounded-t-[2px] transition-colors duration-150",
                          d.total === 0
                            ? "h-[1.5px] bg-oreo-border-subtle"
                            : active
                              ? "bg-foreground"
                              : "bg-foreground/50 group-hover:bg-foreground/80",
                        )}
                        style={d.total > 0 ? { height: `${pct}%` } : undefined}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="usage-card flex flex-col justify-between gap-2 rounded-xl px-3.5 py-3">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-foreground">已选 CLI 份额</span>
                <span className="text-oreo-tertiary">
                  {enabled.size} / {providers.length} 已选
                </span>
              </div>
              <div className="flex flex-col gap-1.5">
                {providerSummary.map((row) => {
                  const share = totals.total > 0 ? (row.total / totals.total) * 100 : 0;
                  return (
                    <div key={row.provider} className="flex items-center gap-2 text-[11px]">
                      <span className="w-20 truncate text-oreo-secondary">
                        {names[row.provider]}
                      </span>
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-oreo-subtle">
                        <div
                          className="usage-bar-fill h-full w-full rounded-full bg-foreground/75"
                          style={{
                            transform: `scaleX(${row.total > 0 ? Math.max(0.02, share / 100) : 0})`,
                          }}
                        />
                      </div>
                      <span className="w-12 text-right font-medium text-foreground">
                        {compact(row.total)}
                      </span>
                      <span className="w-10 text-right text-oreo-tertiary">
                        {percent(share)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Full-Width Multi-Dimension Pivot Table */}
          <section aria-label="多维透视表" className="usage-card overflow-hidden rounded-xl">
            <div className="usage-hairline-b flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div role="tablist" aria-label="数据维度" className="inline-flex gap-1">
                  {(
                    [
                      ["models", `按模型 (${sortedModels.length})`],
                      ["providers", `按 CLI (${providerSummary.length})`],
                      ["days", `按日期 (${activeDaysList.length})`],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={pivotTab === id}
                      onClick={() => setPivotTab(id)}
                      className={cn(
                        "usage-pressable h-7 cursor-pointer rounded-md px-2.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring",
                        pivotTab === id
                          ? "bg-oreo-subtle text-foreground"
                          : "text-oreo-secondary hover:text-foreground",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Display Mode: Count vs Row Share % */}
                <div className="inline-flex rounded-md bg-oreo-subtle p-0.5 text-[11px]">
                  <button
                    type="button"
                    aria-pressed={unitMode === "count"}
                    onClick={() => setUnitMode("count")}
                    className={cn(
                      "usage-pressable h-6 cursor-pointer rounded-[4px] px-2 font-medium focus-visible:outline-2 focus-visible:outline-ring",
                      unitMode === "count"
                        ? "bg-oreo-surface text-foreground shadow-xs"
                        : "text-oreo-secondary hover:text-foreground",
                    )}
                  >
                    数值
                  </button>
                  <button
                    type="button"
                    aria-pressed={unitMode === "share"}
                    onClick={() => setUnitMode("share")}
                    className={cn(
                      "usage-pressable h-6 cursor-pointer rounded-[4px] px-2 font-medium focus-visible:outline-2 focus-visible:outline-ring",
                      unitMode === "share"
                        ? "bg-oreo-surface text-foreground shadow-xs"
                        : "text-oreo-secondary hover:text-foreground",
                    )}
                  >
                    行内占比 %
                  </button>
                </div>
              </div>

              {pivotTab === "models" && (
                <div className="relative w-full sm:w-48">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-oreo-tertiary"
                    aria-hidden="true"
                  />
                  <input
                    ref={searchRef}
                    type="search"
                    spellCheck={false}
                    autoComplete="off"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="过滤模型…"
                    aria-label="过滤模型"
                    className="h-7 w-full rounded-md border border-oreo-border-subtle bg-oreo-elevated pl-8 pr-6 text-base text-foreground placeholder:text-oreo-placeholder focus-visible:outline-2 focus-visible:outline-ring md:text-xs"
                  />
                  {query && (
                    <button
                      type="button"
                      aria-label="清空过滤"
                      onClick={() => {
                        setQuery("");
                        searchRef.current?.focus();
                      }}
                      className="absolute top-1/2 right-1 inline-flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-oreo-tertiary hover:text-foreground"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {scopedRows.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-oreo-secondary">
                所选周期与 CLI 组合下暂无 Token 消耗记录。
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="usage-hairline-b bg-oreo-elevated text-[11px] font-medium text-oreo-tertiary">
                      <th className="px-3.5 py-2 text-left font-medium">
                        {pivotTab === "models" ? "模型" : pivotTab === "providers" ? "CLI" : "日期"}
                      </th>
                      {(
                        [
                          ["input", "输入"],
                          ["cacheRead", "缓存读取"],
                          ["output", "输出"],
                          ["reasoning", "推理"],
                          ["calls", "调用"],
                          ["total", "合计"],
                          ["cost", "估算费用"],
                        ] as const
                      ).map(([col, label]) => (
                        <th key={col} className="px-2.5 py-2 text-right font-medium">
                          {pivotTab === "models" ? (
                            <button
                              type="button"
                              onClick={() => setSortCol(col)}
                              className={cn(
                                "inline-flex cursor-pointer items-center gap-0.5 rounded-xs hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
                                sortCol === col && "text-foreground",
                              )}
                            >
                              <span>{label}</span>
                              {sortCol === col && <ArrowDown className="size-3" aria-hidden="true" />}
                            </button>
                          ) : (
                            label
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-oreo-border-subtle">
                    {pivotTab === "models" &&
                      (sortedModels.length === 0 ? (
                        <tr>
                          <td
                            colSpan={8}
                            className="px-3.5 py-8 text-center text-oreo-secondary"
                          >
                            没有匹配「{query}」的模型记录。
                          </td>
                        </tr>
                      ) : (
                        sortedModels.map((m) => (
                          <tr key={m.key} className="hover:bg-oreo-hover">
                            <td className="max-w-[300px] px-3.5 py-2">
                              <div className="flex items-center gap-2">
                                <CliBrandLogo provider={m.provider} size={13} />
                                <span
                                  className="truncate font-mono text-[11.5px] font-medium text-foreground"
                                  title={m.model}
                                >
                                  {m.model}
                                </span>
                              </div>
                            </td>
                            <td className="px-2.5 py-2 text-right text-oreo-secondary">
                              {formatMetricCell(m.input, m.total)}
                            </td>
                            <td className="px-2.5 py-2 text-right text-oreo-secondary">
                              {formatMetricCell(m.cacheRead, m.total)}
                            </td>
                            <td className="px-2.5 py-2 text-right text-oreo-secondary">
                              {formatMetricCell(m.output, m.total)}
                            </td>
                            <td className="px-2.5 py-2 text-right text-oreo-secondary">
                              {formatMetricCell(m.reasoning, m.total)}
                            </td>
                            <td className="px-2.5 py-2 text-right text-oreo-secondary">
                              {formatInt(m.calls)}
                            </td>
                            <td className="px-2.5 py-2 text-right font-semibold text-foreground">
                              {compact(m.total)}
                            </td>
                            <td
                              className="px-2.5 py-2 text-right text-oreo-secondary"
                              title={
                                m.estimatedCost && m.rate
                                  ? formatRateHint(m.rate)
                                  : m.cost != null
                                    ? "来自 CLI 原生账单"
                                    : "暂未收录该模型公开单价"
                              }
                            >
                              {formatCostCell(m.cost, m.estimatedCost, m.partialCost)}
                            </td>
                          </tr>
                        ))
                      ))}

                    {pivotTab === "providers" &&
                      providerSummary.map((row) => (
                        <tr key={row.provider} className="hover:bg-oreo-hover">
                          <td className="px-3.5 py-2.5">
                            <div className="flex items-center gap-2 font-medium text-foreground">
                              <CliBrandLogo provider={row.provider} size={14} />
                              <span>{names[row.provider]}</span>
                            </div>
                          </td>
                          <td className="px-2.5 py-2.5 text-right text-oreo-secondary">
                            {formatMetricCell(row.input, row.total)}
                          </td>
                          <td className="px-2.5 py-2.5 text-right text-oreo-secondary">
                            {formatMetricCell(row.cacheRead, row.total)}
                          </td>
                          <td className="px-2.5 py-2.5 text-right text-oreo-secondary">
                            {formatMetricCell(row.output, row.total)}
                          </td>
                          <td className="px-2.5 py-2.5 text-right text-oreo-secondary">
                            {formatMetricCell(row.reasoning, row.total)}
                          </td>
                          <td className="px-2.5 py-2.5 text-right text-oreo-secondary">
                            {formatInt(row.calls)}
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-semibold text-foreground">
                            {compact(row.total)}
                          </td>
                          <td className="px-2.5 py-2.5 text-right text-oreo-secondary">
                            {formatCostCell(row.cost, row.estimatedCost, row.partialCost)}
                          </td>
                        </tr>
                      ))}

                    {pivotTab === "days" &&
                      activeDaysList.map((d) => (
                        <tr key={d.day} className="hover:bg-oreo-hover">
                          <td className="px-3.5 py-2 font-mono text-[11.5px] font-medium text-foreground">
                            {d.day}
                          </td>
                          <td className="px-2.5 py-2 text-right text-oreo-secondary">
                            {formatMetricCell(d.input, d.total)}
                          </td>
                          <td className="px-2.5 py-2 text-right text-oreo-secondary">
                            {formatMetricCell(d.cacheRead, d.total)}
                          </td>
                          <td className="px-2.5 py-2 text-right text-oreo-secondary">
                            {formatMetricCell(d.output, d.total)}
                          </td>
                          <td className="px-2.5 py-2 text-right text-oreo-secondary">
                            {formatMetricCell(d.reasoning, d.total)}
                          </td>
                          <td className="px-2.5 py-2 text-right text-oreo-secondary">
                            {formatInt(d.calls)}
                          </td>
                          <td className="px-2.5 py-2 text-right font-semibold text-foreground">
                            {compact(d.total)}
                          </td>
                          <td className="px-2.5 py-2 text-right text-oreo-secondary">
                            {formatCostCell(d.cost, d.estimatedCost, d.partialCost)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                  <tfoot>
                    <tr className="usage-hairline-t bg-oreo-elevated font-semibold text-foreground">
                      <td className="px-3.5 py-2.5">合计</td>
                      <td className="px-2.5 py-2.5 text-right">
                        {formatMetricCell(totals.input, totals.total)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right">
                        {formatMetricCell(totals.cacheRead, totals.total)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right">
                        {formatMetricCell(totals.output, totals.total)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right">
                        {formatMetricCell(totals.reasoning, totals.total)}
                      </td>
                      <td className="px-2.5 py-2.5 text-right">{formatInt(totals.calls)}</td>
                      <td className="px-2.5 py-2.5 text-right">{compact(totals.total)}</td>
                      <td className="px-2.5 py-2.5 text-right">
                        {formatCostCell(totals.cost, totals.estimatedCost, totals.partialCost)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>

          <p className="text-[11px] leading-5 text-oreo-tertiary">
            仅统计本机可读取的 CLI 对话日志，未上报指标显示「—」。费用优先采用 CLI 原生账单；未带费用记录的模型按主流公开 API 单价换算等价参考值（以 ~ 标示，悬停模型费用可查看对应单价）
            {totals.partialCost ? "；带 * 表示合计未包含未收录单价的模型" : ""}。
          </p>
        </>
      )}
    </div>
  );
}

function KpiTile({
  label,
  value,
  sub,
  highlight = false,
}: {
  label: string;
  value: string;
  sub: string;
  highlight?: boolean;
}) {
  return (
    <div className="usage-card rounded-xl px-3 py-2.5">
      <div className="text-[11px] text-oreo-tertiary">{label}</div>
      <div
        className={cn(
          "mt-1 text-lg leading-[1.15] font-semibold tracking-[-0.02em]",
          highlight ? "text-status-success" : "text-foreground",
        )}
      >
        {value}
      </div>
      <div className="mt-1 truncate text-[10.5px] text-oreo-tertiary" title={sub}>
        {sub}
      </div>
    </div>
  );
}

function UsageSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="正在加载用量统计">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="usage-card h-[76px] animate-pulse rounded-xl px-3 py-2.5">
            <div className="h-2.5 w-14 rounded bg-oreo-subtle" />
            <div className="mt-2.5 h-5 w-20 rounded bg-oreo-subtle" />
            <div className="mt-2 h-2 w-24 rounded bg-oreo-subtle" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="usage-card h-[94px] animate-pulse rounded-xl" />
        <div className="usage-card h-[94px] animate-pulse rounded-xl" />
      </div>
      <div className="usage-card h-[240px] animate-pulse rounded-xl" />
    </div>
  );
}
