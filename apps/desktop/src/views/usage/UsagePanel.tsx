import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Button, CliBrandLogo, matchesKey } from "@sololab/ui";
import type {
  UsageLimit,
  UsageProvider,
  UsageSnapshot,
} from "@sololab/shared-types";
import { AlignCenter, RefreshCw, Settings, TriangleAlert, X } from "lucide-react";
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
  return (
    <span className="quota-track quota-track--sm">
      <span
        style={{
          width: `${Math.max(0, Math.min(100, l.remaining))}%`,
          background: tone(l.remaining),
        }}
      />
    </span>
  );
}

function AccountBadgeCard({
  p,
  s,
  planOverride,
}: {
  p: UsageProvider;
  s: UsageSnapshot;
  planOverride?: string | null;
}) {
  const effectivePlan = s.plan ?? planOverride ?? null;
  const badge = resolveSubscriptionBadge(p, effectivePlan);
  const showResetMetric = p !== "grok" && s.resets != null;

  return (
    <aside className={`notch-badge-card account-card--${badge.tier}`}>
      <div className="notch-badge-top">
        <b>账户</b>
        <strong className="account-plan" title={effectivePlan ?? badge.planTitle}>
          {badge.planTitle}
        </strong>
      </div>
      {p === "grok" ? (
        <div className="notch-badge-metric">
          <span>按量付费</span>
          <b>{s.payCents == null ? "—" : dollars(s.payCents / 100)}</b>
        </div>
      ) : showResetMetric ? (
        <div className="notch-badge-metric">
          <span>重置次数</span>
          <b>{`${s.resets} 次`}</b>
        </div>
      ) : null}
      <SubscriptionBadge
        provider={p}
        tier={badge.tier}
        label={badge.badgeLabel}
      />
    </aside>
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
        <span>订阅套餐</span>
        <span>5h / 每周</span>
        <span>余量</span>
      </div>
      <div className="notch-overview-rows">
        {providers.slice(0, 3).flatMap((p) => {
          const limits = data[p]?.limits ?? [];
          return [...new Set(limits.map((l) => l.group))].map((group) => {
            const l5 = limits.find((x) => x.group === group && x.minutes === 300);
            const lw = limits.find((x) => x.group === group && x.minutes === 10080);
            const barLimit = l5 ?? lw;
            return (
              <Button
                key={p + group}
                variant="ghost"
                size="sm"
                className="w-full"
                onClick={() => select(p)}
                title={barLimit ? reset(barLimit, now) : undefined}
              >
                <span className="notch-overview-row">
                  <span className="notch-overview-name">
                    <span className="overview-logo">
                      <CliBrandLogo provider={p} size={13} />
                    </span>
                    <span>{p === "agy" ? groupName(group) : names[p]}</span>
                  </span>
                  <span className="notch-overview-pair">
                    <span style={{ color: l5 ? tone(l5.remaining) : undefined }}>
                      {l5 ? percent(l5.remaining) : "—"}
                    </span>
                    <small>/</small>
                    <span style={{ color: lw ? tone(lw.remaining) : undefined }}>
                      {lw ? percent(lw.remaining) : "—"}
                    </span>
                  </span>
                  <span className="notch-overview-bar">
                    {barLimit ? <Meter limit={barLimit} /> : <small>—</small>}
                  </span>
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
  const dates = days(30, now);
  const recent = rows.filter((r) => r.day >= dates[0]);
  const today = rows.filter((r) => r.day === dates[29]);
  const lifetime =
    s.lifetime != null ? s.lifetime : rows.length ? sum(rows, "total") : null;
  const groups = [...new Set(s.limits.map((l) => l.group))];

  return (
    <div className="notch-provider-split">
      <div className="notch-provider-stack">
        {p === "agy" ? (
          groups.map((group) => (
            <div className="notch-agy-group" key={group}>
              <strong className="notch-agy-title">{groupName(group)}</strong>
              <div className="notch-agy-rows">
                {s.limits
                  .filter((l) => l.group === group)
                  .sort((a, b) => a.minutes - b.minutes)
                  .map((l) => (
                    <div
                      className="notch-agy-row"
                      key={l.minutes}
                      title={reset(l, now)}
                    >
                      <span className="notch-agy-period">{period(l.minutes)}</span>
                      <Meter limit={l} />
                      <strong style={{ color: tone(l.remaining) }}>
                        {percent(l.remaining)}
                      </strong>
                    </div>
                  ))}
              </div>
            </div>
          ))
        ) : (
          <>
            <div className="notch-limit-stack">
              {s.limits
                .slice()
                .sort((a, b) => a.minutes - b.minutes)
                .map((l) => (
                  <div className="notch-limit-row" key={l.minutes}>
                    <div className="notch-limit-head">
                      <span>{period(l.minutes)}</span>
                      <small>{reset(l, now)}</small>
                      <strong style={{ color: tone(l.remaining) }}>
                        {percent(l.remaining)}
                      </strong>
                    </div>
                    <Meter limit={l} />
                  </div>
                ))}
            </div>
            <div className="notch-token-strip">
              <div>
                <small>近 1 天</small>
                <b>{compact(today.length ? sum(today, "total") : null)}</b>
              </div>
              <div>
                <small>30 天</small>
                <b>{compact(recent.length ? sum(recent, "total") : null)}</b>
              </div>
              <div>
                <small>累计</small>
                <b>{compact(lifetime)}</b>
              </div>
            </div>
          </>
        )}
      </div>

      <AccountBadgeCard
        p={p}
        s={s}
        planOverride={p === "agy" ? agyPlan : null}
      />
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
  const useAccount = !!account?.daily.length && totals.size === 0;
  const activity = useAccount
    ? new Map(account.daily)
    : account?.daily.length
      ? new Map(account.daily)
      : totals;
  const source = totals.size > 0 ? totals : activity;

  const series = last30.map((d) => source.get(d) ?? null);
  const high = Math.max(1, ...series.map((v) => v ?? 0));
  const peak = Math.max(1, ...activity.values());
  const hasMonth = series.some((v) => v != null);
  const total30d = hasMonth
    ? series.reduce<number>((acc, v) => acc + (v ?? 0), 0)
    : null;
  const total1d = source.get(last30[29]) ?? null;

  return (
    <section className="notch-col notch-col--activity" aria-label="近期用量">
      <div className="notch-activity-stats">
        <div>
          <small>近 30 天用量</small>
          <strong>{compact(total30d)}</strong>
        </div>
        <div className="notch-activity-right">
          <small>近 1 天用量</small>
          <strong>{compact(total1d)}</strong>
        </div>
      </div>

      <div className="notch-bars" aria-hidden="true">
        {series.map((v, i) => (
          <i
            key={last30[i]}
            title={`${last30[i]} · ${compact(v)}`}
            style={{
              height: v == null ? "2px" : `${Math.max(10, (v / high) * 100)}%`,
              opacity: v == null ? 0.14 : 0.28 + (0.72 * v) / high,
            }}
          />
        ))}
      </div>

      <div className="notch-heat" aria-label="近 20 周 Token 活动">
        {recent140.map((d) => {
          const val = activity.get(d);
          const alpha =
            val && val > 0 ? 0.16 + 0.78 * Math.sqrt(val / peak) : 0.075;
          return (
            <i
              key={d}
              title={`${d} · ${compact(val)}`}
              style={{ opacity: alpha }}
            />
          );
        })}
      </div>
    </section>
  );
}

export function UsagePanel() {
  const { data, rows, pending, refresh, warnings, now } = useUsage(true);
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
    <main className="usage-panel" aria-label="SoloLab 用量面板">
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
                  <AlignCenter size={12} aria-hidden="true" />
                  <span>总览</span>
                </>
              ) : (
                <>
                  <span className="segment-logo">
                    <CliBrandLogo provider={t} size={11} />
                  </span>
                  <span>{names[t]}</span>
                </>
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
            size="icon-xs"
            variant="ghost"
            title="刷新"
            aria-label="刷新"
            disabled={!!pending.length}
            onClick={refresh}
          >
            <RefreshCw
              size={13}
              className={pending.length ? "animate-spin" : ""}
            />
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            title="打开用量统计设置"
            aria-label="打开用量统计设置"
            onClick={() => void invoke("open_usage_settings")}
          >
            <Settings size={13} />
          </Button>
          <Button
            size="icon-xs"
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
                : (s?.warnings[0] ?? "暂无订阅额度")}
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
