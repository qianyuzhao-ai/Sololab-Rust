import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Button, CliBrandLogo, matchesKey } from "@sololab/ui";
import type {
  UsageLimit,
  UsageProvider,
  UsageSnapshot,
} from "@sololab/shared-types";
import { LayoutGrid, RefreshCw, Settings, TriangleAlert, X } from "lucide-react";
import {
  SubscriptionBadge,
  resolveSubscriptionBadge,
} from "./SubscriptionBadge";
import {
  compact,
  days,
  dollars,
  groupName,
  names,
  period,
  percent,
  providers,
  reset,
  sum,
  tone,
  useAgyPlanPreference,
  useUsage,
  type Snapshots,
  type Row,
} from "./usage";

type Tab = UsageProvider | "all";
const tabs: Tab[] = ["all", ...providers.slice(0, 3)];

function Meter({ limit: l }: { limit: UsageLimit }) {
  const ratio = Math.max(0, Math.min(100, l.remaining)) / 100;
  return (
    <span className="quota-track quota-track--sm">
      <span
        style={{
          transform: `scaleX(${ratio})`,
          background: tone(l.remaining),
        }}
      />
    </span>
  );
}

function OverviewQuotas({
  data,
  now,
  select,
}: {
  data: Snapshots;
  now: number;
  select: (p: Tab) => void;
}) {
  return (
    <div className="notch-overview">
      <div className="notch-overview-head">
        <span>剩余额度</span>
        <span>5 小时</span>
        <span>每周</span>
      </div>
      <div className="notch-overview-rows">
        {providers.slice(0, 3).flatMap((p) => {
          const limits = data[p]?.limits ?? [];
          return [...new Set(limits.map((l) => l.group))].map((group) => {
            const l5 = limits.find((x) => x.group === group && x.minutes === 300);
            const lw = limits.find((x) => x.group === group && x.minutes === 10080);
            return (
              <Button
                key={p + group}
                variant="ghost"
                size="lg"
                className="w-full"
                onClick={() => select(p)}
              >
                <span className="notch-overview-row">
                  <span className="notch-overview-name">
                    <span className="overview-logo">
                      <CliBrandLogo provider={p} size={13} />
                    </span>
                    <span>{p === "agy" ? groupName(group) : names[p]}</span>
                  </span>
                  {[l5, lw].map((limit, index) => (
                    <span
                      className="notch-quota"
                      key={index}
                      title={limit ? reset(limit, now) : undefined}
                    >
                      <span className="sr-only">{index === 0 ? "5 小时" : "每周"}剩余</span>
                      {limit && <Meter limit={limit} />}
                      <span style={{ color: limit && tone(limit.remaining) }}>
                        {limit ? percent(limit.remaining) : "—"}
                      </span>
                    </span>
                  ))}
                </span>
              </Button>
            );
          });
        })}
      </div>
    </div>
  );
}

function ProviderDetail({
  p,
  s,
  now,
  rows,
  agyPlan,
}: {
  p: UsageProvider;
  s: UsageSnapshot;
  now: number;
  rows: Row[];
  agyPlan: string | null;
}) {
  const plan = s.plan ?? (p === "agy" ? agyPlan : null);
  const badge = resolveSubscriptionBadge(p, plan);
  const lifetime = s.lifetime ?? (rows.length ? sum(rows, "total") : null);
  const limits = [...s.limits].sort((a, b) => a.minutes - b.minutes);
  const groups = [...new Set(limits.map((limit) => limit.group))];

  return (
    <div className="notch-provider">
      <header className="notch-provider-head">
        <strong>{names[p]}</strong>
        {p === "agy" && s.resets != null && (
          <span className="notch-reset-count">重置次数 {s.resets} 次</span>
        )}
        <SubscriptionBadge
          provider={p}
          tier={badge.tier}
          label={plan ? badge.planTitle : badge.badgeLabel}
        />
      </header>

      {p === "agy" ? (
        <div className="notch-models">
          {groups.map((group) => (
            <section className="notch-model" key={group}>
              <h3 title={group}>{groupName(group)}</h3>
              {limits.filter((l) => l.group === group).map((l) => (
                <div className="notch-model-limit" key={l.minutes}>
                  <span>{period(l.minutes)}</span>
                  <strong style={{ color: tone(l.remaining) }}>{percent(l.remaining)}</strong>
                  <Meter limit={l} />
                  <small>{reset(l, now)}</small>
                </div>
              ))}
            </section>
          ))}
        </div>
      ) : (
        <>
          <div className="notch-limits" data-single={limits.length === 1}>
            {limits.map((l) => (
              <div className="notch-limit" key={l.group + l.minutes}>
                <div className="notch-limit-head">
                  <strong style={{ color: tone(l.remaining) }}>{percent(l.remaining)}</strong>
                  <span>{period(l.minutes)}剩余</span>
                  <small>{reset(l, now)}</small>
                </div>
                <Meter limit={l} />
              </div>
            ))}
          </div>
          <footer className="notch-account">
            <span>累计 Token <b>{compact(lifetime)}</b></span>
            {p === "grok" ? (
              <span>按量付费 <b>{s.payCents == null ? "—" : dollars(s.payCents / 100)}</b></span>
            ) : s.resets != null && (
              <span>重置次数 <b>{s.resets} 次</b></span>
            )}
          </footer>
        </>
      )}
    </div>
  );
}

function TokenActivity({
  rows,
  now,
  account,
}: {
  rows: Row[];
  now: number;
  account?: UsageSnapshot;
}) {
  const recent140 = days(140, now);
  const last30 = recent140.slice(-30);
  const totals = new Map<string, number>();
  for (const row of rows) {
    totals.set(row.day, (totals.get(row.day) ?? 0) + row.total);
  }
  const activity = account?.daily.length ? new Map(account.daily) : totals;
  const source = totals.size > 0 ? totals : activity;

  const series = last30.map((d) => source.get(d) ?? null);
  const high = Math.max(1, ...series.map((v) => v ?? 0));
  const peak = Math.max(1, ...activity.values());
  const hasMonth = series.some((v) => v != null);
  const total30d = hasMonth
    ? series.reduce<number>((acc, v) => acc + (v ?? 0), 0)
    : null;
  const total1d = source.get(last30[29]) ?? null;
  // Keep the long view whenever it contains history beyond the past week.
  const showWeek = series.slice(-7).some((v) => (v ?? 0) > 0)
    && !recent140.slice(0, -7).some((day) =>
      (activity.get(day) ?? 0) > 0 || (totals.get(day) ?? 0) > 0
    );

  return (
    <section className="notch-col notch-col--activity" aria-label="近期用量">
      <div className="notch-activity-stats">
        <div>
          <small>近 30 天 Token</small>
          <strong>{compact(total30d)}</strong>
        </div>
        <div className="notch-activity-right">
          <small>今日 Token</small>
          <strong>{compact(total1d)}</strong>
        </div>
      </div>

      {showWeek ? (
        <div className="notch-week" role="group" aria-label="近 7 天每日 Token 用量">
          {last30.slice(-7).map((day) => {
            const value = source.get(day);
            const description = `${day} · ${compact(value)} Token`;
            return (
              <div key={day} title={description} role="img" aria-label={description}>
                <span className="notch-week-track">
                  {value != null && value > 0 && (
                    <span style={{ height: `${(value / high) * 100}%` }} />
                  )}
                </span>
                <span>{day === last30[29] ? "今天" : `${Number(day.slice(-2))} 日`}</span>
              </div>
            );
          })}
        </div>
      ) : (
        <>
          <div className="notch-bars" aria-hidden="true">
            {series.map((v, i) => (
              <i
                key={last30[i]}
                title={`${last30[i]} · ${compact(v)}`}
                style={{
                  height: v == null ? "2px" : `${Math.max(10, (v / high) * 100)}%`,
                  opacity: v == null ? 0.14 : 0.36 + (0.44 * v) / high,
                }}
              />
            ))}
          </div>

          <div className="notch-heat-caption">近 20 周活动</div>
          <div className="notch-heat" aria-label="近 20 周 Token 活动">
            {recent140.map((d) => {
              const val = activity.get(d);
              const alpha =
                val && val > 0 ? 0.12 + 0.58 * Math.sqrt(val / peak) : 0.075;
              return (
                <i
                  key={d}
                  title={`${d} · ${compact(val)}`}
                  style={{ opacity: alpha }}
                />
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

export function UsagePanel() {
  const panel = useRef<HTMLElement>(null);
  // Start keyboard navigation before the tabs, even when AppKit restores a button.
  const focusPanel = useCallback(() => panel.current?.focus({ preventScroll: true }), []);
  const { data, rows, pending, refresh, warnings, now } = useUsage(true, focusPanel);
  const { agyPlan } = useAgyPlanPreference();
  const [tab, select] = useState<Tab>("all");
  const s = tab === "all" ? undefined : data[tab];
  const updated =
    s?.updated ??
    Math.max(0, ...Object.values(data).map((item) => item.updated));
  const hasAnyLimits = Object.values(data).some((v) => v.limits.length > 0);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (matchesKey("hideUsage", e)) void invoke("hide_usage_panel");
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  return (
    <main ref={panel} tabIndex={-1} className="usage-panel" aria-label="SoloLab 用量面板">
      {/* Top bezel bar: left tabs & right actions clear the centered hardware notch */}
      <header className="notch-top-bar">
        <nav className="notch-tabs" aria-label="服务切换">
          {tabs.map((t) => (
            <Button
              key={t}
              variant="ghost"
              size="xs"
              aria-pressed={tab === t}
              onClick={() => select(t)}
            >
              {t === "all" ? (
                <>
                  <LayoutGrid size={12} aria-hidden="true" />
                  <span>总览</span>
                </>
              ) : (
                <span>{names[t]}</span>
              )}
            </Button>
          ))}
        </nav>

        <div className="notch-actions">
          <small className="notch-updated">
            {updated
              ? new Date(updated * 1000).toLocaleTimeString("zh-CN", {
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : "—"}
          </small>
          {!!warnings.length && (
            <span
              className="usage-warning"
              role="img"
              aria-label={warnings.join("，")}
              title={warnings.join("\n")}
            >
              <TriangleAlert size={13} />
            </span>
          )}
          <Button
            size="icon-sm"
            variant="ghost"
            title="刷新"
            aria-label="刷新"
            disabled={!!pending.length}
            onClick={refresh}
          >
            <RefreshCw
              size={13}
              className={pending.length ? "motion-safe:animate-spin" : ""}
            />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            title="打开用量统计设置"
            aria-label="打开用量统计设置"
            onClick={() => void invoke("open_usage_settings")}
          >
            <Settings size={13} />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            title="收起 (Esc)"
            aria-label="收起用量面板"
            onClick={() => void invoke("hide_usage_panel")}
          >
            <X size={13} />
          </Button>
        </div>
      </header>

      {/* Borderless 2-Column Panoramic Deck */}
      <div className="notch-deck">
        <section className="notch-col notch-col--quotas" aria-label="配额剩余">
          {tab === "all" && hasAnyLimits ? (
            <OverviewQuotas data={data} now={now} select={select} />
          ) : tab !== "all" && s?.limits.length ? (
            <ProviderDetail
              p={tab}
              s={s}
              now={now}
              rows={rows.filter((r) => r.provider === tab)}
              agyPlan={agyPlan}
            />
          ) : (
            <div className="usage-empty">
              {(tab === "all" ? pending.length > 0 : pending.includes(tab))
                ? "正在读取本地 CLI…"
                : (s?.warnings[0] ?? "暂无额度数据，请登录对应 CLI 后刷新")}
            </div>
          )}
        </section>

        <TokenActivity
          rows={tab === "all" ? rows : rows.filter((r) => r.provider === tab)}
          now={now}
          account={s}
        />
      </div>
    </main>
  );
}
