import { useState } from "react";
import { Check, CircleAlert, FileText, Info, Play, RefreshCw, TriangleAlert } from "lucide-react";
import {
  Alert, AlertDescription, AlertTitle, Avatar, AvatarBadge, AvatarFallback, AvatarGroup, AvatarGroupCount,
  AvatarImage, Badge, Button, Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle,
  Kbd, LoadingDots, LoadingSpinner, MessageAvatar, MessageBody, MessageFooter, MessageGroup, MessageHeader,
  MessageRow, Progress, ScrollShadow, Separator, Sparkline, Trace, TraceCollapsible, TraceCollapsibleContent,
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
          <CardAction>
            <Badge variant={connected ? "success" : "warning"}>{connected ? "就绪" : "待连接"}</Badge>
          </CardAction>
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

function Load() {
  const [loading, setLoading] = useState(false);
  return (
    <Cell name="LoadingSpinner">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" aria-busy={loading} onClick={() => setLoading(!loading)}>
          {loading ? <LoadingSpinner /> : <RefreshCw />}{loading ? "取消加载" : "重新读取"}
        </Button>
        <Button disabled variant="outline" aria-busy="true"><LoadingSpinner size="sm" />正在读取</Button>
      </div>
      <div className="flex items-center gap-2 text-caption text-content-secondary">
        等待回复 <LoadingDots />
      </div>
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
      <Cell name="Separator">
        <div className="flex h-control-xs items-center gap-3">
          已修改 <Separator orientation="vertical" /> 未跟踪
        </div>
        <Separator />
        <p className="text-caption text-content-secondary">没有待提交的更改</p>
      </Cell>
      <Badges />
      <Cell name="Avatar">
        <div className="flex items-center gap-4">
          <Avatar size="lg">
            <AvatarImage src="/src-tauri/icons/128x128.png" alt="SoloLab" />
            <AvatarFallback>SL</AvatarFallback>
            <AvatarBadge><Check /></AvatarBadge>
          </Avatar>
          <Avatar><AvatarFallback>我</AvatarFallback></Avatar>
          <AvatarGroup>
            <Avatar size="sm"><AvatarFallback>C</AvatarFallback></Avatar>
            <Avatar size="sm"><AvatarFallback>G</AvatarFallback></Avatar>
            <AvatarGroupCount>+3</AvatarGroupCount>
          </AvatarGroup>
        </div>
      </Cell>
      <Cell name="Alert">
        <Alert>
          <Info /><AlertTitle>已归档会话</AlertTitle>
          <AlertDescription>Codex 与原生归档同步，其他 CLI 会话仅在 SoloLab 中隐藏。</AlertDescription>
        </Alert>
        <Alert variant="warning"><TriangleAlert /><AlertTitle>请先归档项目下的对话</AlertTitle></Alert>
        <Alert variant="destructive">
          <CircleAlert /><AlertTitle>保存配置失败</AlertTitle>
          <AlertDescription>请填写 API Base URL</AlertDescription>
        </Alert>
      </Cell>
      <StatusCard />
      <Load />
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
        <MessageGroup>
          <MessageRow align="end">
            <MessageBody className="w-fit max-w-4/5">检查本地环境。</MessageBody>
          </MessageRow>
          <MessageRow>
            <MessageAvatar><Avatar><AvatarFallback>C</AvatarFallback></Avatar></MessageAvatar>
            <MessageBody>
              <MessageHeader>Codex</MessageHeader>
              已检测到本地 CLI，可以开始对话。
              <MessageFooter>已完成 · 3 秒</MessageFooter>
            </MessageBody>
          </MessageRow>
        </MessageGroup>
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
