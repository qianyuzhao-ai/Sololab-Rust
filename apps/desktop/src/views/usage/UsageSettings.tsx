import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  Check,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import {
  Button, Chip, CliBrandLogo, cn, Progress, SearchField, SegmentedControl, Sparkline,
  Tabs, TabsContent, TabsList, TabsTrigger,
} from "@sololab/ui";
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
const pivotTabs = ["models", "providers", "days"] as const;
type PivotTab = (typeof pivotTabs)[number];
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

  const renderTable = () =>
    scopedRows.length === 0 ? (
      <div className="px-4 py-10 text-center text-caption text-content-secondary">
        所选周期与 CLI 组合下暂无 Token 消耗记录。
      </div>
    ) : (
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-caption">
          <thead>
            <tr className="usage-hairline-b bg-surface-panel text-meta font-medium text-content-tertiary">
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
                <th
                  key={col}
                  className="px-2.5 py-2 text-right font-medium"
                  aria-sort={pivotTab === "models" && sortCol === col ? "descending" : undefined}
                >
                  {pivotTab === "models" ? (
                    <Button variant="ghost" size="xs" onClick={() => setSortCol(col)}>
                      <span>{label}</span>
                      {sortCol === col && <ArrowDown className="size-3" aria-hidden="true" />}
                    </Button>
                  ) : (
                    label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {pivotTab === "models" &&
              (sortedModels.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-3.5 py-8 text-center text-content-secondary"
                  >
                    没有匹配「{query}」的模型记录。
                  </td>
                </tr>
              ) : (
                sortedModels.map((m) => (
                  <tr key={m.key} className="hover:bg-hover">
                    <td className="max-w-75 px-3.5 py-2">
                      <div className="flex items-center gap-2">
                        <CliBrandLogo provider={m.provider} size={13} />
                        <span
                          className="truncate font-mono text-caption font-medium text-content-primary"
                          title={m.model}
                        >
                          {m.model}
                        </span>
                      </div>
                    </td>
                    <td className="px-2.5 py-2 text-right text-content-secondary">
                      {formatMetricCell(m.input, m.total)}
                    </td>
                    <td className="px-2.5 py-2 text-right text-content-secondary">
                      {formatMetricCell(m.cacheRead, m.total)}
                    </td>
                    <td className="px-2.5 py-2 text-right text-content-secondary">
                      {formatMetricCell(m.output, m.total)}
                    </td>
                    <td className="px-2.5 py-2 text-right text-content-secondary">
                      {formatMetricCell(m.reasoning, m.total)}
                    </td>
                    <td className="px-2.5 py-2 text-right text-content-secondary">
                      {formatInt(m.calls)}
                    </td>
                    <td className="px-2.5 py-2 text-right font-semibold text-content-primary">
                      {compact(m.total)}
                    </td>
                    <td
                      className="px-2.5 py-2 text-right text-content-secondary"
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
                <tr key={row.provider} className="hover:bg-hover">
                  <td className="px-3.5 py-2.5">
                    <div className="flex items-center gap-2 font-medium text-content-primary">
                      <CliBrandLogo provider={row.provider} size={14} />
                      <span>{names[row.provider]}</span>
                    </div>
                  </td>
                  <td className="px-2.5 py-2.5 text-right text-content-secondary">
                    {formatMetricCell(row.input, row.total)}
                  </td>
                  <td className="px-2.5 py-2.5 text-right text-content-secondary">
                    {formatMetricCell(row.cacheRead, row.total)}
                  </td>
                  <td className="px-2.5 py-2.5 text-right text-content-secondary">
                    {formatMetricCell(row.output, row.total)}
                  </td>
                  <td className="px-2.5 py-2.5 text-right text-content-secondary">
                    {formatMetricCell(row.reasoning, row.total)}
                  </td>
                  <td className="px-2.5 py-2.5 text-right text-content-secondary">
                    {formatInt(row.calls)}
                  </td>
                  <td className="px-2.5 py-2.5 text-right font-semibold text-content-primary">
                    {compact(row.total)}
                  </td>
                  <td className="px-2.5 py-2.5 text-right text-content-secondary">
                    {formatCostCell(row.cost, row.estimatedCost, row.partialCost)}
                  </td>
                </tr>
              ))}

            {pivotTab === "days" &&
              activeDaysList.map((d) => (
                <tr key={d.day} className="hover:bg-hover">
                  <td className="px-3.5 py-2 font-mono text-caption font-medium text-content-primary">
                    {d.day}
                  </td>
                  <td className="px-2.5 py-2 text-right text-content-secondary">
                    {formatMetricCell(d.input, d.total)}
                  </td>
                  <td className="px-2.5 py-2 text-right text-content-secondary">
                    {formatMetricCell(d.cacheRead, d.total)}
                  </td>
                  <td className="px-2.5 py-2 text-right text-content-secondary">
                    {formatMetricCell(d.output, d.total)}
                  </td>
                  <td className="px-2.5 py-2 text-right text-content-secondary">
                    {formatMetricCell(d.reasoning, d.total)}
                  </td>
                  <td className="px-2.5 py-2 text-right text-content-secondary">
                    {formatInt(d.calls)}
                  </td>
                  <td className="px-2.5 py-2 text-right font-semibold text-content-primary">
                    {compact(d.total)}
                  </td>
                  <td className="px-2.5 py-2 text-right text-content-secondary">
                    {formatCostCell(d.cost, d.estimatedCost, d.partialCost)}
                  </td>
                </tr>
              ))}
          </tbody>
          <tfoot>
            <tr className="usage-hairline-t bg-surface-panel font-semibold text-content-primary">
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
    );

  return (
    <div className="usage-console flex flex-col gap-4 pt-2 text-ui text-content-primary tabular-nums">
      {/* Unified Command Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-title text-balance text-content-primary">
            用量统计
          </h1>
          <span className="text-caption text-content-tertiary">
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
                <Chip key={p} size="sm" selected={on} onClick={() => toggleProvider(p)}>
                  <CliBrandLogo provider={p} size={13} />
                  <span>{names[p]}</span>
                  <Check className={cn("size-3", !on && "invisible")} aria-hidden="true" />
                </Chip>
              );
            })}
          </div>

          <span className="hidden h-4 w-px bg-line-subtle @3xl/prefs:block" aria-hidden="true" />

          <SegmentedControl
            label="统计周期"
            size="sm"
            value={range}
            onValueChange={(id) => {
              setRange(id);
              setInspectedDay(null);
            }}
            options={TIME_RANGE_OPTIONS.map(({ id, label }) => [id, label] as const)}
          />
          <Button
            variant="outline"
            size="sm"
            disabled={pending.length > 0}
            onClick={refresh}
            aria-label="刷新统计数据"
          >
            <RefreshCw
              className={cn("size-3.5", pending.length > 0 && "animate-spin")}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>刷新</span>
          </Button>
        </div>
      </header>

      {/* Inline Warnings Strip */}
      {scopedWarnings.length > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-panel border border-status-warning/30 bg-status-warning-subtle/60 px-3 py-2 text-caption text-content-secondary"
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
        <section className="usage-card flex min-h-85 flex-col items-center justify-center rounded-panel p-10 text-center">
          <SlidersHorizontal
            className="mb-3 size-6 text-content-tertiary"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <h2 className="text-body font-semibold text-content-primary">暂无本地 Token 消耗记录</h2>
          <p className="mt-1.5 max-w-sm text-caption leading-5 text-pretty text-content-secondary">
            SoloLab 会读取本机 Codex、Antigravity、Grok 与 Pi 的对话日志。完成任意一次会话后刷新，即可按模型、日期与 CLI 交叉统计。
          </p>
          <Button disabled={pending.length > 0} onClick={refresh} className="mt-4">
            <RefreshCw
              className={cn("size-3.5", pending.length > 0 && "animate-spin")}
              aria-hidden="true"
            />
            <span>扫描本地日志</span>
          </Button>
        </section>
      ) : (
        <>
          {/* 5-Column KPI Ribbon */}
          <section aria-label="核心 Token 指标" className="grid grid-cols-6 gap-2.5 @3xl/prefs:grid-cols-5">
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
            className="grid grid-cols-1 gap-2.5 @3xl/prefs:grid-cols-2"
          >
            <div className="usage-card flex flex-col justify-between gap-2 rounded-panel px-3.5 py-3">
              <div className="flex items-center justify-between gap-2 text-meta text-content-tertiary">
                <span className="font-medium text-content-primary">每日速率走势</span>
                <span className="truncate">
                  {activeSparkDay
                    ? `${activeSparkDay.day} · ${compact(activeSparkDay.total)} Token · ${formatInt(activeSparkDay.calls)} 次`
                    : `${formatShortDate(sparkDays[0]?.day ?? "")} – ${formatShortDate(sparkDays[sparkDays.length - 1]?.day ?? "")}`}
                </span>
              </div>
              <Sparkline
                aria-label="每日消耗柱状图"
                points={sparkDays.map((day) => ({
                  id: day.day,
                  value: day.total,
                  label: `${day.day}，消耗 ${compact(day.total)} Token，${formatInt(day.calls)} 次`,
                }))}
                value={inspectedDay}
                onValueChange={setInspectedDay}
              />
            </div>

            <div className="usage-card flex flex-col justify-between gap-2 rounded-panel px-3.5 py-3">
              <div className="flex items-center justify-between text-meta">
                <span className="font-medium text-content-primary">已选 CLI 份额</span>
                <span className="text-content-tertiary">
                  {enabled.size} / {providers.length} 已选
                </span>
              </div>
              <div className="flex flex-col gap-1.5">
                {providerSummary.map((row) => {
                  const share = totals.total > 0 ? (row.total / totals.total) * 100 : 0;
                  return (
                    <div key={row.provider} className="flex items-center gap-2 text-meta">
                      <span className="w-20 truncate text-content-secondary">
                        {names[row.provider]}
                      </span>
                      <Progress
                        size="sm"
                        className="flex-1"
                        aria-label={`${names[row.provider]} 份额`}
                        value={share}
                      />
                      <span className="w-12 text-right font-medium text-content-primary">
                        {compact(row.total)}
                      </span>
                      <span className="w-10 text-right text-content-tertiary">
                        {percent(share)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Full-Width Multi-Dimension Pivot Table */}
          <section aria-label="多维透视表" className="usage-card overflow-hidden rounded-panel">
            <Tabs value={pivotTab} onValueChange={(value) => setPivotTab(value as PivotTab)}>
              <div className="usage-hairline-b flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <TabsList aria-label="数据维度" size="sm">
                    <TabsTrigger value="models">按模型 ({sortedModels.length})</TabsTrigger>
                    <TabsTrigger value="providers">按 CLI ({providerSummary.length})</TabsTrigger>
                    <TabsTrigger value="days">按日期 ({activeDaysList.length})</TabsTrigger>
                  </TabsList>
                  <SegmentedControl
                    label="显示单位"
                    size="sm"
                    options={[["count", "数值"], ["share", "行内占比 %"]]}
                    value={unitMode}
                    onValueChange={setUnitMode}
                  />
                </div>
                {pivotTab === "models" && (
                  <SearchField
                    className="w-48"
                    fieldSize="sm"
                    spellCheck={false}
                    autoComplete="off"
                    value={query}
                    onValueChange={setQuery}
                    placeholder="过滤模型…"
                    aria-label="过滤模型"
                    clearLabel="清空过滤"
                  />
                )}
              </div>

              {pivotTabs.map((value) => (
                <TabsContent key={value} value={value}>
                  {pivotTab === value && renderTable()}
                </TabsContent>
              ))}
            </Tabs>
          </section>

          <p className="text-meta leading-5 text-content-tertiary">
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
    <div className="usage-card col-span-2 min-w-0 rounded-panel px-3 py-2.5 nth-last-[-n+2]:col-span-3 @3xl/prefs:col-span-1 @3xl/prefs:nth-last-[-n+2]:col-span-1">
      <div className="text-meta text-content-tertiary">{label}</div>
      <div
        className={cn(
          "mt-1 text-lead tabular-nums",
          highlight ? "text-status-success" : "text-content-primary",
        )}
      >
        {value}
      </div>
      <div className="mt-1 truncate text-meta text-content-tertiary" title={sub}>
        {sub}
      </div>
    </div>
  );
}

function UsageSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="正在加载用量统计">
      <div className="grid grid-cols-6 gap-2.5 @3xl/prefs:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="usage-card h-19 animate-pulse rounded-panel px-3 py-2.5">
            <div className="h-2.5 w-14 rounded-tiny bg-surface-muted" />
            <div className="mt-2.5 h-5 w-20 rounded-tiny bg-surface-muted" />
            <div className="mt-2 h-2 w-24 rounded-tiny bg-surface-muted" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-2.5 @3xl/prefs:grid-cols-2">
        <div className="usage-card h-23.5 animate-pulse rounded-panel" />
        <div className="usage-card h-23.5 animate-pulse rounded-panel" />
      </div>
      <div className="usage-card h-60 animate-pulse rounded-panel" />
    </div>
  );
}
