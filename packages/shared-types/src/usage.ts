export type UsageProvider = "codex" | "agy" | "grok" | "pi";
export interface UsageLimit {
  group: string;
  minutes: number;
  remaining: number;
  reset: number | null;
}
export interface UsageRow {
  day: string;
  model: string;
  session: number;
  last: number;
  input: number;
  output: number;
  total: number;
  calls: number;
  turns: number;
  users: number;
  assistants: number;
  results: number;
  tools: number;
  cacheRead: number | null;
  cacheWrite: number | null;
  reasoning: number | null;
  seconds: number | null;
  cost: number | null;
  effort: string | null;
  speed: string | null;
  context: number | null;
  window: number | null;
}
export interface UsageSnapshot {
  updated: number;
  limits: UsageLimit[];
  plan: string | null;
  credits: string | null;
  resets: number | null;
  payCents: number | null;
  payMode: string | null;
  status: string | null;
  lifetime: number | null;
  peak: number | null;
  streak: number | null;
  longestStreak: number | null;
  longestTurn: number | null;
  daily: [string, number][];
  rows: UsageRow[];
  warnings: string[];
}
