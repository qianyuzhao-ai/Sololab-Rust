import { useRef, useState, type RefObject } from "react";
import { CheckIcon, ChevronDownIcon, PanelsTopLeftIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, NavigationItem, SearchField,
} from "@sololab/ui";
import { BoardForm, type BoardAction, type useLibrary } from "./CanvasLibrary";

type SwitcherProps = {
  library: ReturnType<typeof useLibrary>;
  trigger: RefObject<HTMLButtonElement | null>;
  blocked: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function CanvasSwitcher({ trigger, library, blocked, open, onOpenChange }: SwitcherProps) {
  const { current } = library;
  return (
    <div className="canvas-switcher">
      <Button ref={trigger} variant="ghost" className="min-w-0" type="button" disabled={blocked}
        title={current.name} aria-label={"画布列表，当前为" + current.name} aria-haspopup="dialog"
        aria-expanded={open} onClick={() => onOpenChange(true)}>
        <PanelsTopLeftIcon /><span className="truncate">{current.name}</span><ChevronDownIcon className="size-3" />
      </Button>
      {open && <CanvasList library={library} trigger={trigger} onOpenChange={onOpenChange} />}
    </div>
  );
}

function CanvasList({ library, trigger, onOpenChange }: Pick<SwitcherProps, "library" | "trigger" | "onOpenChange">) {
  const { current, boards, persist } = library;
  const [action, setAction] = useState<BoardAction>();
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const matches = boards.filter((item) => item.name.toLowerCase().includes(query.trim().toLowerCase()));
  const close = () => onOpenChange(false);
  async function activate(id: string) {
    if (library.disabled) return;
    if (id === current.id || await persist({ boards, active: id })) close();
  }
  function moveTo(index: number) {
    const items = list.current?.querySelectorAll<HTMLButtonElement>("[data-slot=navigation-item]");
    (items?.[index] ?? search.current)?.focus();
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!library.saving) onOpenChange(open); }}>
      <DialogContent size="sm" aria-busy={library.saving}
        onCloseAutoFocus={(event) => {
          // Switching boards remounts the trigger. Restore focus to the new one.
          event.preventDefault();
          trigger.current?.focus({ preventScroll: true });
        }}
        onEscapeKeyDown={(event) => {
          if (event.isComposing || library.saving) { event.preventDefault(); return; }
          if (action) { event.preventDefault(); setAction(undefined); }
          else if (query) { event.preventDefault(); setQuery(""); search.current?.focus(); }
        }}>
        {action ? (
          <BoardForm library={library} action={action} onClose={close} onBack={(changed) => {
            setAction(undefined);
            if (changed) setQuery("");
          }} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>画布列表</DialogTitle>
              <DialogDescription>所有画布都保存在本机的 SoloLab 中。</DialogDescription>
            </DialogHeader>
            <SearchField ref={search} autoFocus aria-label="搜索画布" placeholder="搜索画布"
              value={query} onValueChange={setQuery} onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || !matches.length) return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  void activate(matches[0].id);
                } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  moveTo(event.key === "ArrowDown" ? 0 : matches.length - 1);
                }
              }} />
            <ul ref={list} aria-label="我的画布" className="grid max-h-64 min-w-0 gap-1 overflow-y-auto">
              {matches.map((board, index) => {
                const selected = board.id === current.id;
                return (
                  <li key={board.id} className="flex min-w-0 items-center gap-1">
                    <NavigationItem aria-current={selected ? "page" : undefined} title={board.name}
                      disabled={library.disabled} onClick={() => void activate(board.id)}
                      onKeyDown={(event) => {
                        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                        event.preventDefault();
                        moveTo(index + (event.key === "ArrowDown" ? 1 : -1));
                      }}>
                      <PanelsTopLeftIcon /><span className="flex-1 truncate">{board.name}</span>
                      {selected && <CheckIcon />}
                    </NavigationItem>
                    <Button variant="ghost" size="icon-sm" aria-label={"重命名「" + board.name + "」"}
                      title="重命名" disabled={library.disabled} onClick={() => setAction({ kind: "rename", board })}>
                      <PencilIcon />
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label={"删除「" + board.name + "」"}
                      title={boards.length === 1 ? "至少保留一张画布" : "删除"}
                      disabled={library.disabled || boards.length === 1} onClick={() => setAction({ kind: "delete", board })}>
                      <Trash2Icon />
                    </Button>
                  </li>
                );
              })}
            </ul>
            {!matches.length && <p role="status" className="text-center text-caption text-content-secondary">没有找到匹配的画布</p>}
            <DialogFooter>
              <Button type="button" size="sm" disabled={library.disabled} onClick={() => setAction({ kind: "create" })}>
                <PlusIcon />新建画布
              </Button>
            </DialogFooter>
          </>
        )}
        {library.error && <p role="alert" className="wrap-anywhere text-caption text-status-error">{library.error}</p>}
      </DialogContent>
    </Dialog>
  );
}
