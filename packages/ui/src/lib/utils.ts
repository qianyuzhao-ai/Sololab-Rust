import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";
import { mergeTheme } from "../styles/theme.generated";

// Distinguish text sizes from text colors and resolve custom radii and shadows.
const merge = extendTailwindMerge({ extend: { theme: mergeTheme } });

export function cn(...inputs: ClassValue[]) {
  return merge(clsx(inputs));
}
