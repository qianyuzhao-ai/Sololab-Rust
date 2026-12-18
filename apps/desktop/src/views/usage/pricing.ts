import type { UsageRow } from "@sololab/shared-types";

export interface ModelRate {
  /** Human-readable name of the matched pricing tier */
  label: string;
  /** USD per 1M uncached input tokens */
  input: number;
  /** USD per 1M cached input read tokens */
  cacheRead: number;
  /** USD per 1M cache creation/write tokens */
  cacheWrite: number;
  /** USD per 1M output tokens (reasoning tokens billed at output rate) */
  output: number;
}

export interface ResolvedRowCost {
  cost: number | null;
  source: "reported" | "estimated" | "none";
  rate?: ModelRate;
}

interface PricingRule {
  pattern: RegExp;
  rate: ModelRate;
}

function rate(
  label: string,
  input: number,
  output: number,
  cacheRead: number,
  cacheWrite = input,
): ModelRate {
  return { label, input, cacheRead, cacheWrite, output };
}

/**
 * Public API reference rates (USD per 1M tokens).
 * Ordered from most specific to most general within each model family.
 */
const PRICING_RULES: PricingRule[] = [
  // --- OpenAI GPT-5 / GPT-6 / Codex ---
  { pattern: /gpt-[56](?:\.\d+)?[-.]pro\b/, rate: rate("GPT-5 Pro", 15, 120, 1.5) },
  { pattern: /gpt-[56](?:\.\d+)?[-.]nano\b/, rate: rate("GPT-5 Nano", 0.05, 0.4, 0.005) },
  { pattern: /gpt-[56](?:\.\d+)?[-.]mini\b/, rate: rate("GPT-5 Mini", 0.25, 2.0, 0.025) },
  { pattern: /codex[-.]mini\b/, rate: rate("Codex Mini", 1.5, 6.0, 0.375) },
  {
    pattern: /gpt-5\.[2-9](?:[-.]codex)?\b|gpt-5(?:[-.]\d+)?[-.]codex\b/,
    rate: rate("GPT-5 Codex", 1.75, 14.0, 0.175),
  },
  { pattern: /gpt-[56](?:\.\d+)?\b/, rate: rate("GPT-5", 1.25, 10.0, 0.125) },

  // --- OpenAI GPT-4 / o-series ---
  { pattern: /gpt-4\.1[-.]nano\b/, rate: rate("GPT-4.1 Nano", 0.1, 0.4, 0.025) },
  { pattern: /gpt-4\.1[-.]mini\b/, rate: rate("GPT-4.1 Mini", 0.4, 1.6, 0.1) },
  { pattern: /gpt-4\.1\b/, rate: rate("GPT-4.1", 2.0, 8.0, 0.5) },
  { pattern: /gpt-4o[-.]mini\b/, rate: rate("GPT-4o Mini", 0.15, 0.6, 0.075) },
  { pattern: /gpt-4o\b/, rate: rate("GPT-4o", 2.5, 10.0, 1.25) },
  { pattern: /\bo3[-.]pro\b/, rate: rate("o3 Pro", 20.0, 80.0, 5.0) },
  { pattern: /\bo[34][-.]mini\b/, rate: rate("o4-mini / o3-mini", 1.1, 4.4, 0.275) },
  { pattern: /\bo3\b/, rate: rate("o3", 2.0, 8.0, 0.5) },
  { pattern: /\bo1[-.]pro\b/, rate: rate("o1 Pro", 150.0, 600.0, 75.0) },
  { pattern: /\bo1[-.]mini\b/, rate: rate("o1-mini", 1.1, 4.4, 0.55) },
  { pattern: /\bo1\b/, rate: rate("o1", 15.0, 60.0, 7.5) },

  // --- Anthropic Claude ---
  {
    pattern: /claude[-.]opus[-.]5|claude[-.]5(?:\.\d+)?[-.]opus/,
    rate: rate("Claude Opus 5", 4.0, 20.0, 0.4, 5.0),
  },
  {
    pattern: /claude[-.]opus[-.]4[-.][5-9]|claude[-.]4[-.][5-9][-.]opus/,
    rate: rate("Claude Opus 4.5+", 5.0, 25.0, 0.5, 6.25),
  },
  {
    pattern: /claude[-.]opus|opus[-.]4\b|claude[-.]3[-.]opus/,
    rate: rate("Claude Opus", 15.0, 75.0, 1.5, 18.75),
  },
  {
    pattern: /claude[-.]sonnet[-.]5|claude[-.]5(?:\.\d+)?[-.]sonnet/,
    rate: rate("Claude Sonnet 5", 2.0, 10.0, 0.2, 2.5),
  },
  {
    pattern: /claude[-.]sonnet|claude[-.]3[-.][57][-.]sonnet|claude[-.]4(?:\.\d+)?[-.]sonnet/,
    rate: rate("Claude Sonnet", 3.0, 15.0, 0.3, 3.75),
  },
  {
    pattern: /claude[-.]haiku[-.]5|claude[-.]5(?:\.\d+)?[-.]haiku/,
    rate: rate("Claude Haiku 5", 0.1, 0.5, 0.01, 0.125),
  },
  {
    pattern: /claude[-.]haiku[-.]4|claude[-.]4(?:\.\d+)?[-.]haiku/,
    rate: rate("Claude Haiku 4.5", 1.0, 5.0, 0.1, 1.25),
  },
  {
    pattern: /claude[-.]haiku|claude[-.]3[-.]5[-.]haiku/,
    rate: rate("Claude Haiku", 0.8, 4.0, 0.08, 1.0),
  },

  // --- Google Gemini ---
  {
    pattern: /gemini[-.][\d.]+[-.]flash[-.]lite|gemini[-.]4[-.]hydrogen|\bhydrogen\b/,
    rate: rate("Gemini Flash Lite", 0.1, 0.4, 0.025),
  },
  {
    pattern: /gemini[-.]2\.0[-.]flash\b/,
    rate: rate("Gemini 2.0 Flash", 0.1, 0.4, 0.025),
  },
  {
    pattern: /gemini[-.][\d.]+[-.]flash|gemini[-.]flash|gemini[-.]4[-.]carbon|\bcarbon\b/,
    rate: rate("Gemini Flash", 0.3, 2.5, 0.075),
  },
  {
    pattern: /gemini[-.][\d.]+[-.]pro|gemini[-.]pro|gemini[-.]4[-.]neon|\bneon\b|orchestrator/,
    rate: rate("Gemini Pro", 1.25, 10.0, 0.3125),
  },

  // --- xAI Grok ---
  {
    pattern: /grok[-.]4(?:\.\d+)?[-.]fast|grok[-.]code[-.]fast/,
    rate: rate("Grok 4 Fast", 0.2, 0.5, 0.05),
  },
  {
    pattern: /grok[-.]4\.[6-9]/,
    rate: rate("Grok 4.6+", 2.0, 6.0, 0.5),
  },
  {
    pattern: /grok[-.]4\.[2-5]/,
    rate: rate("Grok 4.2", 1.25, 2.5, 0.2),
  },
  {
    pattern: /grok[-.]4/,
    rate: rate("Grok 4", 3.0, 15.0, 0.75),
  },
  {
    pattern: /grok[-.]3[-.]mini/,
    rate: rate("Grok 3 Mini", 0.3, 0.5, 0.075),
  },
  {
    pattern: /grok[-.]3/,
    rate: rate("Grok 3", 3.0, 15.0, 0.75),
  },

  // --- DeepSeek ---
  {
    pattern: /deepseek[-.]v4[-.]pro/,
    rate: rate("DeepSeek V4 Pro", 1.32, 3.96, 0.044),
  },
  {
    pattern: /deepseek[-.](?:reasoner|r1|r2)/,
    rate: rate("DeepSeek Reasoner", 0.55, 2.19, 0.14),
  },
  {
    pattern: /deepseek[-.](?:chat|v[34])/,
    rate: rate("DeepSeek Chat", 0.28, 0.42, 0.028),
  },

  // --- Qwen / Kimi / GLM / MiniMax ---
  {
    pattern: /qwen[\d.]*[-.]coder/,
    rate: rate("Qwen Coder", 0.3, 1.2, 0.06),
  },
  {
    pattern: /qwen[\d.]*/,
    rate: rate("Qwen", 0.4, 1.6, 0.08),
  },
  {
    pattern: /kimi[-.]k2/,
    rate: rate("Kimi K2", 0.6, 2.5, 0.15),
  },
  {
    pattern: /glm[-.]4/,
    rate: rate("GLM-4", 0.6, 2.2, 0.11),
  },
  {
    pattern: /minimax/,
    rate: rate("MiniMax", 0.3, 1.2, 0.06),
  },
];

function normalizeModelId(raw: string): string {
  // Take the trailing model segment after provider/router prefixes (e.g. openrouter/anthropic/...)
  const lastSegment = raw.trim().toLowerCase().split("/").pop() ?? "";
  return lastSegment.replace(/[_\s]+/g, "-");
}

export function lookupModelRate(model: string): ModelRate | null {
  const normalized = normalizeModelId(model);
  if (!normalized) return null;
  if (/:free\b|-free-tier\b/.test(normalized)) {
    return rate("免费档", 0, 0, 0, 0);
  }
  for (const rule of PRICING_RULES) {
    if (rule.pattern.test(normalized)) {
      return rule.rate;
    }
  }
  return null;
}

/**
 * Resolves the USD cost for a usage row:
 * - Uses native CLI-reported `row.cost` whenever available.
 * - Otherwise estimates from public API rates, accounting for the fact that
 *   backend `history.rs` normalizes `row.input` to include `cacheRead` and `cacheWrite`.
 */
export function resolveRowCost(row: UsageRow): ResolvedRowCost {
  if (row.cost != null) {
    return { cost: row.cost, source: "reported" };
  }
  const matched = lookupModelRate(row.model);
  if (!matched) {
    return { cost: null, source: "none" };
  }

  const inputTotal = Math.max(0, row.input);
  const cacheRead = Math.min(inputTotal, Math.max(0, row.cacheRead ?? 0));
  const cacheWrite = Math.min(
    Math.max(0, inputTotal - cacheRead),
    Math.max(0, row.cacheWrite ?? 0),
  );
  const uncachedInput = Math.max(0, inputTotal - cacheRead - cacheWrite);

  // If a provider logged reasoning separately from output (total > input + output),
  // include only the non-overlapping reasoning portion at the output token rate.
  const extraReasoning = Math.min(
    Math.max(0, row.reasoning ?? 0),
    Math.max(0, row.total - inputTotal - Math.max(0, row.output)),
  );
  const billableOutput = Math.max(0, row.output) + extraReasoning;

  const cost =
    (uncachedInput * matched.input +
      cacheRead * matched.cacheRead +
      cacheWrite * matched.cacheWrite +
      billableOutput * matched.output) /
    1_000_000;

  return { cost, source: "estimated", rate: matched };
}

export function formatRateHint(matched: ModelRate): string {
  const fmt = (n: number) =>
    n === 0 ? "$0" : `$${Number(n.toFixed(3))}`;
  return `按公开单价估算（${matched.label}：输入 ${fmt(matched.input)} / 缓存 ${fmt(matched.cacheRead)} / 输出 ${fmt(matched.output)} 每百万 Token）`;
}
