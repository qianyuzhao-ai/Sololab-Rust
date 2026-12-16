import { ScrollShadow } from "../../ui/scroll-shadow";
import { FileText, X } from "lucide-react";
import type { PromptAttachment } from "@sololab/shared-types";

interface AttachmentBarProps {
  files: PromptAttachment[];
  busy: boolean;
  showNames: boolean;
  remove: (file: PromptAttachment) => void;
}

export function AttachmentBar({
  files,
  busy,
  showNames,
  remove,
}: AttachmentBarProps) {
  return (
    <ScrollShadow
      orientation="horizontal"
      horizontalWheel
      aria-label="附件"
      role="group"
      className="overscroll-x-contain"
      contentClassName={
        showNames ? "items-center gap-2 px-6" : "items-center gap-2"
      }
    >
      {files.map((file) => (
        <div
          key={file.name}
          title={file.name}
          className={`group/file relative flex items-center rounded-lg border border-oreo-border bg-oreo-surface ${showNames ? "h-7 gap-1.5 pr-2 pl-[3px] text-xs font-semibold" : "size-9 justify-center"}`}
        >
          {file.content.type === "image" ? (
            <img
              alt=""
              className={
                showNames
                  ? "size-5 rounded object-cover"
                  : "size-full rounded-[7px] object-cover"
              }
              src={`data:${file.content.mimeType};base64,${file.content.data}`}
            />
          ) : (
            <FileText
              className="size-5 text-oreo-secondary"
              strokeWidth={1.25}
            />
          )}
          {showNames && <span className="max-w-48 truncate">{file.name}</span>}
          <button
            type="button"
            aria-label={"移除 " + file.name}
            onClick={() => remove(file)}
            className={`absolute inset-y-0 left-0 grid cursor-pointer place-items-center bg-oreo-surface opacity-0 group-hover/file:opacity-100 focus-visible:opacity-100 ${showNames ? "w-[26px] rounded-l-lg" : "w-full rounded-lg"}`}
          >
            <X size={14} />
          </button>
        </div>
      ))}
      {busy && <span className="text-xs">正在读取附件…</span>}
    </ScrollShadow>
  );
}
