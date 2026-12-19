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
export const tone = (remaining: number) =>
  remaining > 40
    ? "var(--color-content-secondary)"
    : remaining >= 10
      ? "var(--color-status-warning)"
      : "var(--color-status-error)";
export function reset(l: UsageLimit, now: number) {
  if (!l.reset) return l.remaining >= 99.9 ? "满额" : "重置时间未知";
  const minutes = Math.ceil((l.reset - now) / 60);
  if (minutes <= 0) return "等待更新";
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  const parts = [
    days ? `${days} 天` : "",
    hours ? `${hours} 小时` : "",
    !days && minutes % 60 ? `${minutes % 60} 分钟` : "",
  ].filter(Boolean);
  return parts.join(" ") + "后重置";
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

let cachedSnapshots: Snapshots = {};
const inFlight = new Map<Provider, Promise<UsageSnapshot>>();

function readUsage(provider: Provider, refresh = false) {
  const existing = inFlight.get(provider);
  if (existing) return existing;

  const request = invoke<UsageSnapshot>("read_usage", { provider, refresh })
    .then((snapshot) => {
      cachedSnapshots = { ...cachedSnapshots, [provider]: snapshot };
      return snapshot;
    })
    .finally(() => inFlight.delete(provider));
  inFlight.set(provider, request);
  return request;
}

export function preloadUsage() {
  if (!isTauriRuntime()) return;
  void Promise.allSettled(providers.map((provider) => readUsage(provider)));
}

export function useUsage(tray = false, onOpen?: () => void) {
  const [data, set] = useState<Snapshots>(() => cachedSnapshots);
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
            const snapshot = await readUsage(provider, refresh);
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
    onOpen?.();
    if (!isTauriRuntime()) return;
    const update = () => {
      time(Date.now() / 1000);
      void load();
    };
    const off = tray ? listen("usage-open", () => {
      onOpen?.();
      update();
    }) : null;
    // Show cached snapshots immediately and revalidate against the shared CLI cache.
    update();
    const timer = setInterval(() => {
      if (!tray || !document.hidden) update();
    }, 60000);
    return () => {
      clearInterval(timer);
      void off?.then((f) => f());
    };
  }, [load, tray, onOpen]);
  const rows = providers.flatMap((provider) =>
    (data[provider]?.rows ?? []).map((r) => ({ ...r, provider })),
  );
  const warnings = providers
    .flatMap((p) => (data[p]?.warnings ?? []).map((w) => names[p] + " · " + w))
    .concat(failed.map((p) => names[p] + " 读取失败"));
  if (!isTauriRuntime()) warnings.push("请在 SoloLab 桌面端查看本机数据");
  return { data, rows, now, pending, warnings, refresh: () => void load(true) };
}

export const agyPlanOptions = [
  { value: "", label: "自动检测", hint: "优先读取 CLI 返回套餐" },
  { value: "AI Ultra 20x", label: "AI Ultra 20x", hint: "金色 · 20x 旗舰" },
  { value: "AI Pro 5x", label: "AI Pro 5x", hint: "银色 · 5x 专业" },
  { value: "AI Plus", label: "AI Plus", hint: "铜色 · 普通订阅" },
] as const;

const AGY_PLAN_STORAGE_KEY = "sololab.agyPlanPreference";

export function useAgyPlanPreference() {
  const [plan, setPlanState] = useState<string | null>(() => {
    if (isTauriRuntime()) return null;
    try {
      return localStorage.getItem(AGY_PLAN_STORAGE_KEY) || null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (!isTauriRuntime()) {
      const onStorage = (event: StorageEvent) => {
        if (event.key === AGY_PLAN_STORAGE_KEY) {
          setPlanState(event.newValue || null);
        }
      };
      window.addEventListener("storage", onStorage);
      return () => window.removeEventListener("storage", onStorage);
    }

    let cancelled = false;
    void invoke<string | null>("get_agy_plan_preference")
      .then((saved) => {
        if (!cancelled) setPlanState(saved || null);
      })
      .catch(() => {});

    const off = listen<string | null>("sololab://agy-plan-changed", (event) => {
      setPlanState(event.payload || null);
    });

    return () => {
      cancelled = true;
      void off.then((unlisten) => unlisten());
    };
  }, []);

  const setPlan = useCallback(async (next: string | null) => {
    const normalized = next?.trim() || null;
    setPlanState(normalized);
    if (!isTauriRuntime()) {
      try {
        if (normalized) localStorage.setItem(AGY_PLAN_STORAGE_KEY, normalized);
        else localStorage.removeItem(AGY_PLAN_STORAGE_KEY);
      } catch {
        // Ignore storage write failures in restricted preview environments.
      }
      return;
    }
    try {
      const saved = await invoke<string | null>("set_agy_plan_preference", {
        plan: normalized,
      });
      setPlanState(saved || null);
    } catch {
      // Keep optimistic value if IPC temporarily fails.
    }
  }, []);

  return { agyPlan: plan, setAgyPlan: setPlan };
}
