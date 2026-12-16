import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { TooltipProvider } from "@sololab/ui";
import "@sololab/ui/tokens.css";
import "./desktop.css";
import { App } from "./App";
import { installOverlayScrollbars } from "./scrollbars";

installOverlayScrollbars();

// Suppress the WebView menu without blocking the sidebar's React handlers.
document.addEventListener("contextmenu", (event) => event.preventDefault(), true);

if ("__TAURI_INTERNALS__" in window && navigator.platform.startsWith("Mac")) {
  const root = document.documentElement;
  root.classList.add("mac-vibrancy");
  // Resize can fire before AppKit has left fullscreen. Native notifications
  // remain authoritative even when the window never regains focus.
  let receivedTransition = false;
  void listen<boolean>("sololab://fullscreen", ({ payload }) => {
    receivedTransition = true;
    root.classList.toggle("mac-fullscreen", payload);
  })
    .then(async () => {
      const initial = await getCurrentWindow().isFullscreen();
      if (!receivedTransition) root.classList.toggle("mac-fullscreen", initial);
    })
    .catch((error) => console.error("无法同步窗口全屏状态", error));
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider delayDuration={250}>
      <App />
    </TooltipProvider>
  </StrictMode>,
);
