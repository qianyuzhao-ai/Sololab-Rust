import { useEffect, useState } from "react";
import { Copy, FileDown, LockKeyhole, ShieldCheck } from "lucide-react";
import { Button, Chip, Input, Switch } from "@sololab/ui";
import {
  getBrowserSecurityConfig, setBrowserSecurityConfig, type BrowserSecurityConfig,
} from "../bridge/browser";
import { Tool } from "./BrowserControls";

const categories = [
  ["eval", "元素检查与审计"], ["download", "下载与导出"], ["upload", "文件上传"],
  ["network", "网络诊断与拦截"], ["state", "Agent 管理标签"], ["navigate", "网页导航"],
  ["interact", "Agent 交互"], ["read", "页面读取与截图"],
] as const;

export function BrowserSettings({ isolated, url, ready, onClose, onCopy, onExport, onNewTab, onSave }: {
  isolated: boolean;
  url: string;
  ready: boolean;
  onClose: () => void;
  onCopy: () => void;
  onExport: () => void;
  onNewTab: (isolated: boolean) => void;
  onSave: (config: BrowserSecurityConfig) => void;
}) {
  const [domains, setDomains] = useState("");
  const [boundaries, setBoundaries] = useState(false);
  const [maxOutput, setMaxOutput] = useState("");
  const [denied, setDenied] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void getBrowserSecurityConfig().then(config => {
      if (!active) return;
      setDomains(config.allowedDomains.join(", "));
      setBoundaries(config.contentBoundaries);
      setMaxOutput(config.maxOutput?.toString() ?? "");
      setDenied(config.denyActions);
      setLoaded(true);
    }).catch(reason => { if (active) setError(String(reason)); });
    return () => { active = false; };
  }, []);

  async function save() {
    if (!loaded || busy) return;
    setBusy(true);
    setError("");
    try {
      const config = await setBrowserSecurityConfig({
        allowedDomains: domains.split(/[,，\s]+/).filter(Boolean),
        denyActions: denied,
        maxOutput: maxOutput ? Number(maxOutput) : null,
        contentBoundaries: boundaries,
      });
      onSave(config);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-xl space-y-4 px-4 py-4">
        <div className="flex items-center justify-between gap-2 border-b border-line-subtle pb-3">
          <div className="font-medium text-content-secondary">页面与标签</div>
          <div className="flex shrink-0 items-center gap-1">
            <Tool icon={Copy} label="复制网址" disabled={!url} onClick={onCopy} />
            <Tool icon={FileDown} label="导出为 PDF" onClick={onExport}
              disabled={!ready || !loaded || denied.some(id => ["download", "read", "get", "snapshot"].includes(id))} />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-40 flex-1 space-y-1">
            <div className="flex items-center gap-1.5 font-medium">
              <LockKeyhole className="size-3.5" />
              {isolated ? "独立标签页" : "项目标签页"}
            </div>
            <p className="text-meta leading-5 text-content-secondary">
              {isolated ? "此页有独立的登录状态，Agent 无法访问。"
                : "本项目的普通标签共享临时登录状态。关闭最后一个普通标签或退出应用后，需重新登录。"}
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={() => onNewTab(!isolated)}>
            {isolated ? "新建项目标签页" : "新建独立标签页"}
          </Button>
        </div>
        <form className="space-y-4 border-t border-line-subtle pt-4" onSubmit={event => {
          event.preventDefault();
          void save();
        }}>
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 font-medium">
              <ShieldCheck className="size-3.5" />浏览器安全设置
            </div>
            <p className="text-meta leading-5 text-content-secondary">保存后立即应用到所有项目的内置浏览器和 Agent 工具。</p>
          </div>
          <fieldset className="min-w-0 space-y-4" disabled={!loaded || busy}>
            <label className="block space-y-1.5">
              <span>允许访问的域名</span>
              <Input fieldSize="sm" aria-label="允许访问的域名" spellCheck={false}
                placeholder="localhost, 127.0.0.1, *.example.com"
                value={domains} onChange={event => setDomains(event.target.value)} />
              <span className="block text-meta text-content-tertiary">用逗号分隔，可指定端口。留空允许访问所有域名。</span>
            </label>
            <label className="flex items-center justify-between gap-3">
              <span>为网页快照添加不可信内容标记</span>
              <Switch checked={boundaries} onChange={event => setBoundaries(event.target.checked)} />
            </label>
            <label className="flex items-center justify-between gap-3">
              <span>快照与诊断输出字符上限</span>
              <Input fieldSize="sm" type="number" min={1000} max={1000000} placeholder="默认"
                className="w-24" value={maxOutput} onChange={event => setMaxOutput(event.target.value)} />
            </label>
            <div className="space-y-2">
              <div>禁止的操作</div>
              <div className="flex flex-wrap gap-1.5">
                {categories.map(([id, label]) => (
                  <Chip key={id} size="sm" type="button" selected={denied.includes(id)}
                    aria-pressed={denied.includes(id)}
                    onClick={() => setDenied(list => list.includes(id) ? list.filter(c => c !== id) : [...list, id])}>
                    {label}
                  </Chip>
                ))}
              </div>
            </div>
          </fieldset>
          {error && <p role="alert" className="wrap-anywhere text-status-error">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" type="button" onClick={onClose}>取消</Button>
            <Button size="sm" type="submit" disabled={!loaded || busy}>保存设置</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
