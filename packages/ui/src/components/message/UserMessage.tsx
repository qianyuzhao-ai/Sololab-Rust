import {
  Attachment,
  AttachmentInfo,
  AttachmentPreview,
  Attachments,
} from "../../ai-elements/attachments";
import { useState } from "react";
import { Pencil } from "lucide-react";
import { Button } from "../../ui/button";
import { Message, MessageContent, MessageFooter } from "../../ui/message";
import { MessageResponse } from "../../ai-elements/message";
import type { PromptAttachment } from "@sololab/shared-types";
import {
  ImagePreview,
  MessageImage,
  messageRemarkPlugins,
} from "./MessageImage";
import { TextActions } from "./TextActions";
import type { TimelineEntry } from "./turns";

export function UserMessage({
  entry,
  loadImage,
  onResend,
  disabled,
}: {
  entry: Extract<TimelineEntry, { kind: "user" }>;
  loadImage?: (path: string) => Promise<Blob>;
  onResend?: (text: string, files: PromptAttachment[]) => Promise<boolean>;
  disabled?: boolean;
}) {
  const files = entry.attachments?.filter((item) => typeof item === "string");
  const images = entry.attachments?.filter((item) => typeof item !== "string");
  const [edit, setEdit] = useState<string>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const time = new Date(entry.createdAt);
  const canResend =
    !!entry.files?.length ||
    !entry.attachments?.length ||
    entry.attachments.every(
      (item) =>
        typeof item !== "string" &&
        /^data:image\/[\w.+-]+;base64,/i.test(item.imageUrl),
    );
  async function resend() {
    if (!onResend || !edit?.trim() || sending || disabled) return;
    setSending(true);
    setError("");
    try {
      const attachments =
        entry.files ??
        images?.map(({ name, imageUrl }) => ({
          name,
          content: {
            type: "image" as const,
            mimeType: imageUrl.slice(5, imageUrl.indexOf(";")),
            data: imageUrl.slice(imageUrl.indexOf(",") + 1),
          },
        })) ??
        [];
      if (canResend && (await onResend(edit, attachments))) setEdit(undefined);
      else setError("发送未确认，请核对会话。");
    } catch (err) {
      setError(String(err));
    } finally {
      setSending(false);
    }
  }
  return (
    <Message align="end">
      <MessageContent className="group/prompt w-fit max-w-4/5 gap-1.5">
        {edit === undefined ? (
          <div
            data-slot="bubble-content"
            data-message-body=""
            className="flex w-fit max-w-full flex-col gap-2 rounded-2xl bg-muted px-4 py-2.5 text-sm leading-relaxed wrap-anywhere [&_p]:whitespace-pre-line"
          >
            {entry.text && (
              <MessageResponse
                isAnimating={false}
                remarkPlugins={messageRemarkPlugins}
                components={{
                  img: (props) => (
                    <MessageImage {...props} loadImage={loadImage} />
                  ),
                }}
              >
                {entry.text}
              </MessageResponse>
            )}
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
          </div>
        ) : (
          <textarea
            autoFocus
            aria-label="编辑消息"
            value={edit}
            disabled={sending}
            className="min-h-24 w-96 max-w-full resize-y rounded-xl border bg-background px-3 py-2 text-sm focus-visible:outline-ring"
            onChange={(e) => setEdit(e.target.value)}
          />
        )}
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
        <MessageFooter
          className={
            edit === undefined
              ? "gap-1 px-0 [@media(hover:hover)]:opacity-0 group-hover/prompt:opacity-100 group-focus-within/prompt:opacity-100"
              : "gap-1 px-0"
          }
        >
          {edit === undefined ? (
            <>
              {Number.isFinite(+time) && (
                <time
                  dateTime={time.toISOString()}
                  title={time.toLocaleString("zh-CN")}
                >
                  {time.toLocaleTimeString("zh-CN", {
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </time>
              )}
              <TextActions text={entry.text} />
              {onResend && (
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label="编辑并重新发送"
                  title={canResend ? "编辑并重新发送" : "历史附件内容不可用"}
                  disabled={disabled || !canResend}
                  onClick={() => setEdit(entry.text)}
                >
                  <Pencil />
                </Button>
              )}
            </>
          ) : (
            <>
              <Button
                size="xs"
                variant="ghost"
                disabled={sending}
                onClick={() => {
                  setEdit(undefined);
                  setError("");
                }}
              >
                取消
              </Button>
              <Button
                size="xs"
                disabled={disabled || sending || !edit.trim()}
                onClick={resend}
              >
                重新发送
              </Button>
            </>
          )}
        </MessageFooter>
      </MessageContent>
    </Message>
  );
}
