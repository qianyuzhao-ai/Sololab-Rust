import {
  ArrowUp, ChevronDown, CirclePlus, Folder, MessageSquare, Minus, Plus, Settings, Terminal, Trash2,
} from "lucide-react";
import { useState } from "react";
import {
  Button, ButtonGroup, ButtonGroupSeparator, ButtonGroupText, Chip, NavigationItem,
  Tabs, TabsContent, TabsList, TabsTrigger,
} from "@sololab/ui";
import { Cell, metadata } from "./Cell";
import { Fields } from "./Fields";
import { Overlays } from "./Overlays";
import { Feedback } from "./Feedback";

function Actions() {
  const [action, setAction] = useState("尚未操作");
  const [selected, setSelected] = useState(false);
  const [tool, setTool] = useState(false);
  const longLabel = "将当前模型设为此工作区内所有新聊天的默认执行环境";
  return (
    <Cell name="Button">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => setAction("已添加")}>添加</Button>
        <Button disabled>添加</Button>
        <Button variant="outline" onClick={() => setAction("已取消")}>取消</Button>
        <Button variant="secondary" size="sm" onClick={() => setAction("已重试")}>重试</Button>
        <Button variant="destructive" size="sm" onClick={() => setAction("已移除预览附件")}><Trash2 />移除</Button>
        <Button variant="ghost" size="xs" onClick={() => setAction("已忽略")}>忽略</Button>
        <Button variant="dashed" onClick={() => setAction("已添加项目")}><CirclePlus />添加项目</Button>
        <Button variant="link" onClick={() => setAction("已展开详情")}>查看详情</Button>
        <Button size="icon-lg" aria-label="发送" onClick={() => setAction("已发送")}><ArrowUp /></Button>
        <Button variant="tool" size="icon-sm" aria-label="切换终端" aria-pressed={tool} onClick={() => setTool(!tool)}><Terminal /></Button>
        <div className="rounded-control bg-surface-terminal p-1">
          <Button variant="terminal" size="xs" onClick={() => setAction("已清空预览输出")}>清空</Button>
        </div>
      </div>
      <Button variant="option" size="multiline" role="checkbox" aria-checked={selected}
        onClick={() => setSelected(!selected)}>
        {longLabel.slice(0, metadata.get("Button")?.limits.maxLabelChars)}
      </Button>
      <div role="status" className="text-caption text-content-secondary">{action}</div>
    </Cell>
  );
}

function Zoom() {
  const [scale, setScale] = useState(100);
  return (
    <Cell name="ButtonGroup">
      <ButtonGroup aria-label="画布缩放">
        <Button variant="outline" size="icon-sm" aria-label="缩小" disabled={scale <= 25} onClick={() => setScale(scale - 25)}><Minus /></Button>
        <ButtonGroupText asChild>
          <output aria-label="画布缩放比例">{scale}%</output>
        </ButtonGroupText>
        <Button variant="outline" size="icon-sm" aria-label="放大" disabled={scale >= 200} onClick={() => setScale(scale + 25)}><Plus /></Button>
        <ButtonGroupSeparator />
        <Button variant="outline" size="sm" onClick={() => setScale(100)}>还原</Button>
      </ButtonGroup>
    </Cell>
  );
}

function Filters() {
  const [filters, setFilters] = useState(["运行中"]);
  return (
    <Cell name="Chip">
      <div className="flex flex-wrap gap-2">
        {["运行中", "等待确认", "已完成", "已归档"].map((name) => {
          const selected = filters.includes(name);
          return (
            <Chip key={name} selected={selected} disabled={name === "已归档"}
              onClick={() => setFilters(selected ? filters.filter((item) => item !== name) : [...filters, name])}>
              {name}
            </Chip>
          );
        })}
        <Chip size="sm" selected={!filters.length} onClick={() => setFilters([])}>全部</Chip>
      </div>
    </Cell>
  );
}

function Navigation() {
  const [active, setActive] = useState("chat");
  const [open, setOpen] = useState(true);
  return (
    <Cell name="NavigationItem">
      <div className="space-y-1 bg-surface-panel p-2">
        <NavigationItem variant="section" aria-expanded={open} onClick={() => setOpen(!open)}>
          最近的项目 <ChevronDown />
        </NavigationItem>
        {open && <>
          <NavigationItem aria-current={active === "project" ? "page" : undefined} onClick={() => setActive("project")}>
            <Folder />Sololab-Rust
          </NavigationItem>
          <NavigationItem variant="session" nested aria-current={active === "chat" ? "page" : undefined} onClick={() => setActive("chat")}>
            <MessageSquare /><span className="truncate">检查新对话使用的默认模型和工作区权限</span>
          </NavigationItem>
        </>}
        <NavigationItem disabled><Settings />环境健康</NavigationItem>
      </div>
    </Cell>
  );
}

export function Components() {
  const count = [...metadata.values()].reduce((total, meta) => total + 1 + (meta.parts?.length ?? 0), 0);
  return (
    <>
      <p className="mb-4 text-caption text-content-secondary">{metadata.size} 组共享组件，共 {count} 个组件和子部件。可用键盘切换、展开和输入，所有示例只操作临时数据。</p>
      <div className="grid border-t border-l border-line-subtle lg:grid-cols-2">
        <Actions />
        <Navigation />
        <Zoom />
        <Filters />
        <Fields />
        <Cell name="Tabs">
          <Tabs defaultValue="files">
            <TabsList aria-label="项目检查器">
              <TabsTrigger value="files">文件</TabsTrigger>
              <TabsTrigger value="changes">更改</TabsTrigger>
              <TabsTrigger value="logs" disabled>日志</TabsTrigger>
            </TabsList>
            <TabsContent value="files">README.md</TabsContent>
            <TabsContent value="changes">没有待提交的更改</TabsContent>
          </Tabs>
        </Cell>
        <Overlays />
        <Feedback />
      </div>
    </>
  );
}
