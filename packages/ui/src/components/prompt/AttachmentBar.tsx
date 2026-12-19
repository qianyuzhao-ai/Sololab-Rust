import { useState } from "react";
import type { PromptAttachment } from "@sololab/shared-types";
import { ScrollShadow } from "../../ui/scroll-shadow";
import {
  FileAttachmentCard,
  ImageAttachmentTile,
  ImageLightbox,
  type ImageLightboxItem,
} from "../AttachmentCards";
import { estimateAttachmentBytes } from "../attachmentMeta";

interface AttachmentBarProps {
  files: PromptAttachment[];
  busy: boolean;
  remove: (file: PromptAttachment) => void;
}

export function AttachmentBar({ files, busy, remove }: AttachmentBarProps) {
  const [lightbox, setLightbox] = useState<ImageLightboxItem | null>(null);

  return (
    <>
      <ScrollShadow
        orientation="horizontal"
        horizontalWheel
        aria-label="附件"
        role="group"
      >
        <div className="flex items-center gap-2.5 pt-2 pr-2 pb-0.5 pl-2.5">
          {files.map((file) => {
            const sizeBytes = estimateAttachmentBytes(file);
            if (file.content.type === "image") {
              const src = `data:${file.content.mimeType};base64,${file.content.data}`;
              return (
                <ImageAttachmentTile
                  key={file.name}
                  src={src}
                  name={file.name}
                  onPreview={() => setLightbox({ src, name: file.name, sizeBytes })}
                  onRemove={() => remove(file)}
                />
              );
            }
            return (
              <FileAttachmentCard
                key={file.name}
                name={file.name}
                sizeBytes={sizeBytes}
                onRemove={() => remove(file)}
              />
            );
          })}
          {busy && (
            <span className="px-1 text-caption text-content-secondary">
              正在读取附件…
            </span>
          )}
        </div>
      </ScrollShadow>
      <ImageLightbox item={lightbox} onClose={() => setLightbox(null)} />
    </>
  );
}
