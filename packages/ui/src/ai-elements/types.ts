/**
 * Structural types matching Vercel `ai` UI contracts used by official AI Elements
 * without requiring the cloud runtime package in our pure-ACP workbench.
 */
export interface FileUIPart {
  type: "file";
  url: string;
  mediaType: string;
  filename?: string;
}

export interface SourceDocumentUIPart {
  type: "source-document";
  sourceId: string;
  mediaType: string;
  title: string;
  filename?: string;
}
