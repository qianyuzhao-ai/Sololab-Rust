import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";
import data from "virtual:sololab-design";

export const { design, jobs } = data;
export const extra = design["x-sololab"];
export const variable = (key: string) => `var(--${key})`;
export const color = (role: string) => variable(`color-${role}`);
export const ReadoutContext = createContext(0);

// Measure the actual sample after layout, including system theme and font changes.
// One refresh signal for the page keeps the icon grid free of individual observers.
export function useReadout<T extends Element = HTMLDivElement, Value = string>(read: (element: T) => Value) {
  const ref = useRef<T>(null);
  const revision = useContext(ReadoutContext);
  const [value, setValue] = useState<Value>();
  useLayoutEffect(() => {
    if (ref.current) setValue(read(ref.current));
  }, [revision]);
  return [ref, value] as const;
}
