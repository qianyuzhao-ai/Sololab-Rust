import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Button, CliBrandLogo, matchesKey, SegmentedControl } from "@sololab/ui";
import type {
  UsageLimit,
  UsageProvider,
  UsageSnapshot,
} from "@sololab/shared-types";
import { AlignCenter, RefreshCw, Settings, TriangleAlert } from "lucide-react";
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
  optional,
  period,
  percent,
  price,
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

function Meter({
  limit: l,
  size = "md",
}: {
  limit: UsageLimit;
  size?: "sm" | "md" | "hero";
}) {
  return (
    <span className={`quota-track quota-track--${size}`}>
      <span
        style={{ width: l.remaining + "%", background: tone(l.remaining) }}
      />
    </span>
  );
}

function groupSubtitle(group: string) {
  return groupName(group) !== group
    ? group.replace(/ models/i, "").replace(" and ", " / ")
    : "";
}

/** Exported for UsageSettings detail view. */
export function QuotaGroups({
  limits,
  now,
}: {
  limits: UsageLimit[];
  now: number;
}) {
  const groups = [...new Set(limits.map((l) => l.group))];
  return (
    <div className="quota-groups">
      {groups.map((group) => (
        <section key={group}>
          <header>
            <strong>{groupName(group)}</strong>
            <small>{groupSubtitle(group)}</small>
          </header>
          {limits
            .filter((l) => l.group === group)
            .sort((a, b) => a.minutes - b.minutes)
            .map((l) => (
              <div className="quota-window" key={l.minutes}>
                <header>
                  <b>{period(l.minutes)}</b>
                  <small>{reset(l, now)}</small>
                  <strong style={{ color: tone(l.remaining) }}>
                    {percent(l.remaining)}
                  </strong>
                </header>
                <Meter limit={l} />
              </div>
            ))}
        </section>
      ))}
    </div>
  );
}

function AccountCard({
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
    <aside className={`account-card account-card--${badge.tier}`}>
      <b>账户</b>
      <strong className="account-plan" title={effectivePlan ?? badge.planTitle}>
        {badge.planTitle}
      </strong>
      {p === "grok" ? (
        <div className="account-metric">
          <span>按量付费</span>
          <b>{s.payCents == null ? "—" : dollars(s.payCents / 100)}</b>
        </div>
      ) : showResetMetric ? (
        <div className="account-metric">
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

function Overview({
  data,
  now,
  select,
}: {
  data: Snapshots;
  now: number;
  select: (p: Tab) => void;
}) {
  const columns = [
    ...new Set([
      300,
      10080,
      ...Object.values(data).flatMap((s) => s.limits.map((l) => l.minutes)),
    ]),
  ].sort((a, b) => a - b);
  const grid = {
    gridTemplateColumns: "1.2fr repeat(" + columns.length + ",1fr)",
  };
  return (
    <section className="quota-overview">
      <header style={grid}>
        <strong>订阅套餐</strong>
        {columns.map((m) => (
          <small key={m}>{period(m)}剩余</small>
        ))}
      </header>
      <div className="quota-overview-rows">
        {providers.slice(0, 3).flatMap((p) => {
          const limits = data[p]?.limits ?? [];
          return [...new Set(limits.map((l) => l.group))].map((group) => (
            <Button variant="ghost" key={p + group} onClick={() => select(p)}>
              <span className="quota-detail" style={grid}>
                <b>
                  <span className="overview-logo">
                    <CliBrandLogo provider={p} size={15} />
                  </span>
                  {p === "agy" ? groupName(group) : names[p]}
                </b>
                {columns.map((minutes) => {
                  const l = limits.find(
                    (x) => x.group === group && x.minutes === minutes,
                  );
                  return l ? (
                    <span
                      key={minutes}
                      title={reset(l, now)}
                      style={{ color: tone(l.remaining) }}
                    >
                      <Meter limit={l} />
                      <span>{percent(l.remaining)}</span>
                    </span>
                  ) : (
                    <small key={minutes}>—</small>
                  );
                })}
              </span>
            </Button>
          ));
        })}
      </div>
    </section>
  );
}

function AgyQuota({
  s,
  now,
  agyPlan,
}: {
  s: UsageSnapshot;
  now: number;
  agyPlan: string | null;
}) {
  const groups = [...new Set(s.limits.map((l) => l.group))];
  return (
    <section className="quota-account">
      <div className="agy-groups">
        {groups.map((group) => (
          <div className="agy-group" key={group}>
            <header className="agy-group-head">
              <strong>{groupName(group)}</strong>
              <small>{groupSubtitle(group)}</small>
            </header>
            <div className="agy-windows">
              {s.limits
                .filter((l) => l.group === group)
                .sort((a, b) => a.minutes - b.minutes)
                .map((l) => (
                  <div className="agy-window" key={l.minutes}>
                    <div className="agy-window-head">
                      <span>{period(l.minutes)}</span>
                      <strong style={{ color: tone(l.remaining) }}>
                        {percent(l.remaining)}
                      </strong>
                    </div>
                    <Meter limit={l} size="sm" />
                    <small>{reset(l, now)}</small>
                  </div>
                ))}
            </div>
          </div>
        ))}
      </div>
      <AccountCard p="agy" s={s} planOverride={agyPlan} />
    </section>
  );
}

function Account({
  p,
  s,
  now,
  rows,
}: {
  p: UsageProvider;
  s: UsageSnapshot;
  now: number;
  rows: Row[];
}) {
  const l = s.limits.find((x) => x.minutes === 10080) ?? s.limits[0];
  const dates = days(30, now);
  const recent = rows.filter((r) => r.day >= dates[0]);
  const today = rows.filter((r) => r.day === dates[29]);
  const lifetime =
    s.lifetime != null ? s.lifetime : rows.length ? sum(rows, "total") : null;

  return (
    <section className="quota-account">
      <div className="quota-account-main">
        {s.limits.length > 1 ? (
          <div className="quota-minis">
            {s.limits
              .slice()
              .sort((a, b) => a.minutes - b.minutes)
              .map((q) => (
                <div className="quota-mini" key={q.minutes}>
                  <header>
                    <b>{period(q.minutes)}额度</b>
                    <small>{reset(q, now)}</small>
                    <strong style={{ color: tone(q.remaining) }}>
                      {percent(q.remaining)}
                    </strong>
                  </header>
                  <Meter limit={q} />
                </div>
              ))}
          </div>
        ) : (
          <div className="quota-hero">
            <header className="quota-hero-head">
              <b>{period(l.minutes)}额度</b>
              <small>{reset(l, now)}</small>
            </header>
            <header className="quota-large">
              <strong style={{ color: tone(l.remaining) }}>
                {percent(l.remaining)}
              </strong>
              <span>剩余</span>
              <small>已用 {percent(100 - l.remaining)}</small>
            </header>
            <Meter limit={l} size="hero" />
          </div>
        )}
        <div className="token-totals">
          {(
            [
              ["近 1 天 Tokens", today.length ? sum(today, "total") : null],
              ["30 天 Tokens", recent.length ? sum(recent, "total") : null],
              ["累计 Tokens", lifetime],
            ] as const
          ).map(([label, v]) => (
            <div key={label}>
              <small>{label}</small>
              <b>{compact(v)}</b>
            </div>
          ))}
        </div>
      </div>
      <AccountCard p={p} s={s} />
    </section>
  );
}

function Activity({
  rows,
  now,
  account,
}: {
  rows: Row[];
  now: number;
  account?: UsageSnapshot;
}) {
  const dates = days(280, now);
  const recent = dates.slice(-30);
  const month = rows.filter((r) => r.day >= recent[0]);
  const today = month.filter((r) => r.day === recent[29]);
  const totals = new Map<string, number>();
  for (const row of rows) {
    totals.set(row.day, (totals.get(row.day) ?? 0) + row.total);
  }
  const useAccount = !!account?.daily.length;
  const activity = useAccount ? new Map(account.daily) : totals;
  const costs = recent.map((d) =>
    optional(
      month.filter((r) => r.day === d),
      "cost",
    ),
  );
  const hasCosts = costs.some((v) => v != null);
  const series = hasCosts ? costs : recent.map((d) => totals.get(d) ?? null);
  const high = Math.max(1, ...series.map((v) => v ?? 0));
  const peak = Math.max(1, ...activity.values());
  const hasData = totals.size > 0;

  return (
    <>
      <section className="quota-cost">
        <div className="quota-cost-stat">
          <b>{hasCosts ? "成本估算" : "本机用量"}</b>
          <strong>
            {hasCosts
              ? price(month)
              : hasData
                ? compact(series.reduce<number>((n, v) => n + (v ?? 0), 0))
                : "—"}
          </strong>
          <small>近 30 天</small>
        </div>
        <div className="cost-bars">
          {series.map((v, i) => (
            <i
              key={i}
              title={recent[i] + " · " + (hasCosts ? dollars(v) : compact(v))}
              style={{
                height:
                  v == null ? "3px" : Math.max(7, (v / high) * 100) + "%",
                opacity: v == null ? 0.14 : 0.28 + (0.72 * v) / high,
              }}
            />
          ))}
        </div>
        <div className="quota-cost-stat quota-cost-stat--right">
          <small>近 1 天</small>
          <strong>{hasCosts ? price(today) : compact(series[29])}</strong>
          <small>{hasCosts ? "估算值" : "Tokens"}</small>
        </div>
      </section>
      <section className="usage-heat">
        <header className="heat-title">
          <strong>Token 活动</strong>
          <div className="heat-legend">
            <small>{useAccount ? "账户统计可能延迟 · " : ""}少</small>
            <div className="heat-swatches">
              {[0.08, 0.22, 0.42, 0.68, 0.94].map((alpha, idx) => (
                <i
                  key={idx}
                  style={{ opacity: alpha }}
                />
              ))}
            </div>
            <small>多</small>
          </div>
        </header>
        <div className="token-heat">
          {dates.map((d) => {
            const value = activity.get(d);
            const alpha =
              value && value > 0
                ? 0.14 + 0.8 * Math.sqrt(value / peak)
                : 0.065;
            return (
              <i
                key={d}
                title={d + " · " + compact(value)}
                style={{ opacity: alpha }}
              />
            );
          })}
        </div>
        <div className="heat-months">
          {dates.map((d, i) =>
            d.endsWith("-01") && i < 267 ? (
              <small key={d} style={{ left: Math.floor(i / 7) * 2.5 + "%" }}>
                {Number(d.slice(5, 7))}月
              </small>
            ) : null,
          )}
        </div>
      </section>
    </>
  );
}

export function UsagePanel() {
  const { data, rows, pending, refresh, warnings, now } = useUsage(true);
  const { agyPlan } = useAgyPlanPreference();
  const [tab, select] = useState<Tab>("all");
  const s = tab === "all" ? undefined : data[tab];
  const updated =
    s?.updated ?? Math.max(0, ...Object.values(data).map((item) => item.updated));

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (matchesKey("hideUsage", e)) void invoke("hide_usage_panel");
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  return (
    <main className="usage-panel">
      <nav aria-label="服务切换">
        <SegmentedControl
          label="服务"
          value={tab}
          onValueChange={select}
          options={tabs.map((t) => [
            t,
            t === "all" ? (
              <><AlignCenter size={14} aria-hidden="true" />总览</>
            ) : (
              <>
                <span className="segment-logo">
                  <CliBrandLogo provider={t} size={13} />
                </span>
                {names[t]}
              </>
            ),
          ] as const)}
        />
      </nav>

      <div className="quota-slot">
        {tab === "all" && Object.values(data).some((v) => v.limits.length) ? (
          <Overview data={data} now={now} select={select} />
        ) : tab !== "all" && s?.limits.length ? (
          tab === "agy" ? (
            <AgyQuota s={s} now={now} agyPlan={agyPlan} />
          ) : (
            <Account
              p={tab}
              s={s}
              now={now}
              rows={rows.filter((r) => r.provider === tab)}
            />
          )
        ) : (
          <div className="usage-empty">
            {(tab === "all" ? pending.length > 0 : pending.includes(tab))
              ? "正在读取本地 CLI…"
              : (s?.warnings[0] ?? "暂无订阅额度")}
          </div>
        )}
      </div>

      <Activity
        rows={tab === "all" ? rows : rows.filter((r) => r.provider === tab)}
        now={now}
        account={s}
      />

      <footer className="usage-footer">
        <small>
          {updated
            ? "更新于 " +
              new Date(updated * 1000).toLocaleTimeString("zh-CN", {
                hour: "2-digit",
                minute: "2-digit",
              })
            : "尚未更新"}
        </small>
        <div className="usage-footer-actions">
          {!!warnings.length && (
            <span className="usage-warning" role="img" aria-label={warnings.join("，")} title={warnings.join("\n")}>
              <TriangleAlert size={14} />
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
              size={16}
              className={pending.length ? "animate-spin" : ""}
            />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            title="打开用量统计设置"
            aria-label="打开用量统计设置"
            onClick={() => void invoke("open_usage_settings")}
          >
            <Settings size={18} />
          </Button>
        </div>
      </footer>
    </main>
  );
}
