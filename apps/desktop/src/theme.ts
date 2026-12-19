import type { ThemePreference } from "@sololab/shared-types";

let themeSwitchFrameA = 0;
let themeSwitchFrameB = 0;

export function applyDocumentTheme(theme: ThemePreference) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const prefersDark =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  const isDark = theme === "dark" || (theme === "system" && prefersDark);

  const prevTheme = root.getAttribute("data-theme");
  const nextTheme = theme === "system" ? null : theme;
  const changed = root.classList.contains("dark") !== isDark || prevTheme !== nextTheme;

  if (changed && typeof requestAnimationFrame === "function") {
    cancelAnimationFrame(themeSwitchFrameA);
    cancelAnimationFrame(themeSwitchFrameB);
    root.classList.add("sl-theme-switching");
  }

  if (theme === "system") {
    root.removeAttribute("data-theme");
  } else {
    root.setAttribute("data-theme", theme);
  }
  root.classList.toggle("dark", isDark);

  if (changed && typeof requestAnimationFrame === "function") {
    themeSwitchFrameA = requestAnimationFrame(() => {
      themeSwitchFrameB = requestAnimationFrame(() => {
        root.classList.remove("sl-theme-switching");
      });
    });
  }
}
