import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Custom theme names must participate in the same conflict groups as Tailwind's
// built-ins, otherwise rounded-oreo-control can override an icon's capsule.
const merge = extendTailwindMerge({
  extend: {
    theme: {
      radius: [
        "oreo-tiny",
        "oreo-control",
        "oreo-card-sm",
        "oreo-card-md",
        "oreo-card-lg",
        "oreo-container",
        "oreo-capsule",
      ],
      shadow: ["oreo-default", "oreo-active", "oreo-floating", "oreo-overlay"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return merge(clsx(inputs));
}
