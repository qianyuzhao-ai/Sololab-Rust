import { useEffect, useRef, useState } from "react";
import { SuggestionMenu } from "@blocknote/core/extensions";
import { useBlockNoteEditor, useExtensionState, type DefaultReactSuggestionItem, type SuggestionMenuProps } from "@blocknote/react";
import { FileText } from "lucide-react";
import { highlightQuery, useAnimatedHeight } from "./highlight";

export interface NoteLinkSuggestionItem extends DefaultReactSuggestionItem {
  pageId: string;
}

export function NoteLinkMenu({
  items,
  selectedIndex,
  onItemClick,
}: SuggestionMenuProps<NoteLinkSuggestionItem>) {
  const editor = useBlockNoteEditor();
  const query = useExtensionState(SuggestionMenu, {
    editor,
    selector: state => state?.query ?? "",
  }) ?? "";

  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);

  const activeIndex = hoveredIndex !== null && hoveredIndex < items.length
    ? hoveredIndex
    : (selectedIndex ?? 0);

  useEffect(() => {
    setHoveredIndex(null);
  }, [selectedIndex, query]);

  useEffect(() => {
    itemRefs.current[selectedIndex ?? 0]?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  const { height, animate } = useAnimatedHeight(
    innerRef,
    264,
    `${items.length}:${query}`,
  );

  if (!items.length) {
    return <div className="bn-suggestion-menu sl-mention-menu sl-slash-empty" role="listbox" aria-label="链接到笔记">
      <div className="sl-slash-empty-text">没有找到匹配的笔记</div>
    </div>;
  }

  return <div
    className="bn-suggestion-menu sl-mention-menu"
    role="listbox"
    aria-label="链接到笔记"
    data-animate-height={animate ? "true" : "false"}
    style={height ? { height } : undefined}
    onMouseDown={e => e.preventDefault()}
  >
    <div ref={innerRef} className="sl-mention-inner">
      {items.map((item, index) => {
        const isSelected = index === activeIndex;
        return <div
          key={item.pageId}
          ref={el => { itemRefs.current[index] = el; }}
          role="option"
          aria-selected={isSelected}
          data-active={isSelected ? "true" : "false"}
          className="sl-mention-item"
          onPointerMove={e => {
            if (lastPointer.current?.x === e.clientX && lastPointer.current?.y === e.clientY) return;
            lastPointer.current = { x: e.clientX, y: e.clientY };
            if (hoveredIndex !== index) setHoveredIndex(index);
          }}
          onClick={() => onItemClick?.(item)}
        >
          <span className="sl-mention-icon" aria-hidden="true">
            <FileText />
          </span>
          <span className="sl-mention-title">{highlightQuery(item.title, query)}</span>
          {item.subtext && <span className="sl-mention-path">{item.subtext}</span>}
        </div>;
      })}
    </div>
  </div>;
}
