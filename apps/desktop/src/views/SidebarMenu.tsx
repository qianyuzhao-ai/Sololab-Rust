import type { LucideIcon } from "lucide-react";
import { LogicalPosition } from "@tauri-apps/api/dpi";
import { Menu, type MenuOptions } from "@tauri-apps/api/menu";
import {
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@sololab/ui";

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

export type SidebarMenuEntry = null | {
  label: string;
  icon: LucideIcon;
  action?: () => void;
  destructive?: boolean;
  children?: SidebarMenuEntry[];
};

export function SidebarMenuItems({ items }: { items: SidebarMenuEntry[] }) {
  return items.map((item, index) => {
    if (!item) return <DropdownMenuSeparator key={index} />;
    const { label, icon: Icon, children, action, destructive } = item;
    if (children) {
      return (
        <DropdownMenuSub key={index}>
          <DropdownMenuSubTrigger>
            <Icon />
            {label}
          </DropdownMenuSubTrigger>
          <DropdownMenuPortal>
            <DropdownMenuSubContent
              collisionPadding={6}
              className="max-h-(--radix-dropdown-menu-content-available-height) max-w-64 overflow-y-auto"
            >
              <SidebarMenuItems items={children} />
            </DropdownMenuSubContent>
          </DropdownMenuPortal>
        </DropdownMenuSub>
      );
    }
    return (
      <DropdownMenuItem
        key={index}
        disabled={!action}
        variant={destructive ? "destructive" : "default"}
        onSelect={action}
      >
        <Icon className="shrink-0" />
        <span className="truncate">{label}</span>
      </DropdownMenuItem>
    );
  });
}

// Native menus are text-only, including all levels of submenus.
function nativeItems(
  items: SidebarMenuEntry[],
  prefix = "sidebar",
): NonNullable<MenuOptions["items"]> {
  return items.map((item, index) => {
    if (!item) return { item: "Separator" as const };
    const id = prefix + "-" + index;
    const text = item.label;
    if (item.children) return { id, text, items: nativeItems(item.children, id) };
    return { id, text, enabled: !!item.action, action: item.action };
  });
}

export async function showNativeMenu(
  items: SidebarMenuEntry[],
  x: number,
  y: number,
) {
  const menu = await Menu.new({ items: nativeItems(items) });
  try {
    await menu.popup(new LogicalPosition(x, y));
  } finally {
    await menu
      .close()
      .catch((error) => console.warn("释放系统菜单失败", error));
  }
}
