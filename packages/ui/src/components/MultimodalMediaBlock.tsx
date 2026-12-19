import type { MultimodalStreamItem } from "@sololab/shared-types";
import {
  Attachment,
  AttachmentPreview,
  AttachmentInfo,
  Attachments,
  type AttachmentData,
} from "../ai-elements/attachments";

export interface MultimodalMediaBlockProps {
  items: MultimodalStreamItem[];
  onOpenItem?: (item: MultimodalStreamItem) => void;
}

export function MultimodalMediaBlock({
  items,
  onOpenItem,
}: MultimodalMediaBlockProps) {
  if (items.length === 0) return null;

  return (
    <Attachments variant="list">
      {items.map((item) => {
        if (item.type === "image" && item.dataUrl) {
          return (
            <img
              key={item.id}
              src={item.dataUrl}
              alt={item.title}
              loading="lazy"
              className="h-auto max-w-full rounded-card"
            />
          );
        }
        const data: AttachmentData =
          item.type === "resource_link"
            ? {
                id: item.id,
                type: "source-document",
                sourceId: item.uri,
                title: item.name,
                mediaType: item.meta ?? "text/uri-list",
              }
            : {
                id: item.id,
                type: "file",
                filename: item.type === "image" ? item.title : item.name,
                mediaType: item.type === "image" ? item.mimeType : "audio/wav",
                url: item.type === "image" ? (item.dataUrl ?? "") : "",
              };
        return (
          <Attachment
            data={data}
            key={item.id}
            onClick={() => onOpenItem?.(item)}
          >
            <AttachmentPreview />
            <AttachmentInfo />
            {item.type === "audio" && item.durationLabel}
            {item.type === "image" && item.sourceLabel}
          </Attachment>
        );
      })}
    </Attachments>
  );
}
