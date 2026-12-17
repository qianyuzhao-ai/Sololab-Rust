import logo from "../../src-tauri/icons/icon.png";

export function Startup({ status }: { status: string }) {
  return (
    <main
      className="flex h-full flex-col items-center justify-center bg-oreo-base text-foreground"
      data-tauri-drag-region
    >
      <div className="sl-startup-logo" aria-hidden>
        <img src={logo} alt="" draggable={false} />
        <span className="sl-startup-rows">
          {Array.from({ length: 8 }, (_, row) => (
            <img
              key={row}
              src={logo}
              alt=""
              draggable={false}
              style={{
                clipPath: `inset(${row * 12.5}% 0 ${(7 - row) * 12.5}% 0)`,
                animationDelay: `${row * 36}ms`,
              }}
            />
          ))}
        </span>
        <span className="sl-startup-glint" />
      </div>
      <h1 className="mt-1 text-[22px] font-semibold tracking-tight">Sololab</h1>
      <div className="my-4 h-0.5 w-32 overflow-hidden rounded-full bg-oreo-subtle" aria-hidden>
        <div className="sl-startup-indicator h-full w-1/2 rounded-full bg-foreground" />
      </div>
      <p role="status" className="text-xs text-oreo-secondary">{status}</p>
    </main>
  );
}
