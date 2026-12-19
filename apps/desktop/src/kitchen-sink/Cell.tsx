import type { ReactNode } from "react";
import type { ComponentMeta } from "@sololab/ui";

const modules = import.meta.glob<Record<string, ComponentMeta>>(
  "../../../../packages/ui/src/ui/*.meta.ts", { eager: true },
);
export const metadata = new Map(Object.values(modules).flatMap((module) =>
  Object.values(module).filter((meta) => meta.component).map((meta) => [meta.component, meta] as const),
));

export function Cell({ name, children }: { name: string; children: ReactNode }) {
  const meta = metadata.get(name);
  return (
    <div data-example={name} className="min-w-0 space-y-3 border-r border-b border-line-subtle p-4">
      <h3 className="font-mono text-meta text-content-secondary" title={meta?.description}>{name}</h3>
      {children}
    </div>
  );
}
