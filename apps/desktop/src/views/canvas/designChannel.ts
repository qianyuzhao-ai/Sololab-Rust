export const basicProperties = [
  "width", "height", "border-radius", "font-size", "padding", "gap", "color", "background-color",
] as const;
export const properties = [
  ...basicProperties, "display", "position", "flex-direction", "flex-wrap", "align-items",
  "justify-content", "grid-template-columns", "grid-auto-flow", "grid-column", "grid-row",
  "left", "right", "top", "bottom", "align-self", "flex-grow",
] as const;
export type Property = typeof properties[number];

export interface Box {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Pick extends Box {
  computed: Record<Property, string>;
  parentDisplay: string;
  guides?: { xs: number[]; ys: number[] };
}
export interface Bounds { selection: Pick | null; hover: Box | null }

export function box(data: unknown, count: number): data is Box {
  if (!data || typeof data !== "object") return false;
  const { id, x, y, width, height } = data as Box;
  return Number.isInteger(id) && id >= 0 && id < count &&
    [x, y, width, height].every(Number.isFinite) && width >= 0 && height >= 0;
}

export function readBounds(data: unknown, count: number): Bounds | null {
  if (!data || typeof data !== "object" || !("type" in data) || data.type !== "bounds") return null;
  const { selection, hover } = data as { selection?: unknown; hover?: unknown };
  if (hover !== null && !box(hover, count)) return null;
  if (selection === null) return { selection, hover };
  if (!box(selection, count) || !("values" in selection)) return null;
  const values = selection.values;
  if (!Array.isArray(values) || values.length !== properties.length ||
    !values.every((v) => typeof v === "string" && v.length <= 512)) return null;
  const computed = Object.fromEntries(properties.map((p, i) => [p, values[i]])) as Record<Property, string>;
  const parentDisplay = "parentDisplay" in selection && typeof selection.parentDisplay === "string"
    ? selection.parentDisplay : "";
  const guides = "guides" in selection ? selection.guides : undefined;
  if (guides !== undefined && (!guides || typeof guides !== "object" ||
    !("xs" in guides) || !("ys" in guides) ||
    ![guides.xs, guides.ys].every((arr) => Array.isArray(arr) && arr.length <= 300 && arr.every(Number.isFinite)))) return null;
  return { hover, selection: { ...selection, computed, parentDisplay, guides: guides as Pick["guides"] } };
}

export interface ReactLayer {
  tag: string;
  label: string;
  depth: number;
  instance: number;
  source: { file: string; line: number; column: number; occurrence: number; count: number } | null;
}

// Page scripts share this sandbox. Treat every report as untrusted and only
// accept paths from the selected build. These coordinates are for inspection.
export function readReactLayers(raw: unknown, sources: Record<string, string>): ReactLayer[] | null {
  if (!Array.isArray(raw) || raw.length > 1500) return null;
  const groups = new Map<string, number>();
  const instances = new Set<number>();
  const layers: ReactLayer[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return null;
    const { tag, label, depth, instance, source } = item;
    if (typeof tag !== "string" || !/^[a-z][\w.:-]{0,79}$/i.test(tag) ||
      typeof label !== "string" || label.length > 80 ||
      !Number.isInteger(depth) || depth < 0 || depth > (layers.at(-1)?.depth ?? -1) + 1 ||
      !Number.isSafeInteger(instance) || instance <= 0 || instances.has(instance)) return null;
    instances.add(instance);
    const layer: ReactLayer = { tag, label, depth, instance, source: null };
    if (Array.isArray(source) && source.length === 3) {
      const [file, line, column] = source;
      if (typeof file === "string" && Object.hasOwn(sources, file) &&
        Number.isSafeInteger(line) && line > 0 && Number.isSafeInteger(column) && column > 0) {
        const key = JSON.stringify(source);
        const occurrence = (groups.get(key) ?? 0) + 1;
        groups.set(key, occurrence);
        layer.source = { file, line, column, occurrence, count: 0 };
      }
    }
    layers.push(layer);
  }
  for (const { source } of layers) {
    if (source) source.count = groups.get(JSON.stringify([source.file, source.line, source.column]))!;
  }
  return layers;
}
