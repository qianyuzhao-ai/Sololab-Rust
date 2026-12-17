import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from "react";
import type { LucideIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./dropdown-menu";

export type MenuEntry = null | {
  label: string;
  icon?: LucideIcon;
  action?: () => void;
  destructive?: boolean;
  children?: MenuEntry[];
  checked?: boolean;
  disabled?: boolean;
  title?: string;
  content?: ReactNode;
  className?: string;
};

type MenuPresenter = (
  items: MenuEntry[],
  x: number,
  y: number,
) => Promise<void>;
export const NativeMenuContext = createContext<MenuPresenter | undefined>(
  undefined,
);

export function MenuItems({ items }: { items: MenuEntry[] }) {
  const rows = items.map((item, index) => {
    if (!item) return <DropdownMenuSeparator key={index} />;
    const { label, icon: Icon, children, action, destructive, checked } = item;
    const content = item.content ?? (
      <>
        {Icon && <Icon className="shrink-0" />}
        <span className="truncate">{label}</span>
      </>
    );
    if (children) {
      return (
        <DropdownMenuSub key={index}>
          <DropdownMenuSubTrigger>{content}</DropdownMenuSubTrigger>
          <DropdownMenuPortal>
            <DropdownMenuSubContent
              collisionPadding={6}
              className="max-h-(--radix-dropdown-menu-content-available-height) max-w-64 overflow-y-auto"
            >
              <MenuItems items={children} />
            </DropdownMenuSubContent>
          </DropdownMenuPortal>
        </DropdownMenuSub>
      );
    }
    const props = {
      disabled: item.disabled || !action,
      title: item.title,
      className: item.className,
      onSelect: action,
    };
    return checked !== undefined ? (
      <DropdownMenuRadioItem key={index} value={String(index)} {...props}>
        {content}
      </DropdownMenuRadioItem>
    ) : (
      <DropdownMenuItem
        key={index}
        variant={destructive ? "destructive" : "default"}
        {...props}
      >
        {content}
      </DropdownMenuItem>
    );
  });
  return items.some((item) => item?.checked !== undefined) ? (
    <DropdownMenuRadioGroup
      value={String(items.findIndex((item) => item?.checked))}
    >
      {rows}
    </DropdownMenuRadioGroup>
  ) : (
    rows
  );
}

type ActionMenuProps = Pick<
  ComponentProps<typeof DropdownMenuContent>,
  "align" | "side" | "sideOffset" | "className"
> & {
  children: ReactElement;
  items: MenuEntry[];
  label?: string;
  disabled?: boolean;
  onLoad?: () => void;
  loading?: boolean;
  error?: string;
};

export function ActionMenu({
  children,
  items,
  label,
  disabled,
  onLoad,
  loading,
  error,
  ...contentProps
}: ActionMenuProps) {
  const present = useContext(NativeMenuContext);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  // Native popups take a snapshot. Wait for the catalog render before opening.
  useEffect(() => {
    if (!pending) return;
    if (!present || disabled) {
      setPending(false);
      return;
    }
    if (loading) {
      const cancel = () => setPending(false);
      const key = (event: KeyboardEvent) => {
        if (event.key === "Escape" || event.key === "Tab") cancel();
      };
      window.addEventListener("pointerdown", cancel, true);
      window.addEventListener("keydown", key);
      window.addEventListener("blur", cancel);
      return () => {
        window.removeEventListener("pointerdown", cancel, true);
        window.removeEventListener("keydown", key);
        window.removeEventListener("blur", cancel);
      };
    }
    setPending(false);
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    const entries = label ? [{ label }, ...items] : items;
    void present(
      entries,
      rect.left,
      contentProps.side === "top" ? rect.top : rect.bottom,
    ).catch((reason) => {
      console.warn("系统菜单不可用，使用应用菜单", reason);
      setOpen(true);
    });
  }, [pending, loading, disabled, present, label, items, contentProps.side]);

  function changeOpen(next: boolean) {
    if (next) onLoad?.();
    if (next && present) setPending(true);
    else setOpen(next);
  }

  return (
    <DropdownMenu open={open} onOpenChange={changeOpen}>
      <DropdownMenuTrigger
        asChild
        ref={trigger}
        // Radix opens on pointerdown. Wait for release so the same mouseup
        // cannot dismiss a native popup. Keep Radix keyboard handling.
        onPointerDown={(event) => {
          if (present && event.button === 0 && !event.ctrlKey)
            event.preventDefault();
        }}
        onClick={(event) => {
          if (present && !event.ctrlKey && !disabled) changeOpen(!open);
        }}
        disabled={disabled}
        aria-busy={pending && loading}
        className={pending && loading ? "cursor-wait opacity-60" : undefined}
      >
        {children}
      </DropdownMenuTrigger>
      <DropdownMenuContent {...contentProps}>
        {label && (
          <DropdownMenuLabel
            className={error ? "break-words text-status-error" : undefined}
          >
            {label}
          </DropdownMenuLabel>
        )}
        <MenuItems items={items} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
