import { useState, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from "lucide-react";
import { ActionMenu, CliBrandLogo, NativeMenuContext } from "@sololab/ui";
import type {
  UsageProvider as Provider,
  UsageSnapshot,
} from "@sololab/shared-types";
import {
  agyPlanOptions,
  compact,
  days,
  dollars,
  names,
  optional,
  partial,
  period,
  percent,
  price,
  providers,
  reset,
  sum,
  useAgyPlanPreference,
  useUsage,
  type Row,
} from "./usage";
import { QuotaGroups } from "./UsagePanel";

function duration(s?: number | null) {
  if (s == null) return "—";
  return [
    s >= 3600 ? Math.floor(s / 3600) + " 小时" : "",
    s >= 60 ? (Math.floor(s / 60) % 60) + " 分" : "",
    s < 3600 ? Math.round(s % 60) + " 秒" : "",
  ]
    .filter(Boolean)
    .join(" ");
}
function modelName(s: string) {
  return s
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (v) => v.toUpperCase())
    .replace(/^Gpt /, "GPT-");
}
function logo(p: Provider) {
  return <CliBrandLogo provider={p} size={16} />;
}
function Grid({
  title,
  items,
}: {
  title: string;
  items: [string, ReactNode][];
}) {
  return (
    <section className="usage-detail">
      <h3>{title}</h3>
      <dl>
        {items.map(([label, v]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{v ?? "—"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
function detailMetrics(p: Provider, rows: Row[]): [string, ReactNode][] {
  const cache = optional(rows, "cacheRead"),
    seconds = optional(rows, "seconds"),
    turns = sum(rows, "turns"),
    amount = optional(rows, "cost");
  const latest = rows.reduce<Row | undefined>(
    (a, b) => (!a || a.last < b.last ? b : a),
    undefined,
  );
  const sessions = new Set(rows.map((r) => r.session)).size;
  const read: [string, string] = ["缓存读取", compact(cache)];
  const write: [string, string] = [
    "缓存写入",
    compact(optional(rows, "cacheWrite")),
  ];
  switch (p) {
    case "codex":
      return [
        read,
        write,
        ["推理 Tokens", compact(optional(rows, "reasoning"))],
        [
          "新增输入",
          cache == null
            ? null
            : compact(Math.max(0, sum(rows, "input") - cache)),
        ],
        ["最近推理强度", latest?.effort],
        ["最近响应模式", latest?.speed],
      ];
    case "agy":
      return [
        read,
        ["思考 Tokens", compact(optional(rows, "reasoning"))],
        ["对话轮次", turns],
        ["累计响应时长", duration(seconds)],
        [
          "平均每轮时长",
          duration(seconds == null || !turns ? null : seconds / turns),
        ],
        [
          "模型组",
          [
            ...new Set(
              rows.map((r) =>
                /gemini/i.test(r.model) ? "Google 模型" : "其他模型",
              ),
            ),
          ].join(" / "),
        ],
      ];
    case "grok":
      return [
        ["对话轮次", turns],
        ["日均 Tokens", compact(sum(rows, "total") / 30)],
        ["日均成本", dollars(amount == null ? null : amount / 30)],
        ["平均每轮 Tokens", compact(turns ? sum(rows, "total") / turns : null)],
        [
          "平均每轮成本",
          dollars(amount == null || !turns ? null : amount / turns),
        ],
        [
          "平均会话成本",
          dollars(amount == null || !sessions ? null : amount / sessions),
        ],
        read,
        write,
        ["推理 Tokens", compact(optional(rows, "reasoning"))],
      ];
    case "pi":
      return [
        read,
        write,
        ["工具调用", sum(rows, "tools")],
        ["用户消息", sum(rows, "users")],
        ["助手消息", sum(rows, "assistants")],
        ["工具结果", sum(rows, "results")],
      ];
  }
}
function AccountDetails({
  p,
  s,
  rows,
  now,
}: {
  p: Provider;
  s: UsageSnapshot;
  rows: Row[];
  now: number;
}) {
  const limit = s.limits.find((l) => l.minutes === 10080) ?? s.limits[0];
  if (p === "agy")
    return (
      <section className="usage-detail">
        <h3>账户额度</h3>
        <QuotaGroups limits={s.limits} now={now} />
      </section>
    );
  if (p === "codex")
    return (
      <Grid
        title={"账户概况 · " + (s.plan ?? "Codex")}
        items={[
          ["可用积分", s.credits],
          ["额度重置次数", s.resets],
          ["累计 Tokens", compact(s.lifetime)],
          [
            "连续使用 / 最长连续",
            s.streak == null
              ? null
              : s.streak + " 天 / " + (s.longestStreak ?? "—") + " 天",
          ],
          ["单日最高 Tokens", compact(s.peak)],
          ["最长单轮运行", duration(s.longestTurn)],
          ...s.limits.map<[string, string]>((l) => [
            period(l.minutes) + "剩余",
            percent(l.remaining) + " · " + reset(l, now),
          ]),
        ]}
      />
    );
  if (p === "grok")
    return (
      <Grid
        title={"账户与付费 · " + (s.plan ?? "Grok")}
        items={[
          ["额度周期", limit && period(limit.minutes)],
          [
            "已用 / 剩余",
            limit &&
              percent(100 - limit.remaining) + " / " + percent(limit.remaining),
          ],
          ["重置时间", limit && reset(limit, now)],
          ["按量付费模式", s.payMode],
          [
            "本期按量付费金额",
            s.payCents == null ? null : dollars(s.payCents / 100),
          ],
          ["账户状态", s.status === "ok" ? "正常" : s.status],
        ]}
      />
    );
  const last = rows.reduce<Row | undefined>(
    (a, b) => (!a || b.last > a.last ? b : a),
    undefined,
  );
  const session = rows.filter((r) => r.session === last?.session);
  return (
    <Grid
      title="最近一次会话 · 当前筛选"
      items={[
        [
          "上下文占用（估算）",
          last?.window && last.context != null
            ? percent((last.context * 100) / last.window)
            : null,
        ],
        ["上下文窗口", compact(last?.window)],
        ["最近请求 Tokens", compact(last?.context)],
        [
          "消息总数",
          sum(session, "users") +
            sum(session, "assistants") +
            sum(session, "results"),
        ],
        ["工具调用", sum(session, "tools")],
        ["会话成本", price(session)],
      ]}
    />
  );
}
function Chart({ dates, rows }: { dates: string[]; rows: Row[] }) {
  const values = dates.map((day) => {
    const list = rows.filter((r) => r.day === day);
    return { day, input: sum(list, "input"), output: sum(list, "output") };
  });
  const max = Math.max(1, ...values.map((v) => v.input + v.output));
  return (
    <section className="usage-chart">
      <header>
        <h3>每日 Token 用量</h3>
        <small>输入</small>
        <small>输出</small>
      </header>
      <div>
        {values.map(({ day, input, output }, idx) => (
          <div
            key={day}
            title={
              day +
              " · 输入 " +
              input.toLocaleString() +
              " · 输出 " +
              output.toLocaleString()
            }
          >
            <i style={{ height: (output / max) * 100 + "%" }} />
            <i style={{ height: (input / max) * 100 + "%" }} />
            {[0, 7, 14, 21, 29].includes(idx) && (
              <small>{day.slice(5).replace("-", "/")}</small>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
export function UsageSettings() {
  const { data, rows: source, pending, refresh, now, warnings } = useUsage();
  const { agyPlan, setAgyPlan } = useAgyPlanPreference();
  const [p, choose] = useState<Provider>();
  const [model, pick] = useState("");
  const [detail, show] = useState(false);
  function select(key?: Provider) {
    choose(key);
    pick("");
    show(false);
  }
  const dates = days(30, now);
  const month = source.filter(
    (r) => r.day >= dates[0] && r.day <= dates[29] && (!p || p === r.provider),
  );
  const models = [...new Set(month.map((r) => r.model))].sort();
  const rows = month.filter((r) => !model || r.model === model);
  const metrics: [string, ReactNode][] = [
    ["总 Tokens", compact(sum(rows, "total"))],
    ["输入 Tokens", compact(sum(rows, "input"))],
    ["输出 Tokens", compact(sum(rows, "output"))],
    ["估算成本", price(rows)],
  ];
  const s = p ? data[p] : undefined;
  const fields = p ? detailMetrics(p, rows) : [];
  const groups = p ? (model ? [model] : models) : providers;
  const note = partial(rows) ? "部分记录缺少费用，不显示费用合计。" : "";
  const warning = warnings.filter((t) => !p || t.startsWith(names[p]));
  return (
    <div className="usage-settings">
      <header>
        {detail ? (
          <button className="usage-back" onClick={() => show(false)}>
            <ChevronLeft size={16} />
            用量统计
          </button>
        ) : (
          <>
            <h2>用量统计</h2>
            {p && s && (
              <button className="usage-more" onClick={() => show(true)}>
                查看详情
                <ChevronRight size={14} />
              </button>
            )}
          </>
        )}
        <button
          className="usage-refresh"
          title="刷新用量"
          disabled={pending.length > 0}
          onClick={refresh}
        >
          <RefreshCw
            size={14}
            className={pending.length ? "animate-spin" : ""}
          />
        </button>
        <small>
          近 30 天　{dates[0].slice(5)} – {dates[29].slice(5)}
        </small>
      </header>
      {detail && p && s ? (
        <>
          <header className="usage-brand">
            <CliBrandLogo provider={p} size={23} />
            <h2>{names[p]}</h2>
            <span>{model || "全部模型"}</span>
          </header>
          {rows.length ? (
            <>
              <Grid
                title="用量明细"
                items={[
                  ...metrics.slice(0, 3),
                  ["调用次数", sum(rows, "calls")],
                  ["会话数", new Set(rows.map((r) => r.session)).size],
                  metrics[3],
                ]}
              />
              <Grid
                title={
                  {
                    codex: "缓存与推理",
                    agy: "模型与响应时间",
                    grok: "对话与成本",
                    pi: "缓存、消息与工具",
                  }[p]
                }
                items={fields}
              />
            </>
          ) : (
            <p className="usage-empty">近 30 天没有该模型的用量记录</p>
          )}
          <AccountDetails p={p} s={s} rows={rows} now={now} />
          <p className="usage-caption">
            {
              {
                codex:
                  "账户数据不受模型筛选影响。缓存读取和推理用量已计入输入或输出。",
                agy: "同组模型共享额度。响应时长按本地记录中用户输入到首条模型回复计算。",
                grok: "按量付费金额来自账户，不与模型成本相加。",
                pi: "上下文占用按最近请求的 Tokens 与 Pi 模型目录中的窗口大小估算。",
              }[p]
            }
          </p>
        </>
      ) : (
        <>
          <NativeMenuContext.Provider value={undefined}>
            <div
              className={
                !p || p === "agy"
                  ? "usage-filters usage-filters--with-plan"
                  : "usage-filters"
              }
            >
              <div>
                CLI
                <ActionMenu
                  align="start"
                  className="w-[var(--radix-dropdown-menu-trigger-width)]"
                  items={[
                    { label: "全部 CLI", checked: !p, action: () => select() },
                    ...providers.map((key) => ({
                      label: names[key],
                      checked: key === p,
                      content: (
                        <>
                          {logo(key)}
                          {names[key]}
                        </>
                      ),
                      action: () => select(key),
                    })),
                  ]}
                >
                  <button>
                    {p ? (
                      <>
                        {logo(p)}
                        {names[p]}
                      </>
                    ) : (
                      "全部 CLI"
                    )}
                    <ChevronDown size={16} />
                  </button>
                </ActionMenu>
              </div>
              <div>
                模型
                <ActionMenu
                  align="start"
                  className="w-[var(--radix-dropdown-menu-trigger-width)] max-h-80 overflow-y-auto"
                  disabled={!p}
                  items={[
                    {
                      label: "全部模型",
                      checked: !model,
                      action: () => pick(""),
                    },
                    ...models.map((m) => ({
                      label: m,
                      checked: m === model,
                      content: (
                        <div className="min-w-0 whitespace-normal break-all">
                          {modelName(m)}
                          <div className="text-xs text-oreo-secondary">{m}</div>
                        </div>
                      ),
                      action: () => pick(m),
                    })),
                  ]}
                >
                  <button disabled={!p} title={model}>
                    <span>
                      {!p
                        ? "请先选择 CLI"
                        : model
                          ? modelName(model)
                          : "全部模型"}
                    </span>
                    <ChevronDown size={16} />
                  </button>
                </ActionMenu>
              </div>
              {(!p || p === "agy") && (
                <div>
                  Google / Antigravity 订阅
                  <ActionMenu
                    align="start"
                    className="w-[var(--radix-dropdown-menu-trigger-width)]"
                    items={agyPlanOptions.map((option) => ({
                      label: option.label,
                      checked: (agyPlan ?? "") === option.value,
                      content: (
                        <div className="min-w-0">
                          <div>{option.label}</div>
                          <div className="text-xs text-oreo-secondary">
                            {option.hint}
                          </div>
                        </div>
                      ),
                      action: () => void setAgyPlan(option.value || null),
                    }))}
                  >
                    <button title="手动指定 Google / Antigravity 订阅档位">
                      {logo("agy")}
                      <span>
                        {agyPlanOptions.find(
                          (option) => option.value === (agyPlan ?? ""),
                        )?.label ?? agyPlan}
                      </span>
                      <ChevronDown size={16} />
                    </button>
                  </ActionMenu>
                </div>
              )}
            </div>
          </NativeMenuContext.Provider>
          {rows.length ? (
            <>
              <dl className="usage-totals">
                {metrics.map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              <Chart dates={dates} rows={rows} />
              <h3>{p ? "模型" : "CLI"} 明细</h3>
              <div className="usage-table">
                <header>
                  {[
                    p ? "模型" : "CLI",
                    "调用次数",
                    "输入",
                    "输出",
                    "总 Tokens",
                    "估算成本",
                  ].map((v) => (
                    <span key={v}>{v}</span>
                  ))}
                </header>
                {groups.map((key) => {
                  const group = rows.filter((r) =>
                    p ? r.model === key : r.provider === key,
                  );
                  const cli = p ?? (key as Provider);
                  return (
                    <button
                      key={key}
                      title={key}
                      onClick={() => (p ? pick(key) : select(cli))}
                    >
                      <span>
                        {logo(cli)}
                        <span>{p ? modelName(key) : names[cli]}</span>
                      </span>
                      <span>
                        {group.length
                          ? sum(group, "calls").toLocaleString()
                          : "—"}
                      </span>
                      {(["input", "output", "total"] as const).map((k) => (
                        <span key={k}>
                          {group.length ? compact(sum(group, k)) : "—"}
                        </span>
                      ))}
                      <span>{price(group)}</span>
                    </button>
                  );
                })}
              </div>
              {p && <Grid title="" items={fields.slice(0, 3)} />}
            </>
          ) : (
            <div className="usage-empty">
              {(p ? pending.includes(p) : pending.length > 0)
                ? "正在读取本地 CLI…"
                : "近 30 天暂无用量记录"}
            </div>
          )}
        </>
      )}
      <p className="usage-caption">
        {note}仅统计本机可读取的记录，未提供的费用和指标显示为 —。
      </p>
      {warning.map((w) => (
        <p key={w} className="usage-caption">
          {w}
        </p>
      ))}
    </div>
  );
}
