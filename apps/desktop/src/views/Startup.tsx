import { SquareTerminal } from "lucide-react";

export function Startup({ status }: { status: string }) {
  return (
    <main
      className="flex h-full flex-col items-center justify-center bg-oreo-base text-foreground"
      data-tauri-drag-region
    >
      <div className="sl-startup flex flex-col items-center">
        <div className="flex size-14 items-center justify-center rounded-[17px] border border-oreo-border bg-oreo-base shadow-oreo-default">
          <SquareTerminal size={28} strokeWidth={1.65} aria-hidden />
        </div>
        <h1 className="mt-4 text-[22px] font-semibold tracking-tight">Sololab</h1>
        <div className="my-4 h-0.5 w-32 overflow-hidden rounded-full bg-oreo-subtle" aria-hidden>
          <div className="sl-startup-indicator h-full w-1/2 rounded-full bg-foreground" />
        </div>
        <p role="status" className="text-xs text-oreo-secondary">{status}</p>
      </div>
    </main>
  );
}
