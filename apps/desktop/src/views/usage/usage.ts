import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  UsageProvider as Provider,
  UsageSnapshot,
  UsageRow,
  UsageLimit,
} from "@sololab/shared-types";
import { isTauriRuntime } from "../../bridge/tauriBridge";
import "./usage.css";

export const providers: Provider[] = ["codex", "agy", "grok", "pi"];
export const names = {
  codex: "Codex",
  agy: "Antigravity",
  grok: "Grok",
  pi: "Pi",
};
export type Snapshots = Partial<Record<Provider, UsageSnapshot>>;
export type Row = UsageRow & { provider: Provider };
export const dash = "—";
export const compact = (v?: number | null) =>
  v == null
    ? dash
    : new Intl.NumberFormat("en-US", {
        notation: "compact",
        maximumFractionDigits: 2,
      }).format(v);
export const dollars = (v?: number | null) =>
  v == null
    ? dash
    : v > 0 && v < 0.01
      ? "<$0.01"
      : v.toLocaleString("en-US", { style: "currency", currency: "USD" });
export function period(m: number) {
  return m === 10080
    ? "每周"
    : m === 1440
      ? "每日"
      : m === 43200
        ? "每月"
        : m % 60 === 0
          ? m / 60 + " 小时"
          : m + " 分钟";
}
export function percent(v: number) {
  return Number(v.toFixed(1)) + "%";
}
export const tone = (v: number) =>
  v > 50 ? "#61e6b1" : v >= 20 ? "#ffb455" : "#ff7278";
export function reset(l: UsageLimit, now: number) {
  if (!l.reset) return "重置时间未知";
  const minutes = Math.ceil((l.reset - now) / 60);
  if (minutes <= 0) return "等待更新";
  const days = Math.floor(minutes / 1440),
    hours = Math.floor(minutes / 60) % 24;
  return (
    (days ? days + " 天 " : "") +
    (hours ? hours + " 小时 " : "") +
    (!days && minutes % 60 ? (minutes % 60) + " 分钟" : "") +
    "后重置"
  );
}
export function groupName(s: string) {
  return /gemini|google/i.test(s)
    ? "Google 模型"
    : /claude|gpt/i.test(s)
      ? "其他模型"
      : s;
}
export function days(count: number, now: number) {
  const date = new Date(now * 1000);
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - count);
  return Array.from({ length: count }, () => {
    date.setDate(date.getDate() + 1);
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
  });
}
export const sum = (
  rows: Row[],
  key:
    | "total"
    | "input"
    | "output"
    | "calls"
    | "turns"
    | "tools"
    | "users"
    | "results"
    | "assistants",
) => rows.reduce((n, r) => n + r[key], 0);
export function optional(
  rows: Row[],
  key: "cost" | "cacheRead" | "cacheWrite" | "reasoning" | "seconds",
) {
  let total: number | null = null;
  for (const r of rows) {
    const v = r[key];
    if (v != null) total = (total ?? 0) + v;
  }
  return total;
}
export const partial = (rows: Row[]) =>
  rows.some((r) => r.cost != null) &&
  rows.some((r) => r.cost == null && r.total > 0);
export const price = (rows: Row[]) =>
  partial(rows) ? "—" : dollars(optional(rows, "cost"));
export function useUsage(tray = false) {
  const [data, set] = useState<Snapshots>({});
  const [pending, setPending] = useState<Provider[]>([]);
  const [failed, setFailed] = useState<Provider[]>([]);
  const [now, time] = useState(() => Date.now() / 1000);
  const busy = useRef(false);
  const load = useCallback(
    async (refresh = false) => {
      if (!isTauriRuntime() || busy.current) return;
      busy.current = true;
      const list = tray ? providers.slice(0, 3) : providers;
      setPending(list);
      setFailed([]);
      await Promise.all(
        list.map(async (provider) => {
          try {
            const snapshot = await invoke<UsageSnapshot>("read_usage", {
              provider,
              refresh,
            });
            set((d) => ({ ...d, [provider]: snapshot }));
          } catch {
            setFailed((f) => [...f, provider]);
          } finally {
            setPending((p) => p.filter((x) => x !== provider));
            time(Date.now() / 1000);
          }
        }),
      );
      busy.current = false;
    },
    [tray],
  );
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const update = () => {
      time(Date.now() / 1000);
      void load();
    };
    const off = tray ? listen("usage-open", update) : null;
    // Populate the hidden panel on startup from the shared CLI cache.
    update();
    const timer = setInterval(() => {
      if (!tray || !document.hidden) update();
    }, 60000);
    return () => {
      clearInterval(timer);
      void off?.then((f) => f());
    };
  }, [load, tray]);
  const rows = providers.flatMap((provider) =>
    (data[provider]?.rows ?? []).map((r) => ({ ...r, provider })),
  );
  const warnings = providers
    .flatMap((p) => (data[p]?.warnings ?? []).map((w) => names[p] + " · " + w))
    .concat(failed.map((p) => names[p] + " 读取失败"));
  if (!isTauriRuntime()) warnings.push("请在 SoloLab 桌面端查看本机数据");
  return { data, rows, now, pending, warnings, refresh: () => void load(true) };
}
