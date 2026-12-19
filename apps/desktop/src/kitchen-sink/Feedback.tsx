import { useState } from "react";
import { Check, CircleAlert, FileText, Play, RefreshCw } from "lucide-react";
import {
  Badge, Button, Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle, Kbd,
  MessageBody, MessageFooter, MessageRow, Progress, ScrollShadow, Sparkline, Trace, TraceCollapsible, TraceCollapsibleContent,
  TraceCollapsibleTrigger, TraceDescription, TraceIcon, TraceLine, TraceTitle,
} from "@sololab/ui";
import { Cell, metadata } from "./Cell";

const points = [8, 12, 5, 0, 21, 14, 16, 9, 18, 11, 36, 21, 17, 28].map((value, index) => ({
  id: String(index), label: `12 月 ${index + 1} 日 · ${value * 1000} Token`, value,
}));

function Usage() {
  const [active, setActive] = useState<string | null>(null);
  const [empty, setEmpty] = useState(false);
  return (
    <Cell name="Sparkline">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-caption" role="status">
          {empty ? "暂无用量记录" : points.find((point) => point.id === active)?.label ?? "近两周用量"}
        </div>
        <Button variant="outline" size="xs" onClick={() => setEmpty(!empty)}>{empty ? "查看全部" : "清空筛选结果"}</Button>
      </div>
      <Sparkline aria-label="每日用量" points={empty ? [] : points} value={active} onValueChange={setActive} />
    </Cell>
  );
}

function StatusCard() {
  const [connected, setConnected] = useState(false);
  return (
    <Cell name="Card">
      <Card>
        <CardHeader>
          <CardTitle>环境健康</CardTitle>
          <CardDescription>检查本机 CLI 和 ACP 连接</CardDescription>
        </CardHeader>
        <CardContent>Claude Code · OpenAI Codex</CardContent>
        <CardFooter>
          <Button variant="outline" size="sm" onClick={() => setConnected(!connected)}>
            <RefreshCw />{connected ? "断开" : "重新连接"}
          </Button>
        </CardFooter>
      </Card>
    </Cell>
  );
}

function Badges() {
  const fullLabel = "GitHub Copilot CLI · 已连接";
  return (
    <Cell name="Badge">
      <div className="flex flex-wrap items-center gap-2">
        <Badge size="sm">默认</Badge><Badge variant="primary">Pro</Badge><Badge variant="secondary">本地</Badge>
        <Badge variant="outline">只读</Badge><Badge variant="progress">运行中</Badge><Badge variant="warning">等待授权</Badge>
        <Badge variant="success"><Check />已完成</Badge><Badge variant="destructive">保存失败</Badge>
        <Badge variant="mint">就绪</Badge><Badge variant="blue">模型</Badge><Badge variant="purple">推理</Badge>
        <Badge variant="pink">图像</Badge><Badge variant="brown">终端</Badge><Badge variant="orange">待配置</Badge>
        <Badge size="lg">{fullLabel.slice(0, metadata.get("Badge")?.limits.maxLabelChars)}</Badge>
      </div>
    </Cell>
  );
}

export function Feedback() {
  const [used, setUsed] = useState(68);
  return (
    <>
      <Cell name="Kbd">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-2">新聊天</span><Kbd>⌘</Kbd><Kbd>N</Kbd>
          <span className="mr-2 ml-3">取消录入</span><Kbd>Esc</Kbd>
        </div>
      </Cell>
      <Badges />
      <StatusCard />
      <Cell name="Progress">
        <div className="flex items-center justify-between">
          <span className="tabular-nums">已使用 {used}%</span>
          <Button variant="outline" size="xs" onClick={() => setUsed(used === 100 ? 0 : Math.min(used + 20, 100))}>更新用量</Button>
        </div>
        <Progress aria-label="周用量" value={used} />
        <Progress aria-label="月用量" size="sm" value={0} />
        <Progress aria-label="正在统计用量" size="xs" value={null} />
      </Cell>
      <Usage />
      <Cell name="MessageRow">
        <div className="flex flex-col gap-2">
          <MessageRow align="end">
            <MessageBody className="w-fit max-w-4/5">检查本地环境。</MessageBody>
          </MessageRow>
          <MessageRow>
            <MessageBody>
              已检测到本地 CLI，可以开始对话。
              <MessageFooter>已完成 · 3 秒</MessageFooter>
            </MessageBody>
          </MessageRow>
        </div>
      </Cell>
      <Cell name="Trace">
        <Trace>
          <TraceCollapsible>
            <TraceCollapsibleTrigger>
              <TraceLine>
                <TraceIcon><FileText /></TraceIcon><TraceTitle>已读取 2 个文件</TraceTitle>
                <TraceDescription>1 秒</TraceDescription>
              </TraceLine>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent>README.md、Cargo.toml</TraceCollapsibleContent>
          </TraceCollapsible>
          <TraceLine status="running"><TraceIcon><Play /></TraceIcon><TraceTitle>正在检查 Rust 工作区</TraceTitle></TraceLine>
          <TraceLine status="error"><TraceIcon><CircleAlert /></TraceIcon><TraceTitle>未找到可用的 CLI</TraceTitle></TraceLine>
          <TraceLine status="pending"><TraceTitle>等待授权</TraceTitle></TraceLine>
        </Trace>
      </Cell>
      <Cell name="ScrollShadow">
        <ScrollShadow orientation="horizontal" tabIndex={0} role="region" aria-label="文件路径">
          <code className="whitespace-nowrap">Sololab-Rust / apps / desktop / src / views / usage / UsageSettings.tsx</code>
        </ScrollShadow>
      </Cell>
    </>
  );
}
