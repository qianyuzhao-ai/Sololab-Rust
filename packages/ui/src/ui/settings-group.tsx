import type { UiProps } from "../component-meta";
import type { ReactNode } from "react";
import { cn } from "../lib/utils";

export function SettingsGroup({ className, ...props }: UiProps<"section">) {
  return (
    <section
      data-slot="settings-group"
      className={cn(
        "@container/settings divide-y divide-line-subtle rounded-panel border border-line-subtle bg-surface-raised px-4 shadow-control",
        className,
      )}
      {...props}
    />
  );
}

export function SettingRow({
  label,
  htmlFor,
  description,
  children,
  className,
  ...props
}: UiProps<"div"> & { label: ReactNode; htmlFor?: string; description?: ReactNode }) {
  return (
    <div
      data-slot="setting-row"
      className={cn(
        "flex min-h-16 flex-col items-start justify-between gap-3 py-3.5 text-ui @md/settings:flex-row @md/settings:items-center @md/settings:gap-6",
        className,
      )}
      {...props}
    >
      <div className="min-w-0">
        <div className="font-medium text-content-primary">
          {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : label}
        </div>
        {description && <div className="mt-1 text-caption leading-5 text-content-secondary">{description}</div>}
      </div>
      <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}
