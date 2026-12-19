import type { UiProps } from "../component-meta";
import { cn } from "../lib/utils";

function MessageGroup({ className, ...props }: UiProps<"div">) {
  return (
    <div
      data-slot="message-group"
      className={cn("flex min-w-0 flex-col gap-2", className)}
      {...props}
    />
  );
}

function MessageRow({
  className,
  align = "start",
  ...props
}: UiProps<"div"> & { align?: "start" | "end" }) {
  return (
    <div
      data-slot="message"
      data-align={align}
      className={cn(
        "group/message relative flex w-full min-w-0 gap-2 text-body data-[align=end]:flex-row-reverse",
        className,
      )}
      {...props}
    />
  );
}

function MessageAvatar({ className, ...props }: UiProps<"div">) {
  return (
    <div
      data-slot="message-avatar"
      className={cn(
        "flex w-fit min-w-8 shrink-0 items-center justify-center self-end overflow-hidden rounded-pill bg-surface-panel group-has-data-[slot=message-footer]/message:-translate-y-8",
        className,
      )}
      {...props}
    />
  );
}

function MessageBody({ className, ...props }: UiProps<"div">) {
  return (
    <div
      data-slot="message-content"
      className={cn(
        "flex w-full min-w-0 flex-col gap-3 leading-relaxed wrap-break-word group-data-[align=end]/message:gap-2 group-data-[align=end]/message:leading-normal group-data-[align=end]/message:*:data-slot:self-end",
        className,
      )}
      {...props}
    />
  );
}

function MessageHeader({ className, ...props }: UiProps<"div">) {
  return (
    <div
      data-slot="message-header"
      className={cn(
        "flex max-w-full min-w-0 items-center px-3 text-caption font-medium text-content-secondary group-has-data-[variant=ghost]/message:px-0",
        className,
      )}
      {...props}
    />
  );
}

function MessageFooter({ className, reveal, ...props }: UiProps<"div"> & { reveal?: boolean }) {
  return (
    <div
      data-slot="message-footer"
      className={cn(
        "flex max-w-full min-w-0 items-center gap-2 text-caption font-medium text-content-secondary group-data-[align=end]/message:justify-end group-data-[align=end]/message:gap-1",
        reveal && "[@media(hover:hover)]:opacity-0 group-hover/message:opacity-100 group-focus-within/message:opacity-100",
        className,
      )}
      {...props}
    />
  );
}

export {
  MessageRow,
  MessageAvatar,
  MessageBody,
  MessageFooter,
  MessageGroup,
  MessageHeader,
};
