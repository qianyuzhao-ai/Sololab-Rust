import { cva } from "class-variance-authority";

// Text fields, native pickers, rich selects and search share the same geometry.
export const fieldStyles = cva(
  "min-w-0 rounded-control border border-line bg-surface-raised px-2.5 text-ui text-content-primary shadow-control transition-[border-color,box-shadow] outline-none placeholder:text-content-placeholder hover:border-content-tertiary/50 focus-visible:border-focus focus-visible:ring-2 focus-visible:ring-focus/20 aria-invalid:border-status-error aria-invalid:ring-status-error/20 disabled:cursor-not-allowed disabled:opacity-50",
  {
    variants: {
      fieldSize: {
        xs: "h-control-xs rounded-compact px-2 text-meta",
        sm: "h-control-sm px-2 text-caption",
        md: "h-control-md",
        lg: "h-control-lg px-3",
      },
    },
    defaultVariants: { fieldSize: "md" },
  },
);

export type FieldSize = NonNullable<Parameters<typeof fieldStyles>[0]>["fieldSize"];
