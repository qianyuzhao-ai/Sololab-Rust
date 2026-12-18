export const properties = [
  "width", "height", "border-radius", "font-size", "padding", "gap", "color", "background-color",
] as const;
export type Property = typeof properties[number];

export interface Box {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Pick extends Box { computed: Record<Property, string> }
export interface Bounds { selection: Pick | null; hover: Box | null }

function box(data: unknown, count: number): data is Box {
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
    !values.every((v) => typeof v === "string" && v.length < 512)) return null;
  const computed = Object.fromEntries(properties.map((p, i) => [p, values[i]])) as Record<Property, string>;
  return { hover, selection: { ...selection, computed } };
}
