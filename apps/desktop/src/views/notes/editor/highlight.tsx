import { Fragment, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";

/** Highlights case-insensitive query matches inside menu item labels. */
export function highlightQuery(text: string, query: string): ReactNode {
  const needle = query.trim();
  if (!needle) return text;

  const lowerText = text.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  const idx = lowerText.indexOf(lowerNeedle);
  if (idx >= 0) {
    return <>
      {text.slice(0, idx)}
      <mark className="sl-ed-match">{text.slice(idx, idx + needle.length)}</mark>
      {text.slice(idx + needle.length)}
    </>;
  }

  // Fuzzy subsequence fallback so "/he" or "@mi" highlights matched characters cleanly.
  const chars = [...text];
  const matched = new Set<number>();
  let cursor = 0;
  for (const ch of lowerNeedle) {
    const found = lowerText.indexOf(ch, cursor);
    if (found < 0) return text;
    matched.add(found);
    cursor = found + 1;
  }
  const nodes: ReactNode[] = [];
  let buf = "";
  let inMark = false;
  chars.forEach((ch, i) => {
    const isHit = matched.has(i);
    if (isHit !== inMark && buf) {
      nodes.push(inMark ? <mark key={i} className="sl-ed-match">{buf}</mark> : <Fragment key={i}>{buf}</Fragment>);
      buf = "";
    }
    inMark = isHit;
    buf += ch;
  });
  if (buf) {
    nodes.push(inMark ? <mark key="end" className="sl-ed-match">{buf}</mark> : <Fragment key="end">{buf}</Fragment>);
  }
  return nodes;
}

/** Smoothly transitions a popover's height as filtered results grow or shrink. */
export function useAnimatedHeight(innerRef: RefObject<HTMLElement | null>, maxHeight: number, depKey: string) {
  const [height, setHeight] = useState<number | undefined>(undefined);
  const initialized = useRef(false);

  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const measure = () => {
      const next = Math.min(Math.ceil(el.scrollHeight), maxHeight);
      if (next > 0) setHeight(next);
    };
    measure();
    initialized.current = true;
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [innerRef, maxHeight, depKey]);

  return { height, animate: initialized.current };
}
