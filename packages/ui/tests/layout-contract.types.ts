import type { ComponentProps, CSSProperties } from "react";
import type { Button, DialogContent, Input, Progress, SearchField } from "../src";

declare function render<P>(props: P): void;
declare const fullStyle: CSSProperties;

render<ComponentProps<typeof Button>>({ className: "mr-auto", style: { flex: 1 }, ref: () => {} });
render<ComponentProps<typeof Input>>({ fieldSize: "sm", style: { maxWidth: 320 } });
render<ComponentProps<typeof DialogContent>>({ size: "sm", style: { marginInline: "auto" } });

// @ts-expect-error Use Button's variant instead of overriding its palette.
render<ComponentProps<typeof Button>>({ style: { backgroundColor: "red" } });
// @ts-expect-error A predeclared style object must be narrowed too.
render<ComponentProps<typeof Input>>({ style: fullStyle });
// @ts-expect-error Radix wrappers respect the same layout restriction.
render<ComponentProps<typeof Progress>>({ style: { height: 2 } });
// @ts-expect-error Search fields need an accessible name.
render<ComponentProps<typeof SearchField>>({ placeholder: "搜索" });
