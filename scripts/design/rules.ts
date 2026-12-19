import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { converter } from "culori";
import { __unstable__loadDesignSystem } from "tailwindcss";
import type { Catalog, ComponentMeta } from "./catalog";
import { cssPath, type Design, modes, resolveColors, themeValues } from "./theme";

export type Issue = { rule: string; message: string };
const oklch = converter("oklch");

// Only offer a role if the match is unique across BOTH appearances.
export function colorMatcher(design: Design) {
  const tolerance = design["x-sololab"].colorTolerance;
  const palette = modes.flatMap((mode) =>
    Object.entries(resolveColors(design, mode)).map(([role, value]) => ({ role, color: oklch(value)! })),
  );
  return (value: string) => {
    const target = oklch(value.replaceAll("_", " "));
    const exact = new Set<string>();
    const near = new Set<string>();
    if (target) {
      for (const { role, color } of palette) {
        if ((target.alpha ?? 1) !== (color.alpha ?? 1)) continue;
        const lightness = Math.abs(target.l - color.l);
        const chroma = Math.abs(target.c - color.c);
        const h = Math.abs((target.h ?? 0) - (color.h ?? 0));
        const hue = Math.min(h, 360 - h);
        const gray = Math.max(target.c, color.c) < tolerance.gray;
        if (lightness < 1e-7 && chroma < 1e-7 && (hue < 1e-5 || color.c < 1e-7)) {
          exact.add(role);
        }
        if (lightness <= tolerance.lightness && chroma <= tolerance.chroma && (gray || hue <= tolerance.hue)) {
          near.add(role);
        }
      }
    }
    return Array.from(exact.size ? exact : near);
  };
}

// State prefixes can themselves contain selectors, functions and colons.
export function utilityName(candidate: string) {
  let start = 0;
  let depth = 0;
  for (let i = 0; i < candidate.length; i++) {
    if (candidate[i] === "\\") i++;
    else if (candidate[i] === "[" || candidate[i] === "(") depth++;
    else if (candidate[i] === "]" || candidate[i] === ")") depth--;
    else if (candidate[i] === ":" && !depth) start = i + 1;
  }
  return candidate.slice(start).replace(/^!|!$/g, "");
}

export const colorLiteral = /#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})(?![\da-z])|\b(?:rgba?|hsla?|hwb|oklch|oklab|lch|lab|color)\((?:[^()]|\([^()]*\))*\)/gi;
export const cssVariable = /(?:var\(\s*|\b(?:getPropertyValue|token)\(\s*["']|-\()--([\w-]+)/g;
const namedUtility = /^-?(?:bg|text|fill|stroke|accent|border|divide|shadow|outline|ring|decoration|placeholder|caret|from|via|to|rounded|duration|ease|(?:max-|min-)?[wh]|size|gap|[mp][trblxyse]?|font|basis|leading|tracking)-[a-z0-9-]+(?:\/[\d.]+)?$/;
const arbitrary = /(?:^|[-/])\[.+\](?:\/.+)?$|-\((?!--).+\)$/;
const roleVariable = /var\(--((?:color|text|radius|shadow|ease|transition-duration|spacing|font(?!-weight))-[\w-]+)/g;

export function restyle(meta: ComponentMeta, component: string, value: string, prop: "className" | "style") {
  const example = meta.whenNotToUse.find((item) => /className|style|高度|字号|填充|圆角|内边距/.test(item.when));
  const fix = example ? example.why + example.instead : "使用组件提供的属性，额外样式放到外层容器。";
  return {
    rule: "no-restyle",
    message: `${component} 的 ${prop} 不接受 ${value}。${fix}`,
  };
}

export async function createRules(catalog: Catalog) {
  const { design, generated, components } = catalog;
  const { deprecated, externalVariables } = design["x-sololab"];
  const tokens = themeValues(design, "light");
  const known = (name: string) => Object.hasOwn(tokens, name);
  const matches = colorMatcher(design);
  const resolveTool = createRequire(resolve("package.json")).resolve;
  const defaults = readFileSync(resolveTool("tailwindcss/theme.css"), "utf8");
  const tw = await __unstable__loadDesignSystem(defaults + "\n" + generated[cssPath]);
  const cache = new Map<string, Issue | null>();
  const contracts = new Map(Array.from(new Set(components.values()), (meta) =>
    [meta, meta.allowedClasses?.map((pattern) => new RegExp(`^(?:${pattern})$`))],
  ));

  function raw(value: string, utility?: string): Issue {
    const roles = matches(value);
    let fix = "从 DESIGN.md 的 Colors 中按用途选择浅深色共用的角色。";
    if (roles.length > 1) fix = `可能对应 ${roles.join("、")}，请按用途选择。`;
    if (roles.length === 1) {
      const replacement = utility?.match(/^([a-z-]+)-\[/)?.[1];
      fix = `请使用 ${replacement ? replacement + "-" + roles[0] : `var(--color-${roles[0]})`}。`;
    }
    return { rule: "raw-color", message: `直接写入颜色 ${value} 会绕过主题。${fix}` };
  }

  function variable(name: string, locals: Set<string>): Issue | undefined {
    if (known(name)) return;
    if (Object.hasOwn(deprecated, name)) {
      return { rule: "deprecated-token", message: `--${name} 已弃用，请改用 --${deprecated[name]}。` };
    }
    if (externalVariables.some((x) => x.endsWith("*") ? name.startsWith(x.slice(0, -1)) : name === x)) return;
    if (locals.has(name) && !/^(?:color|text|radius|shadow|ease|transition-duration|spacing|font|z)-/.test(name)) return;
    return { rule: "unknown-token", message: `DESIGN.md 没有 --${name}，请检查拼写或先定义对应角色。` };
  }

  function inspectNamed(utility: string): Issue | null {
    if (!namedUtility.test(utility)) return null;
    const css = tw.candidatesToCss([utility])[0];
    if (!css) return { rule: "unknown-token", message: `无法解析 ${utility}，请核对 DESIGN.md 和工具类名称。` };
    for (const [, name] of css.matchAll(roleVariable)) {
      if (known(name)) continue;
      if (Object.hasOwn(deprecated, name)) {
        const target = deprecated[name];
        const suffix = name.slice(name.indexOf("-") + 1);
        const replacement = utility.replace(new RegExp(`${suffix}(?=/|$)`), target.slice(target.indexOf("-") + 1));
        return { rule: "deprecated-token", message: `${utility} 已弃用，请使用 ${replacement}（--${target}）。` };
      }
      if (name.startsWith("color-")) {
        return { rule: "palette-color", message: `${utility} 直接使用了 Tailwind 调色板，请按用途选择 DESIGN.md 中的颜色角色。` };
      }
      return { rule: "unknown-token", message: `${utility} 使用了设计系统之外的 --${name}，请改用 DESIGN.md 中的对应级别。` };
    }
    return null;
  }

  function classIssue(candidate: string, internal: boolean, locals: Set<string>, component?: string) {
    const utility = utilityName(candidate);
    const color = utility.match(colorLiteral)?.[0];
    if (color) return raw(color, utility);
    for (const [, name] of utility.matchAll(cssVariable)) {
      const problem = variable(name, locals);
      if (problem) return problem;
    }
    if (!cache.has(utility)) cache.set(utility, inspectNamed(utility));
    const problem = cache.get(utility);
    if (problem) return problem;
    if (internal) return;
    const meta = component && components.get(component);
    if (meta && !contracts.get(meta)?.some((pattern) => pattern.test(utility))) {
      return restyle(meta, component, candidate, "className");
    }
    if (arbitrary.test(utility)) {
      return { rule: "arbitrary-value", message: `${candidate} 使用任意值，请改用现有级别，动态布局使用容器的 style。` };
    }
  }

  return { raw, variable, classIssue };
}

export type Rules = Awaited<ReturnType<typeof createRules>>;
