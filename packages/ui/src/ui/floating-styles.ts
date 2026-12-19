// With reduced motion, open fully opaque on the first frame. Retain Radix's
// exit lifecycle so the focus trap and background are released together.
export const floatingMotion =
  "motion-safe:animate-in fade-in-0 zoom-in-98 duration-feedback ease-feedback data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-98";

export const floatingPanel =
  "z-(--z-dropdown) rounded-panel border border-line-subtle bg-surface-raised text-content-primary shadow-floating";
