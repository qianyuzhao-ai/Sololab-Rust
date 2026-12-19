import { readFileSync } from "node:fs";
import { converter, wcagContrast } from "culori";
import { parse } from "yaml";

type Values = Record<string, string>;
type Modes = Record<"light" | "dark", Values>;
type Typography = {
  fontSize: string;
  lineHeight: string | number;
  fontWeight?: number;
  letterSpacing?: string;
};

export interface Design {
  colors: Modes & { scale: Values };
  typography: Record<string, Typography>;
  rounded: Values;
  spacing: Values;
  motion: Record<string, { duration: string; timingFunction: string }>;
  "x-sololab": {
    sources: string[];
    componentDirs: string[];
    gallery: string;
    externalVariables: string[];
    colorTolerance: { lightness: number; chroma: number; hue: number; gray: number };
    fonts: Values;
    layers: Record<string, number>;
    shadows: Modes;
    native: Values;
    nativeMetrics: Values;
    preview: string[];
    deprecated: Values;
    contrast: { text: string[]; surfaces: string[]; minimum: number }[];
  };
}

const rgb = converter("rgb");
export const modes = ["light", "dark"] as const;
export const cssPath = "packages/ui/src/styles/theme.generated.css";
export const tsPath = "packages/ui/src/styles/theme.generated.ts";
export const swiftPath = "apps/desktop/src-tauri/macos/Theme.generated.swift";

function requireToken(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(`DESIGN.md: ${message}`);
}

export function readDesign(markdown = readFileSync("DESIGN.md", "utf8")): Design {
  const header = /^---\r?\n([\s\S]+?)\r?\n---(?:\r?\n|$)/.exec(markdown);
  requireToken(header, "missing YAML front matter");
  const design: Design = parse(header[1], { maxAliasCount: 0 });
  const extra = design["x-sololab"];
  for (const group of [design.colors, extra.shadows]) {
    for (const mode of modes) {
      for (const key of Object.keys(group[mode])) {
        const other = mode === "dark" ? "light" : "dark";
        requireToken(Object.hasOwn(group[other], key), `missing ${other}.${key}`);
      }
    }
  }
  for (const [name, value] of Object.entries(design.colors.scale)) {
    requireToken(rgb(value), `invalid colors.scale.${name}`);
  }
  for (const [name, style] of Object.entries(design.typography)) {
    requireToken(/^[\d.]+(?:px|r?em)$/.test(style.fontSize), `invalid fontSize in ${name}`);
    requireToken(style.lineHeight, `missing lineHeight in ${name}`);
  }
  for (const [name, motion] of Object.entries(design.motion)) {
    requireToken(/^\d+ms$/.test(motion.duration), `invalid motion.${name}.duration`);
  }
  for (const mode of modes) {
    const palette = resolveColors(design, mode);
    for (const { text, surfaces, minimum } of extra.contrast) {
      for (const name of text) {
        for (const surface of surfaces) {
          const base = rgb(palette[surface]);
          const ink = rgb(palette[name]);
          requireToken(base && ink, `unknown contrast pair ${name} / ${surface}`);
          requireToken((base.alpha ?? 1) === 1, `${surface} needs an opaque backdrop`);
          const ratio = wcagContrast(composite(ink, base), base);
          requireToken(
            ratio >= minimum,
            `${mode} ${name} / ${surface} contrast ${ratio.toFixed(2)} < ${minimum}`,
          );
        }
      }
    }
  }
  return design;
}

function composite(ink: NonNullable<ReturnType<typeof rgb>>, base: typeof ink) {
  const alpha = ink.alpha ?? 1;
  return {
    mode: "rgb" as const,
    r: ink.r * alpha + base.r * (1 - alpha),
    g: ink.g * alpha + base.g * (1 - alpha),
    b: ink.b * alpha + base.b * (1 - alpha),
  };
}

export function resolveColors(design: Design, mode: keyof Modes): Values {
  const result: Values = {};
  for (const [name, reference] of Object.entries(design.colors[mode])) {
    const key = /^\{colors\.scale\.([\w-]+)\}$/.exec(reference)?.[1];
    requireToken(
      key && Object.hasOwn(design.colors.scale, key),
      `${mode}.${name} needs a valid scale reference, got ${reference}`,
    );
    result[name] = design.colors.scale[key];
  }
  return result;
}

function prefixed(prefix: string, values: Record<string, number | string>): Values {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [`${prefix}-${k}`, String(v)]));
}

export function themeValues(design: Design, mode: keyof Modes): Values {
  const extra = design["x-sololab"];
  const tokens: Values = {
    ...prefixed("color", resolveColors(design, mode)),
    ...prefixed("shadow", extra.shadows[mode]),
    ...prefixed("font", extra.fonts),
    ...prefixed("radius", design.rounded),
    ...prefixed("spacing", design.spacing),
    ...prefixed("z", extra.layers),
  };
  for (const [name, style] of Object.entries(design.typography)) {
    const key = `text-${name}`;
    tokens[key] = style.fontSize;
    tokens[`${key}--line-height`] = String(style.lineHeight);
    if (style.fontWeight) tokens[`${key}--font-weight`] = String(style.fontWeight);
    if (style.letterSpacing) tokens[`${key}--letter-spacing`] = style.letterSpacing;
  }
  for (const [name, motion] of Object.entries(design.motion)) {
    tokens[`transition-duration-${name}`] = motion.duration;
    tokens[`ease-${name}`] = motion.timingFunction;
  }
  return tokens;
}

function block(selector: string, declarations: Values) {
  const lines = Object.entries(declarations).map(([key, value]) => {
    requireToken(/^[a-z][a-z0-9-]*$/.test(key), `invalid CSS variable --${key}`);
    requireToken(typeof value === "string" && value && !/[;{}]/.test(value), `invalid --${key}`);
    return `  --${key}: ${value};`;
  });
  return `${selector} {\n${lines.join("\n")}\n}`;
}

function nativeTheme(design: Design) {
  const { native, nativeMetrics } = design["x-sololab"];
  const tokens = themeValues(design, "light");
  const fields = Object.entries(native);
  for (const name of [...Object.keys(native), ...Object.keys(nativeMetrics)]) {
    requireToken(/^[a-z][A-Za-z0-9]*$/.test(name), `invalid Swift field ${name}`);
  }
  // AppKit uses logical points and seconds. CSS dimensions here are logical pixels.
  const metrics = Object.entries(nativeMetrics).map(([name, token]) => {
    const value = /^([\d.]+)(px|ms)$/.exec(tokens[token]);
    requireToken(value && Number.isFinite(Number(value[1])), `nativeMetrics.${name} requires px or ms`);
    return value[2] === "ms"
      ? `    static let ${name}: TimeInterval = ${Number(value[1]) / 1000}`
      : `    static let ${name}: CGFloat = ${Number(value[1])}`;
  });
  const declarations = fields.map(([name]) => `    let ${name}: NSColor`);
  const palettes = modes.map((mode) => {
    const palette = resolveColors(design, mode);
    const values = fields.map(([field, name]) => {
      const c = rgb(palette[name]);
      requireToken(c, `unknown native color ${name}`);
      const [r, g, b, a] = [c.r, c.g, c.b, c.alpha ?? 1].map((v) => +v.toFixed(6));
      return `        ${field}: NSColor(srgbRed: ${r}, green: ${g}, blue: ${b}, alpha: ${a})`;
    });
    return `    static let ${mode} = SoloLabTheme(\n${values.join(",\n")}\n    )`;
  });
  return `import AppKit\n\nstruct SoloLabTheme {\n${metrics.join("\n")}\n\n${declarations.join("\n")}\n\n${palettes.join("\n\n")}\n}\n`;
}

// Render in memory so CI can compare the committed files without modifying them.
export function generateTheme(design: Design): Values {
  const base = themeValues(design, "light");
  const dark = themeValues(design, "dark");
  const overrides = Object.fromEntries(Object.entries(dark).filter(([key, v]) => base[key] !== v));
  const aliases: Values = {};
  for (const [key, target] of Object.entries(design["x-sololab"].deprecated)) {
    requireToken(!Object.hasOwn(base, key), `alias --${key} shadows an active token`);
    requireToken(Object.hasOwn(base, target), `--${key} references unknown --${target}`);
    aliases[key] = `var(--${target})`;
  }
  const header = "Generated from DESIGN.md by pnpm ds:theme. Do not edit.";
  const previews = modes.map((mode) => {
    const palette = resolveColors(design, mode);
    const sample = Object.fromEntries(
      design["x-sololab"].preview.map((name) => [`color-${name}`, palette[name]]),
    );
    return block(`[data-theme-preview="${mode}"]`, sample);
  });
  const names = Object.keys({ ...base, ...aliases });
  const merge: Record<string, string[]> = {};
  for (const group of ["text", "radius", "shadow", "spacing"]) {
    merge[group] = names
      .filter((name) => name.startsWith(`${group}-`) && !name.includes("--"))
      .map((name) => name.slice(group.length + 1));
  }
  return {
    [cssPath]: [
      `/* ${header} */`,
      block("@theme static", { ...base, ...aliases }),
      block(':root.dark,\n:root[data-theme="dark"]', overrides),
      ...previews,
    ].join("\n\n") + "\n",
    [tsPath]: `// ${header}\nexport const mergeTheme = ${JSON.stringify(merge, null, 2)};\n`,
    [swiftPath]: `// ${header}\n${nativeTheme(design)}`,
  };
}
