import type { ComponentProps, CSSProperties, ElementType } from "react";

/** A compound component's named parts share the same caller contract. */
export interface ComponentMeta {
  component: string;
  parts?: readonly string[];
  description: string;
  aliases: readonly string[];
  replaces: readonly string[];
  whenNotToUse: readonly { when: string; why: string; instead: string }[];
  limits: {
    maxLabelChars?: number;
    maxPerView?: { prop: string; value: string; max: number };
  };
  example: string;
  allowedClasses?: readonly string[];
  allowedStyles?: readonly (keyof CSSProperties)[];
}

/** Full utility names, after responsive and state prefixes have been removed. */
export const layoutContract = {
  allowedClasses: [
    "-?m[trblxyse]?-(?:auto|px|[0-9.]+|step-[0-9]+)",
    "(?:(?:min|max)-)?w-[a-z0-9./-]+",
    "(?:inline-)?flex",
    "flex-(?:[0-9]+|auto|initial|none|row|col|row-reverse|col-reverse|wrap|nowrap|wrap-reverse)",
    "(?:grow|shrink)(?:-[0-9]+)?",
    "basis-[a-z0-9./-]+",
    "self-(?:auto|start|end|center|stretch|baseline)",
    "-?order-(?:first|last|none|[0-9]+)",
  ],
  allowedStyles: [
    "margin", "marginTop", "marginRight", "marginBottom", "marginLeft",
    "marginInline", "marginInlineStart", "marginInlineEnd",
    "marginBlock", "marginBlockStart", "marginBlockEnd",
    "width", "minWidth", "maxWidth",
    "flex", "flexGrow", "flexShrink", "flexBasis", "flexDirection", "flexWrap", "alignSelf", "order",
  ],
} as const satisfies Required<Pick<ComponentMeta, "allowedClasses" | "allowedStyles">>;

type LayoutKey = typeof layoutContract.allowedStyles[number];
export type LayoutStyle = Pick<CSSProperties, LayoutKey> &
  Partial<Record<Exclude<keyof CSSProperties, LayoutKey>, never>>;

// Preserve native refs, discriminated unions and headless roots without a style prop.
type WithLayout<P> = P extends unknown
  ? "style" extends keyof P ? Omit<P, "style"> & { style?: LayoutStyle } : P
  : never;
export type UiProps<T extends ElementType> = WithLayout<ComponentProps<T>>;
