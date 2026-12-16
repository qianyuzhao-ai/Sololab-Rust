import type { MenuEntry } from "@sololab/ui";
import { LogicalPosition } from "@tauri-apps/api/dpi";
import { Menu, type MenuOptions } from "@tauri-apps/api/menu";
export type MenuStyle = "system" | "app";
const preference = "sololab-context-menu-style";

export function readMenuStyle(): MenuStyle {
  try {
    return localStorage.getItem(preference) === "system" ? "system" : "app";
  } catch {
    return "app";
  }
}

export function saveMenuStyle(style: MenuStyle) {
  try {
    localStorage.setItem(preference, style);
  } catch {
    // React keeps the selected style for the current window.
  }
}

// Native menus are text-only, including all levels of submenus.
function nativeItems(
  items: MenuEntry[],
  prefix = "sololab",
): NonNullable<MenuOptions["items"]> {
  return items.map((item, index) => {
    if (!item) return { item: "Separator" as const };
    const id = prefix + "-" + index;
    const text = item.label;
    if (item.children)
      return { id, text, items: nativeItems(item.children, id) };
    return {
      id,
      text,
      enabled: !!item.action && !item.disabled,
      checked: item.checked,
      action: item.action,
    };
  });
}

export async function showNativeMenu(items: MenuEntry[], x: number, y: number) {
  const menu = await Menu.new({ items: nativeItems(items) });
  try {
    await menu.popup(new LogicalPosition(x, y));
  } finally {
    await menu
      .close()
      .catch((error) => console.warn("释放系统菜单失败", error));
  }
}
