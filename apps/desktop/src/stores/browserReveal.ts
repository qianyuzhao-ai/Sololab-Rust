import type { ToolCallSnapshot } from "@sololab/shared-types";

export interface BrowserAction {
  session?: string;
}

const interactive = new Set([
  "open", "goto", "navigate", "back", "forward", "reload", "click", "dblclick",
  "type", "fill", "press", "hover", "focus", "check", "uncheck", "select", "drag",
  "scroll", "scrollintoview", "tap", "keydown", "keyup",
]);

// Only recognize one simple invocation. Never interpret shell substitutions,
// pipelines, conditionals or arbitrary text mentioning the executable.
function words(command: string): string[] {
  const args: string[] = [];
  const token = /[ \t]*(?:'([^']*)'|"([^"`$\\]*)"|([^\s'"\\`;&|<>()#$]+))(?=[ \t]|$)/y;
  const text = command.trim();
  while (token.lastIndex < text.length) {
    const match = token.exec(text);
    if (!match) return [];
    args.push(match[1] ?? match[2] ?? match[3]);
  }
  return args;
}

function commandArgs(input: unknown): string[] {
  if (typeof input === "string") return input.includes("agent-browser") ? words(input) : [];
  if (Array.isArray(input)) return input.every((s) => typeof s === "string") ? [...input] : [];
  if (!input || typeof input !== "object") return [];
  const raw = input as Record<string, unknown>;
  const command = raw.command ?? raw.cmd ?? raw.commandLine ?? raw.CommandLine ?? raw.script ?? raw.bash ?? raw.shell;
  if (Array.isArray(command)) return commandArgs(command);
  const args = raw.args ?? raw.argv;
  const prefix = typeof command === "string" ? words(command) : [];
  if (command != null && !prefix.length) return [];
  return Array.isArray(args) ? [...prefix, ...commandArgs(args)] : prefix;
}

export function browserAction(input: unknown): BrowserAction | null {
  let args = commandArgs(input);
  if (/^(?:.*\/)?(?:ba|z)?sh$/.test(args[0]) && /^-l?c$/.test(args[1]) && args.length === 3) {
    args = words(args[2]);
  }
  if (args[0] === "env") args.shift();
  const env = (input as { env?: Record<string, unknown> } | null)?.env;
  const override = env?.AGENT_BROWSER_SESSION;
  if (override !== undefined && (typeof override !== "string" || !override)) return null;
  let session = override;
  if (args[0]?.startsWith("AGENT_BROWSER_SESSION=")) {
    session = args.shift()!.slice("AGENT_BROWSER_SESSION=".length);
    if (!session) return null;
  }
  if (["npx", "pnpm"].includes(args[0])) {
    args.shift();
    if (["exec", "dlx", "-y"].includes(args[0])) args.shift();
  }
  if (!/^(?:.*[\\/])?agent-browser(?:\.exe|\.cmd)?$/.test(args.shift() ?? "")) return null;
  if (args.some((arg) => /^(?:--help|--version|-h|-V|--cdp|--auto-connect|--provider|-p|--profile|--session-name)(?:=|$)/.test(arg))) return null;
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--session" || arg.startsWith("--session=")) {
      const name = arg === "--session" ? args[++i] : arg.slice(10);
      if (!name || (session && session !== name)) return null;
      session = name;
    } else if (!["--json", "--debug", "--headed"].includes(arg)) {
      positional.push(arg);
    }
  }
  const [action, operand] = positional;
  const visible = interactive.has(action) ||
    (action === "keyboard" && ["type", "inserttext"].includes(operand)) ||
    (action === "tab" && /^(?:new|switch|t?\d+)$/.test(operand));
  if (!visible) return null;
  if (["open", "goto", "navigate"].includes(action) && (!operand || operand === "about:blank")) return null;
  return { session };
}

export function completedBrowserAction(tool: ToolCallSnapshot): BrowserAction | null {
  if (tool.status !== "completed" || tool.terminalId || tool.exitStatus?.exitCode || tool.exitStatus?.signal) return null;
  if (tool.kind && !["execute", "other"].includes(tool.kind)) return null;
  return browserAction(tool.rawInput);
}
