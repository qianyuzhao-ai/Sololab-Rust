import { layoutContract, type ComponentMeta } from "../component-meta";

export const dropdownMenuMeta = {
  ...layoutContract,
  component: "DropdownMenu",
  parts: [
    "DropdownMenuPortal",
    "DropdownMenuTrigger",
    "DropdownMenuContent",
    "DropdownMenuGroup",
    "DropdownMenuItem",
    "DropdownMenuCheckboxItem",
    "DropdownMenuRadioGroup",
    "DropdownMenuRadioItem",
    "DropdownMenuLabel",
    "DropdownMenuSeparator",
    "DropdownMenuShortcut",
    "DropdownMenuSub",
    "DropdownMenuSubTrigger",
    "DropdownMenuSubContent",
  ],
  description: "可组合的菜单、嵌套菜单和单选菜单。",
  aliases: ["下拉菜单", "子菜单"],
  replaces: [],
  limits: {},
  whenNotToUse: [],
  example: "<DropdownMenuSeparator />",
} satisfies ComponentMeta;
