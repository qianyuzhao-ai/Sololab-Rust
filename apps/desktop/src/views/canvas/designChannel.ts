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
