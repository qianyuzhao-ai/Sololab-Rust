import {
  Attachment,
  AttachmentInfo,
  AttachmentPreview,
  Attachments,
} from "../../ai-elements/attachments";
import { Message, MessageContent } from "../../ai-elements/message";
import { TextActions } from "./TextActions";
import type { TimelineEntry } from "./turns";

export function UserMessage({
  entry,
  onQuote,
  onReuse,
}: {
  entry: Extract<TimelineEntry, { kind: "user" }>;
  onQuote?: (text: string) => void;
  onReuse?: (text: string) => void;
}) {
  return (
    <Message from="user">
      <MessageContent data-message-body="">
        {!!entry.attachments?.length && (
          <Attachments variant="inline">
            {entry.attachments.map((filename, index) => (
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
        <span className="whitespace-pre-wrap wrap-anywhere">{entry.text}</span>
      </MessageContent>
      <div className="self-end">
        <TextActions text={entry.text} onQuote={onQuote} onReuse={onReuse} />
      </div>
    </Message>
  );
}
