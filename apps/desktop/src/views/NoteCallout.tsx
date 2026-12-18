import { createReactBlockSpec } from "@blocknote/react";
import { CircleCheck, Info, Lightbulb, TriangleAlert } from "lucide-react";

const tones = [
  { type: "tip", label: "提示", Icon: Lightbulb },
  { type: "info", label: "信息", Icon: Info },
  { type: "warning", label: "注意", Icon: TriangleAlert },
  { type: "success", label: "完成", Icon: CircleCheck },
] as const;

export const createCallout = createReactBlockSpec(
  {
    type: "callout",
    propSchema: { tone: { default: "tip", values: ["tip", "info", "warning", "success"] } },
    content: "inline",
  },
  {
    render({ block, editor, contentRef }) {
      const index = tones.findIndex((tone) => tone.type === block.props.tone);
      const { Icon, label } = tones[index] ?? tones[0];
      const next = tones[(index + 1) % tones.length];
      return (
        <div className="sl-note-callout" data-tone={block.props.tone}>
          <button
            type="button"
            contentEditable={false}
            title={`${label} · 点击切换为${next.label}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.updateBlock(block, { props: { tone: next.type } })}
          >
            <Icon size={18} />
          </button>
          <div ref={contentRef} className="min-w-0 flex-1" />
        </div>
      );
    },
    toExternalHTML({ contentRef }) {
      return <blockquote ref={contentRef} />;
    },
  },
);
