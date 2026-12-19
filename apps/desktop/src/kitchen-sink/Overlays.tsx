import { useState } from "react";
import { Archive, ChevronDown, Folder, MoreHorizontal, Pin, Plus } from "lucide-react";
import {
  ActionMenu, Button, Collapsible, CollapsibleContent, CollapsibleTrigger,
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuPortal, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
  HoverCard, HoverCardContent, HoverCardTrigger, ImageLightbox, type ImageLightboxItem, Input, Kbd, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from "@sololab/ui";
import { Cell } from "./Cell";
import wideSampleSvg from "./preview-wide.svg";
import largeSampleSvg from "./preview-large.svg";

function ProjectMenu() {
  const [sort, setSort] = useState("最近使用");
  const [status, setStatus] = useState("");
  return (
    <Cell name="DropdownMenu">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">会话选项<ChevronDown /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuLabel>Sololab-Rust</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => setStatus("已创建临时对话")}>新聊天</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>会话排序</DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={sort} onValueChange={setSort}>
                  <DropdownMenuRadioItem value="最近使用">最近使用</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="创建时间">创建时间</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>
          <DropdownMenuItem disabled>移到项目</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => setStatus("已移除临时对话")}>移除</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <div role="status" className="text-caption text-content-secondary">{sort} {status}</div>
    </Cell>
  );
}

function Rename() {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("重构工作区设置");
  const [draft, setDraft] = useState(title);
  const [preview, setPreview] = useState<ImageLightboxItem | null>(null);
  return (
    <Cell name="Dialog">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={() => { setDraft(title); setOpen(true); }}>重命名对话</Button>
        <Button
          variant="outline"
          onClick={() =>
            setPreview({
              src: wideSampleSvg,
              name: "录音预览",
              sizeBytes: 136 * 1024,
            })
          }
        >
          宽图预览 (976×408)
        </Button>
        <Button
          variant="outline"
          onClick={() =>
            setPreview({
              src: largeSampleSvg,
              name: "Retina 截图预览.png",
              sizeBytes: 642 * 1024,
            })
          }
        >
          大图预览 (2200×1320)
        </Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>重命名对话</DialogTitle>
            <DialogDescription>输入在会话列表中显示的新标题。</DialogDescription>
          </DialogHeader>
          <Input aria-label="新标题" value={draft} onChange={(event) => setDraft(event.target.value)} />
          <DialogFooter>
            <DialogClose asChild><Button variant="outline">取消</Button></DialogClose>
            <DialogClose asChild><Button disabled={!draft.trim()} onClick={() => setTitle(draft.trim())}>保存</Button></DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ImageLightbox item={preview} onClose={() => setPreview(null)} />
      <div role="status" className="break-words text-caption text-content-secondary">{title}</div>
    </Cell>
  );
}

export function Overlays() {
  const [action, setAction] = useState("Sololab-Rust");
  const [created, setCreated] = useState(0);
  const [card, setCard] = useState(false);
  return (
    <>
      <Cell name="ActionMenu">
        <div className="flex flex-wrap items-center gap-3">
          <ActionMenu label="项目操作" items={[
            { label: "置顶项目", icon: Pin, action: () => setAction("已置顶") },
            { label: "移动到", icon: Folder, children: [{ label: "个人项目", action: () => setAction("个人项目") }] },
            null, { label: "归档", icon: Archive, action: () => setAction("已归档") },
          ]}>
            <Button variant="ghost" size="icon" aria-label="项目操作"><MoreHorizontal /></Button>
          </ActionMenu>
          <ActionMenu label="无法读取模型" error="无法读取模型" items={[{ label: "重试", action: () => setAction("重新读取模型") }]}>
            <Button variant="outline" size="sm">读取失败<ChevronDown /></Button>
          </ActionMenu>
          <ActionMenu items={[]} disabled loading><Button variant="ghost" size="sm">正在读取…</Button></ActionMenu>
        </div>
        <div role="status" className="text-caption text-content-secondary">{action}</div>
      </Cell>
      <ProjectMenu />
      <Rename />
      <Cell name="Collapsible">
        <Collapsible>
          <CollapsibleTrigger asChild><Button variant="ghost" size="sm"><ChevronDown />查看更改的文件</Button></CollapsibleTrigger>
          <CollapsibleContent>
            <div className="mt-2 space-y-1 font-mono text-caption">
              <div>apps/desktop/src/App.tsx</div><div>packages/ui/src/index.ts</div>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </Cell>
      <Cell name="HoverCard">
        <HoverCard open={card} onOpenChange={setCard}>
          <HoverCardTrigger asChild>
            <Button variant="link" onClick={() => setCard(true)}>查看上下文用量</Button>
          </HoverCardTrigger>
          <HoverCardContent>
            <div className="font-medium">上下文窗口</div>
            <p className="mt-1 text-caption text-content-secondary">已使用 18,640 / 128,000 Token</p>
          </HoverCardContent>
        </HoverCard>
      </Cell>
      <Cell name="Tooltip">
        <div className="flex items-center gap-2">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="outline" size="icon-sm" aria-label="新聊天" onClick={() => setCreated(created + 1)}><Plus /></Button>
              </TooltipTrigger>
              <TooltipContent>新聊天 · ⌘N</TooltipContent>
            </Tooltip>
          </TooltipProvider>
          <Kbd>⌘</Kbd><Kbd>N</Kbd>
          <span role="status" className="text-caption text-content-secondary">{!!created && `已创建 ${created} 个临时会话`}</span>
        </div>
      </Cell>
    </>
  );
}
