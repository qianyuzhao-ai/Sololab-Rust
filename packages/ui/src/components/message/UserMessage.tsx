import {
  Attachment,
  AttachmentInfo,
  AttachmentPreview,
  Attachments,
} from "../../ai-elements/attachments";
import { Message, MessageContent } from "../../ai-elements/message";
import { ImagePreview } from "./MessageImage";
import { TextActions } from "./TextActions";
import type { TimelineEntry } from "./turns";

export function UserMessage({
  entry,
  loadImage,
  onQuote,
  onReuse,
}: {
  entry: Extract<TimelineEntry, { kind: "user" }>;
  loadImage?: (path: string) => Promise<Blob>;
  onQuote?: (text: string) => void;
  onReuse?: (text: string) => void;
}) {
  const files = entry.attachments?.filter((item) => typeof item === "string");
  const images = entry.attachments?.filter((item) => typeof item !== "string");
  return (
    <Message from="user">
      <MessageContent data-message-body="">
        {!!images?.length && (
          <div className="flex max-w-full flex-wrap justify-end gap-2">
            {images.map((image, index) => (
              <ImagePreview
                key={index}
                src={image.imageUrl}
                alt={image.name}
                loadImage={loadImage}
              />
            ))}
          </div>
        )}
        {!!files?.length && (
          <Attachments variant="inline">
            {files.map((filename, index) => (
              <Attachment
                key={index}
                data={{
                  id: entry.id + "-" + index,
                  type: "file",
                  filename,
                  mediaType: "application/octet-stream",
                  url: "",
                }}
              >
                <AttachmentPreview />
                <AttachmentInfo />
              </Attachment>
            ))}
          </Attachments>
        )}
        {entry.text && (
          <span className="whitespace-pre-wrap wrap-anywhere">
            {entry.text}
          </span>
        )}
      </MessageContent>
      {entry.text && (
        <div className="self-end">
          <TextActions text={entry.text} onQuote={onQuote} onReuse={onReuse} />
        </div>
      )}
    </Message>
  );
}
