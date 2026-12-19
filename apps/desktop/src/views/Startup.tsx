import logo from "../../src-tauri/icons/icon.png";

export function Startup({ status }: { status: string }) {
  return (
    <main
      className="flex h-full flex-col items-center justify-center bg-surface-base text-content-primary"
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
      <h1 className="mt-1 text-title">SoloLab</h1>
      <div className="my-4 h-0.5 w-32 overflow-hidden rounded-pill bg-surface-muted" aria-hidden>
        <div className="sl-startup-indicator h-full w-1/2 rounded-pill bg-content-primary" />
      </div>
      <p role="status" className="text-caption text-content-secondary">{status}</p>
    </main>
  );
}
