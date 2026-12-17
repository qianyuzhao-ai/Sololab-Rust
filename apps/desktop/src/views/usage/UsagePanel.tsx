import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { CliBrandLogo } from "@sololab/ui";
import type {
  UsageLimit,
  UsageProvider,
  UsageSnapshot,
} from "@sololab/shared-types";
import { AlignCenter, RefreshCw, Settings, TriangleAlert } from "lucide-react";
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
  useUsage,
  type Snapshots,
  type Row,
} from "./usage";

type Tab = UsageProvider | "all";
const tabs: Tab[] = ["all", ...providers.slice(0, 3)];
function Meter({ limit: l }: { limit: UsageLimit }) {
  return (
    <span className="quota-track">
      <span
        style={{ width: l.remaining + "%", background: tone(l.remaining) }}
      />
    </span>
  );
}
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
            <small>
              {groupName(group) !== group
                ? group.replace(/ models/i, "").replace(" and ", " / ")
                : ""}
            </small>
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
      {providers.slice(0, 3).flatMap((p) => {
        const limits = data[p]?.limits ?? [];
        return [...new Set(limits.map((l) => l.group))].map((group) => (
          <button key={p + group} onClick={() => select(p)} style={grid}>
            <b>
              <CliBrandLogo provider={p} size={18} />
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
                  {percent(l.remaining)}
                </span>
              ) : (
                <small key={minutes}>—</small>
              );
            })}
          </button>
        ));
      })}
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
  const l = s.limits.find((l) => l.minutes === 10080) ?? s.limits[0];
  const dates = days(30, now);
  const recent = rows.filter((r) => r.day >= dates[0]);
  const today = rows.filter((r) => r.day === dates[29]);
  return (
    <section className="quota-account">
      <div>
        {s.limits.length > 1 ? (
          s.limits.map((q) => (
            <div className="quota-mini" key={q.minutes}>
              <header>
                {period(q.minutes)}额度<small>{reset(q, now)}</small>
                <strong style={{ color: tone(q.remaining) }}>
                  {percent(q.remaining)}
                </strong>
              </header>
              <Meter limit={q} />
            </div>
          ))
        ) : (
          <>
            <header>
              <b>{period(l.minutes)}额度</b>
              <small>{reset(l, now)}</small>
            </header>
            <header className="quota-large">
              <strong style={{ color: tone(l.remaining) }}>
                {percent(l.remaining)}
              </strong>
              剩余<small>已用 {percent(100 - l.remaining)}</small>
            </header>
            <Meter limit={l} />
          </>
        )}
        <div className="token-totals">
          {[
            ["本机今日", today.length ? sum(today, "total") : null],
            ["本机 30 天", recent.length ? sum(recent, "total") : null],
            ...(s.lifetime != null ? [["账户累计", s.lifetime] as const] : []),
          ].map(([label, v]) => (
            <div key={label}>
              <small>{label}</small>
              <b>{compact(v as number)}</b>
            </div>
          ))}
        </div>
      </div>
      <aside>
        <b>账户</b>
        <strong>{s.plan ?? "—"}</strong>
        {p === "grok" ? (
          <>
            <header>
              额度周期<b>{period(l.minutes)}</b>
            </header>
            <header>
              按量付费
              <b>{s.payCents == null ? "—" : dollars(s.payCents / 100)}</b>
            </header>
          </>
        ) : (
          <>
            <header>
              积分<b>{s.credits ?? "—"}</b>
            </header>
            <header>
              额度重置<b>{s.resets == null ? "—" : s.resets + " 次"}</b>
            </header>
          </>
        )}
      </aside>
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
  const dates = days(280, now),
    recent = dates.slice(-30),
    month = rows.filter((r) => r.day >= recent[0]),
    today = month.filter((r) => r.day === recent[29]);
  const totals = new Map<string, number>();
  for (const row of rows)
    totals.set(row.day, (totals.get(row.day) ?? 0) + row.total);
  const useAccount = !!account?.daily.length;
  const activity = useAccount ? new Map(account.daily) : totals;
  const costs = recent.map((d) =>
    optional(
      month.filter((r) => r.day === d),
      "cost",
    ),
  );
  const hasCosts = costs.some((v) => v != null),
    series = hasCosts ? costs : recent.map((d) => totals.get(d) ?? null);
  const high = Math.max(1, ...series.map((v) => v ?? 0)),
    peak = Math.max(1, ...activity.values());
  const hasData = totals.size > 0;
  return (
    <>
      <div className="quota-cost">
        <div>
          <b>{hasCosts ? "估算成本" : "本机用量"}</b>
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
                height: v == null ? 2 : Math.max(3, (v / high) * 100) + "%",
                opacity: v == null ? 0.08 : 0.27 + (0.73 * v) / high,
              }}
            />
          ))}
        </div>
        <div>
          <small>今天</small>
          <strong>{hasCosts ? price(today) : compact(series[29])}</strong>
          <small>{hasCosts ? "估算值" : "Tokens"}</small>
        </div>
      </div>
      <header className="heat-title">
        <strong>Token 活动</strong>
        <small>{useAccount ? "账户统计可能延迟 · " : ""}少</small>
        {[0, 0.2, 0.45, 0.72, 1].map((v) => (
          <i key={v} style={{ opacity: 0.1 + 0.9 * v }} />
        ))}
        <small>多</small>
      </header>
      <div className="token-heat">
        {dates.map((d) => {
          const value = activity.get(d);
          return (
            <i
              key={d}
              title={d + " · " + compact(value)}
              style={{ opacity: 0.085 + 0.9 * Math.sqrt((value ?? 0) / peak) }}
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
    </>
  );
}
export function UsagePanel() {
  const { data, rows, pending, refresh, warnings, now } = useUsage(true);
  const [tab, select] = useState<Tab>("all");
  const s = tab === "all" ? undefined : data[tab],
    updated =
      s?.updated ?? Math.max(0, ...Object.values(data).map((s) => s.updated));
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") void invoke("hide_usage_panel");
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return (
    <main className="usage-panel">
      <h1>用量统计</h1>
      <nav>
        {tabs.map((t) => (
          <button key={t} aria-pressed={t === tab} onClick={() => select(t)}>
            {t === "all" ? (
              <>
                <AlignCenter size={14} />
                总览
              </>
            ) : (
              <>
                <span>
                  <CliBrandLogo provider={t} size={13} className="!invert-0" />
                </span>
                {names[t]}
              </>
            )}
          </button>
        ))}
      </nav>
      <div className="quota-slot">
        {tab === "all" && Object.values(data).some((v) => v.limits.length) ? (
          <Overview data={data} now={now} select={select} />
        ) : tab !== "all" && s?.limits.length ? (
          <>
            <header className="quota-heading">
              <CliBrandLogo provider={tab} size={20} />
              {names[tab]}
              {tab === "agy" && <small>剩余额度</small>}
            </header>
            {tab === "agy" ? (
              <QuotaGroups limits={s.limits} now={now} />
            ) : (
              <Account
                p={tab}
                s={s}
                now={now}
                rows={rows.filter((r) => r.provider === tab)}
              />
            )}
          </>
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
      <footer>
        <small>
          {updated
            ? "更新于 " +
              new Date(updated * 1000).toLocaleTimeString("zh-CN", {
                hour: "2-digit",
                minute: "2-digit",
              })
            : "尚未更新"}
        </small>
        {!!warnings.length && (
          <span title={warnings.join("\n")}>
            <TriangleAlert size={14} />
          </span>
        )}
        <button title="刷新" disabled={!!pending.length} onClick={refresh}>
          <RefreshCw
            size={16}
            className={pending.length ? "animate-spin" : ""}
          />
        </button>
        <button
          title="打开用量统计设置"
          onClick={() => void invoke("open_usage_settings")}
        >
          <Settings size={18} />
        </button>
      </footer>
    </main>
  );
}
