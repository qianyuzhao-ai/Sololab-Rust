// Shared SoloLab controls. See DESIGN.md for their styling contracts.
export * from "./lib/utils";
export type { ComponentMeta, LayoutStyle, UiProps } from "./component-meta";
export * from "./ui/action-menu";
export * from "./ui/badge";
export * from "./ui/button";
export * from "./ui/card";
export * from "./ui/chip";
export * from "./ui/collapsible";
export * from "./ui/dialog";
export * from "./ui/dropdown-menu";
export * from "./ui/hover-card";
export * from "./ui/input";
export * from "./ui/kbd";
export * from "./ui/message";
export * from "./ui/native-select";
export * from "./ui/navigation-item";
export * from "./ui/progress";
export * from "./ui/search-field";
export * from "./ui/segmented-control";
export * from "./ui/scroll-shadow";
export * from "./ui/settings-group";
export * from "./ui/sparkline";
export * from "./ui/switch";
export * from "./ui/tabs";
export * from "./ui/textarea";
export * from "./ui/tooltip";
export * from "./ui/trace";

// SoloLab domain workbench components
export * from "./components/CliBrandLogo";
export * from "./components/AttachmentCards";
export * from "./components/ContextUsageRing";
export * from "./components/PromptComposer";
export { conversationColumn } from "./components/conversationLayout";
export { visiblePrompt, replayedPrompt, wirePrompt } from "./components/prompt/noteLinks";
export { buildModelMenu } from "./components/prompt/modelMenu";
export {
  MAX_INLINE_IMAGE_BYTES,
  MAX_INLINE_TEXT_BYTES,
  createPathReferenceAttachment,
  isOversizedAttachment,
  readAttachment,
  type OversizedAttachmentContext,
  type ReadAttachmentOptions,
} from "./components/prompt/attachments";
export * from "./components/ConversationStream";
export * from "./components/MarkdownContent";
export * from "./components/FileEditJumpCard";
export * from "./components/TerminalStreamCard";
export * from "./components/SubagentList";
export * from "./components/SystemStreamDivider";
export * from "./components/MultimodalMediaBlock";
export * from "./components/QuestionFormCard";
export * from "./components/StreamNoticeBanner";
export * from "./components/UnifiedDiffViewer";
export * from "./components/message/MessageStream";
export { AgyTaskDock, type AgyTaskDockProps } from "./components/message/AgyTaskDock";
export { extractLatestTurnPlan, summarizePlanEntries } from "./components/message/agyStream";
export * from "./components/message/turns";
export type { StreamPermission } from "./components/message/Approval";
export { linkEditChanges, type StreamChange, type TerminalLiveOutput } from "./components/message/results";
export * from "./shortcuts";
