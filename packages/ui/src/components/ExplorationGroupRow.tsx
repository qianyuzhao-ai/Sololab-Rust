import { useMemo } from "react";
import { FileTextIcon, GlobeIcon, SearchIcon } from "lucide-react";
import type { ToolCallSnapshot } from "@sololab/shared-types";
import {
  ChainOfThought,
  ChainOfThoughtContent,
  ChainOfThoughtHeader,
  ChainOfThoughtSearchResult,
  ChainOfThoughtSearchResults,
  ChainOfThoughtStep,
} from "../ai-elements/chain-of-thought";

export interface ExplorationGroupRowProps {
  toolCalls: ToolCallSnapshot[];
  defaultExpanded?: boolean;
}

function classifyTag(tc: ToolCallSnapshot): "Read" | "Search" | "Web" {
  const titleLower = (tc.title ?? "").toLowerCase();
  if (
    tc.kind === "fetch" ||
    titleLower.startsWith("web search") ||
    titleLower.startsWith("open page") ||
    titleLower.startsWith("find in page")
  ) {
    return "Web";
  }
  if (tc.kind === "search" || titleLower.includes("search")) {
    return "Search";
  }
  return "Read";
}

function formatTarget(tc: ToolCallSnapshot): string {
  if (tc.locations.length > 0) {
    const loc = tc.locations[0];
    return loc.line ? `${loc.path}:${loc.line}` : loc.path;
  }
  return tc.title || tc.toolCallId;
}

export function ExplorationGroupRow({
  toolCalls,
  defaultExpanded = false,
}: ExplorationGroupRowProps) {
  const grouped = useMemo(() => {
    const reads: ToolCallSnapshot[] = [];
    const searches: ToolCallSnapshot[] = [];
    const webs: ToolCallSnapshot[] = [];
    let running = false;

    for (const tc of toolCalls) {
      const tag = classifyTag(tc);
      if (tag === "Read") reads.push(tc);
      else if (tag === "Search") searches.push(tc);
      else webs.push(tc);
      if (tc.status === "in_progress" || tc.status === "pending") {
        running = true;
      }
    }
    return { reads, running, searches, webs };
  }, [toolCalls]);

  if (toolCalls.length === 0) return null;

  return (
    <ChainOfThought defaultOpen={defaultExpanded}>
      <ChainOfThoughtHeader />
      <ChainOfThoughtContent>
        {grouped.reads.length > 0 && (
          <ChainOfThoughtStep
            icon={FileTextIcon}
            label={`Read ${grouped.reads.length} files`}
            status={grouped.running ? "active" : "complete"}
          >
            <ChainOfThoughtSearchResults>
              {grouped.reads.map((tc) => (
                <ChainOfThoughtSearchResult key={tc.toolCallId}>
                  {formatTarget(tc)}
                </ChainOfThoughtSearchResult>
              ))}
            </ChainOfThoughtSearchResults>
          </ChainOfThoughtStep>
        )}

        {grouped.searches.length > 0 && (
          <ChainOfThoughtStep
            icon={SearchIcon}
            label={`Ran ${grouped.searches.length} code searches`}
            status={grouped.running ? "active" : "complete"}
          >
            <ChainOfThoughtSearchResults>
              {grouped.searches.map((tc) => (
                <ChainOfThoughtSearchResult key={tc.toolCallId}>
                  {formatTarget(tc)}
                </ChainOfThoughtSearchResult>
              ))}
            </ChainOfThoughtSearchResults>
          </ChainOfThoughtStep>
        )}

        {grouped.webs.length > 0 && (
          <ChainOfThoughtStep
            icon={GlobeIcon}
            label={`Searched the web (${grouped.webs.length})`}
            status={grouped.running ? "active" : "complete"}
          >
            <ChainOfThoughtSearchResults>
              {grouped.webs.map((tc) => (
                <ChainOfThoughtSearchResult key={tc.toolCallId}>
                  {formatTarget(tc)}
                </ChainOfThoughtSearchResult>
              ))}
            </ChainOfThoughtSearchResults>
          </ChainOfThoughtStep>
        )}
      </ChainOfThoughtContent>
    </ChainOfThought>
  );
}
