import { useState } from "react";
import {
  Button, Input, NativeSelect, SearchField, SegmentedControl, Select, SelectContent, SelectGroup, SelectItem,
  SelectLabel, SelectSeparator, SelectTrigger, SelectValue, SettingRow, SettingsGroup, Switch, Textarea,
} from "@sololab/ui";
import { Cell } from "./Cell";

const settingLabels = ["外观", "对话", "快捷键", "已归档会话", "环境健康", "用量统计"];
const periods = [["week", "周"], ["month", "月"], ["year", "年"]] as const;

function EditName() {
  const [name, setName] = useState("Sololab-Rust");
  const [saved, setSaved] = useState("");
  const [draft, setDraft] = useState("");
  return (
    <Cell name="Input">
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); setSaved(name); }}>
        <Input aria-label="项目名称" placeholder="输入项目名称" value={name} onChange={(event) => setName(event.target.value)} />
        <Button type="submit" disabled={!name.trim()}>保存</Button>
      </form>
      {saved && <div role="status" className="break-words text-caption text-status-success">已保存 {saved}</div>}
      <div>
        <Input aria-invalid={!draft.trim()} aria-describedby="name-error" aria-label="视觉模型名称" fieldSize="sm"
          placeholder="输入视觉模型名称" value={draft} onChange={(event) => setDraft(event.target.value)} />
        <p className="mt-1 text-caption text-status-error" id="name-error">{!draft.trim() && "请填写视觉模型名称"}</p>
      </div>
      <Input variant="code" fieldSize="xs" aria-label="CLI 路径" value="/usr/local/bin/codex" disabled />
      <Input fieldSize="lg" aria-label="地址栏" placeholder="输入网址或搜索" />
    </Cell>
  );
}

function Search() {
  const [query, setQuery] = useState("切换分支");
  return (
    <Cell name="SearchField">
      <SearchField value={query} onValueChange={setQuery} aria-label="搜索设置" placeholder="搜索设置" />
      <p className="text-caption text-content-secondary" role="status">
        {settingLabels.filter((name) => name.includes(query)).join("、") || "未找到设置"}
      </p>
      <SearchField fieldSize="sm" disabled placeholder="搜索已归档会话" aria-label="搜索已归档会话" />
    </Cell>
  );
}

export function Fields() {
  const [mode, setMode] = useState("queue");
  return (
    <>
      <EditName />
      <Search />
      <Cell name="Textarea">
        <Textarea aria-label="编辑消息" defaultValue="请查看本次修改的文件，检查类型和构建结果。&#10;完成后列出需要手动验证的交互。" />
        <Textarea size="sm" disabled aria-label="待发送消息" placeholder="等待当前回复完成" />
      </Cell>
      <Cell name="NativeSelect">
        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect aria-label="新聊天的默认模型">
            <option>CLI 默认模型</option><option>GPT-5.4</option><option>Claude Sonnet</option>
          </NativeSelect>
          <NativeSelect fieldSize="sm" disabled aria-label="可用的本地模型"><option>正在读取…</option></NativeSelect>
        </div>
      </Cell>
      <Cell name="Select">
        <div className="flex flex-wrap items-center gap-2">
          <Select defaultValue="default">
            <SelectTrigger aria-label="当前模型"><SelectValue placeholder="选择模型" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="default">CLI 默认模型</SelectItem>
              <SelectSeparator />
              <SelectGroup>
                <SelectLabel>已连接</SelectLabel>
                <SelectItem value="codex">OpenAI Codex</SelectItem>
                <SelectItem value="claude">Claude Code</SelectItem>
                <SelectItem disabled value="gemini">Gemini CLI</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
          <Select disabled><SelectTrigger size="sm" aria-label="备用模型"><SelectValue placeholder="无可用模型" /></SelectTrigger></Select>
        </div>
      </Cell>
      <Cell name="SegmentedControl">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl label="统计周期" options={periods} defaultValue="month" />
          <SegmentedControl size="sm" label="对比周期" disabled options={periods} defaultValue="week" />
        </div>
      </Cell>
      <Cell name="Switch">
        <div className="flex flex-wrap items-center gap-4">
          <Switch aria-label="语音输入" defaultChecked />
          <Switch aria-label="自动翻译" />
          <Switch aria-label="系统菜单" disabled defaultChecked />
          <Switch aria-label="自动读取" disabled />
        </div>
      </Cell>
      <Cell name="SettingsGroup">
        <SettingsGroup>
          <SettingRow label="设为新聊天默认项" htmlFor="primary-agent">
            <Switch id="primary-agent" defaultChecked />
          </SettingRow>
          <SettingRow label="回复中回车键行为" description={mode === "queue"
            ? "新消息会等当前回复完成后再发送。使用备用键可以立即打断并发送。"
            : "新消息会立即打断当前回复。使用备用键可以将消息加入队列。"}>
            <SegmentedControl size="sm" label="发送行为" options={[["queue", "排队"], ["interrupt", "打断"]]} value={mode} onValueChange={setMode} />
          </SettingRow>
        </SettingsGroup>
      </Cell>
    </>
  );
}
