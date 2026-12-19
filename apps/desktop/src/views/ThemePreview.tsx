import { ArrowUp, Plus } from "lucide-react";
import type { ThemePreference } from "@sololab/shared-types";

/** Both halves use the same drawing and the actual theme roles, even in system mode. */
export function ThemePreview({ mode }: { mode: ThemePreference }) {
  return (
    <span className="relative block">
      <WorkbenchPreview mode={mode === "dark" ? "dark" : "light"} />
      {mode === "system" && (
        <span className="absolute inset-y-0 right-0 w-1/2 overflow-hidden">
          <span className="absolute inset-y-0 right-0 w-2/1">
            <WorkbenchPreview mode="dark" />
          </span>
        </span>
      )}
    </span>
  );
}

function WorkbenchPreview({ mode }: { mode: "light" | "dark" }) {
  return (
    <svg data-theme-preview={mode} viewBox="0 0 220 120" className="block w-full bg-surface-panel">
      <rect x="15" y="15" width="190" height="94" rx="7" className="fill-line" />
      <rect x="15" y="13" width="190" height="94" rx="7" className="fill-surface-base stroke-line" />
      <path d="M22 13.5H72V106.5H22Q15.5 106.5 15.5 100V20Q15.5 13.5 22 13.5Z" className="fill-surface-panel" />
      <path d="M72 13V107" className="stroke-line" />
      <g className="fill-content-tertiary opacity-55">
        {[24, 30, 36].map((x) => <circle key={x} cx={x} cy="22" r="2" />)}
      </g>
      <rect x="21" y="34" width="45" height="12" rx="3" className="fill-selected" />
      <g strokeWidth="3" strokeLinecap="round">
        <path d="M27 40H53" className="stroke-selected-content" />
        <path d="M27 54H60M27 63H50M27 72H56M27 97H46" className="stroke-content-tertiary opacity-45" />
        <rect x="136" y="26" width="56" height="13" rx="6.5" className="fill-selected" />
        <path d="M144 32.5H184" className="stroke-selected-content opacity-80" />
        <path d="M87 51H155" className="stroke-content-primary" />
        <path d="M87 60H183M87 68H139" className="stroke-content-tertiary opacity-50" />
      </g>
      <rect x="84" y="80" width="108" height="18" rx="7" className="fill-surface-raised stroke-line" />
      <Plus x={89} y={84.5} size={9} className="text-content-tertiary" />
      <circle cx="183" cy="89" r="6" className="fill-highlight" />
      <ArrowUp x={178.5} y={84.5} size={9} strokeWidth={2.5} className="text-surface-base" />
    </svg>
  );
}
