import { initializeShortcuts } from "./bridge/shortcuts";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { TooltipProvider } from "@sololab/ui";
import "@sololab/ui/tokens.css";
import "./desktop.css";
import { preloadUsage } from "./views/usage/usage";
import { UsagePanel } from "./views/usage/UsagePanel";
import { App } from "./App";
import { installDragDropGuard } from "./dragDropGuard";
import { installOverlayScrollbars } from "./scrollbars";

// Once the theme stylesheet is available, it owns color-scheme.
document.documentElement.style.removeProperty("color-scheme");
const tray = location.hash === "#usage";
const preview = import.meta.env.DEV && /^\/kitchen-sink\/?$/.test(location.pathname);
if (!tray && !preview) initializeShortcuts();
if (tray) {
  document.documentElement.classList.add("usage-window");
} else installOverlayScrollbars();

// Suppress the WebView menu without blocking the sidebar's React handlers.
document.addEventListener(
  "contextmenu",
  (event) => event.preventDefault(),
  true,
);

// Prevent unhandled file/link drops outside drop targets from navigating the WebView.
installDragDropGuard();

if (
  !tray &&
  "__TAURI_INTERNALS__" in window &&
  navigator.platform.startsWith("Mac")
) {
  // Tauri toggles maximize on mouseup. Keep its single-click dragging and
  // cancel the double click if the pointer moved before release.
  let secondPress: MouseEvent | undefined;
  const isTitleBarClick = (event: MouseEvent) =>
    event.button === 0 &&
    event.detail === 2 &&
    event.target instanceof HTMLElement &&
    event.target.matches('[data-tauri-drag-region]:not([data-tauri-drag-region="false"])');

  document.addEventListener("mousedown", (event) => {
    secondPress = isTitleBarClick(event) ? event : undefined;
  }, true);
  document.addEventListener("mouseup", (event) => {
    const press = secondPress;
    secondPress = undefined;
    if (!isTitleBarClick(event)) return;
    event.stopPropagation();
    if (press?.clientX === event.clientX && press.clientY === event.clientY) {
      void invoke("title_bar_double_click").catch((error) =>
        console.error("标题栏双击操作失败", error),
      );
    }
  }, true);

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

const root = createRoot(document.getElementById("root")!);
function render(view: React.ReactNode) {
  root.render(
    <StrictMode>
      <TooltipProvider delayDuration={250}>{view}</TooltipProvider>
    </StrictMode>,
  );
}

if (import.meta.env.DEV && preview) {
  void import("./kitchen-sink/KitchenSink").then(({ KitchenSink }) => render(<KitchenSink />));
} else {
  render(tray ? <UsagePanel /> : <App />);
  if (!tray) preloadUsage();
}
