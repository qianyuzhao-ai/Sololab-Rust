import { useMemo, useRef, useState, type ComponentProps } from "react";
import { defaultComponents } from "streamdown";
import { editablePrompt, editPrompt, mcpAnchor, noteAnchor, submittedPrompt, visiblePrompt } from "../prompt/noteLinks";
import { ImageOff, Pencil } from "lucide-react";
import { Button } from "../../ui/button";
import { Textarea } from "../../ui/textarea";
import { MessageRow, MessageBody, MessageFooter } from "../../ui/message";
import { MessageResponse } from "../../ai-elements/message";
import type { PromptAttachment } from "@sololab/shared-types";
import {
  FileAttachmentCard,
  ImageAttachmentTile,
  ImageLightbox,
  type ImageLightboxItem,
} from "../AttachmentCards";
import {
  estimateAttachmentBytes,
  estimateBase64Bytes,
} from "../attachmentMeta";
import {
  useMessageImageComponents,
  messageRemarkPlugins,
  resolveLocalImagePath,
  useLocalImage,
} from "./MessageImage";
import { TextActions } from "./TextActions";
import type { TimelineEntry } from "./turns";

function UserMessageImageTile({
  src,
  name,
  title,
  sizeBytes,
  loadImage,
  onPreview,
}: {
  src: string;
  name: string;
  title?: string;
  sizeBytes?: number;
  loadImage?: (path: string) => Promise<Blob>;
  onPreview: (item: ImageLightboxItem) => void;
}) {
  const inline = src.startsWith("data:image/") || src.startsWith("blob:");
  const path = resolveLocalImagePath(src);
  const result = useLocalImage(path, loadImage);
  const url = inline ? src : result?.url;
  const [failed, setFailed] = useState<string>();

  if (!inline && path && loadImage && !result) {
    return (
      <div
        role="status"
        aria-label={`正在加载图片 ${name}`}
        className="size-14 shrink-0 animate-pulse rounded-card border border-line bg-surface-panel"
      />
    );
  }

  if (!url || url === failed) {
    return (
      <div
        title={result?.error ? `${result.error} · ${name}` : name}
        className="flex size-14 shrink-0 flex-col items-center justify-center gap-1 rounded-card border border-line bg-surface-panel px-1 text-center text-content-tertiary"
      >
        <ImageOff className="size-4" aria-hidden="true" />
        <span className="max-w-full truncate text-micro leading-tight">
          无法加载
        </span>
      </div>
    );
  }

  return (
    <ImageAttachmentTile
      src={url}
      name={name}
      title={title}
      onPreview={() => onPreview({ src: url, name, sizeBytes })}
      onError={() => setFailed(url)}
    />
  );
}

export function UserMessage({
  entry,
  loadImage,
  onResend,
  onOpenNote,
  disabled,
}: {
  entry: Extract<TimelineEntry, { kind: "user" }>;
  loadImage?: (path: string) => Promise<Blob>;
  onResend?: (text: string, files: PromptAttachment[], noteIds?: string[]) => Promise<boolean>;
  onOpenNote?: (id: string) => void;
  disabled?: boolean;
}) {
  const imageComponents = useMessageImageComponents(loadImage);
  const openNote = useRef(onOpenNote);
  openNote.current = onOpenNote;
  const components = useMemo(() => ({
    ...imageComponents,
    a: (props: ComponentProps<typeof defaultComponents.a>) => {
      const server = mcpAnchor.exec(props.href ?? "")?.[1];
      if (server) {
        return <span data-mcp-server={server} className="rounded-tiny bg-tag-purple-surface px-1 text-tag-purple">{props.children}</span>;
      }
      const id = noteAnchor.exec(props.href ?? "")?.[1];
      if (!id || !openNote.current) return <defaultComponents.a {...props} />;
      return <a href={props.href} className="rounded-tiny bg-tag-blue-surface px-1 text-tag-blue underline underline-offset-2"
        onClick={e => { e.preventDefault(); openNote.current?.(id); }}>{props.children}</a>;
    },
  }), [imageComponents]);
  const files = entry.attachments?.filter((item) => typeof item === "string");
  const images = entry.attachments?.filter((item) => typeof item !== "string");
  const hasAttachments = Boolean(images?.length || files?.length);
  const [edit, setEdit] = useState<ReturnType<typeof editablePrompt>>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [lightbox, setLightbox] = useState<ImageLightboxItem | null>(null);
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
    if (!onResend || !edit?.text.trim() || sending || disabled) return;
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
      const { text, ids } = submittedPrompt(edit);
      if (canResend && (await onResend(text, attachments, ids))) setEdit(undefined);
      else setError("发送未确认，请核对会话。");
    } catch (err) {
      setError(String(err));
    } finally {
      setSending(false);
    }
  }

  function findAttachmentSize(name: string, imageUrl?: string): number | undefined {
    const matched = entry.files?.find((file) => file.name === name);
    if (matched) return estimateAttachmentBytes(matched);
    if (imageUrl && /^data:image\/[\w.+-]+;base64,/i.test(imageUrl)) {
      const comma = imageUrl.indexOf(",");
      if (comma >= 0) return estimateBase64Bytes(imageUrl.slice(comma + 1));
    }
    return undefined;
  }

  function findAttachmentPath(name: string): string | undefined {
    return entry.files?.find((file) => file.name === name)?.path;
  }

  return (
    <>
      <MessageRow align="end">
        <MessageBody className="w-fit max-w-4/5">
          {hasAttachments && (
            <div
              data-slot="user-attachments"
              aria-label="消息附件"
              className="flex max-w-full flex-wrap items-center justify-end gap-2.5"
            >
              {images?.map((image, index) => (
                <UserMessageImageTile
                  key={`img-${index}-${image.name}`}
                  src={image.imageUrl}
                  name={image.name}
                  title={findAttachmentPath(image.name)}
                  sizeBytes={findAttachmentSize(image.name, image.imageUrl)}
                  loadImage={loadImage}
                  onPreview={setLightbox}
                />
              ))}
              {files?.map((filename, index) => (
                <FileAttachmentCard
                  key={`file-${index}-${filename}`}
                  name={filename}
                  title={findAttachmentPath(filename)}
                  sizeBytes={findAttachmentSize(filename)}
                />
              ))}
            </div>
          )}
          {edit === undefined ? (
            entry.text ? (
              <div
                data-slot="bubble-content"
                data-message-body=""
                className="flex w-fit max-w-full flex-col gap-2 rounded-sheet rounded-br-compact bg-surface-muted px-4 py-3 text-body leading-relaxed wrap-anywhere [&_p]:whitespace-pre-line"
              >
                <MessageResponse
                  isAnimating={false}
                  remarkPlugins={messageRemarkPlugins}
                  components={components}
                >
                  {entry.text}
                </MessageResponse>
              </div>
            ) : null
          ) : (
            <Textarea
              size="lg"
              autoFocus
              aria-label="编辑消息"
              value={edit.text}
              disabled={sending}
              className="w-96 max-w-full"
              onChange={(e) => setEdit(editPrompt(edit, e.target.value, e.target.selectionStart))}
            />
          )}
          {error && (
            <p role="alert" className="text-caption text-status-error">
              {error}
            </p>
          )}
          <MessageFooter reveal={edit === undefined}>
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
                <TextActions text={visiblePrompt(entry.text)} />
                {onResend && (
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="编辑并重新发送"
                    title={canResend ? "编辑并重新发送" : "历史附件内容不可用"}
                    disabled={disabled || !canResend}
                    onClick={() => setEdit(editablePrompt(entry.text, entry.noteIds))}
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
                  disabled={disabled || sending || !edit.text.trim()}
                  onClick={resend}
                >
                  重新发送
                </Button>
              </>
            )}
          </MessageFooter>
        </MessageBody>
      </MessageRow>
      <ImageLightbox item={lightbox} onClose={() => setLightbox(null)} />
    </>
  );
}
