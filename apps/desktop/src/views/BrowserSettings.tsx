import { useEffect, useState } from "react";
import { Copy, FileDown, LockKeyhole, Minus, Plus, Search, ShieldCheck } from "lucide-react";
import { Button, Chip, Input, Switch } from "@sololab/ui";
import {
  getBrowserSecurityConfig, setBrowserSecurityConfig, type BrowserSecurityConfig,
} from "../bridge/browser";
import { Tool } from "./BrowserControls";
import type { ZoomDirection } from "../bridge/nativeBrowser";
import type { BrowserData } from "./useBrowserData";
import { ClearBrowserData } from "./BrowserLibrary";

const categories = [
  ["eval", "元素检查与审计"], ["download", "下载与导出"], ["upload", "文件上传"],
  ["network", "网络诊断与拦截"], ["state", "Agent 管理标签"], ["navigate", "网页导航"],
  ["interact", "Agent 交互"], ["read", "页面读取与截图"],
] as const;

export function BrowserSettings({ isolated, url, ready, onClose, onCopy, onExport, onNewTab, onSave,
  project, data, zoom, onZoom, onFind }: {
  project: string;
  data: BrowserData;
  zoom: number;
  onZoom: (direction: ZoomDirection) => void;
  onFind: () => void;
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
          <div className="min-w-0 truncate font-medium text-content-secondary">页面与标签 · {project}</div>
          <div className="flex shrink-0 items-center gap-1">
            <Tool icon={Copy} label="复制网址" disabled={!url} onClick={onCopy} />
            <Tool icon={FileDown} label="导出为 PDF" onClick={onExport}
              disabled={!ready || !loaded || denied.some(id => ["download", "read", "get", "snapshot"].includes(id))} />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button size="sm" variant="outline" disabled={!ready} onClick={onFind}>
            <Search aria-hidden />页内查找 <span className="text-meta text-content-secondary">⌘F</span>
          </Button>
          <div className="flex items-center gap-1" role="group" aria-label="网页缩放">
            <Tool icon={Minus} label="缩小网页" shortcut="⌘−" disabled={!ready || zoom <= 25} onClick={() => onZoom("out")} />
            <Button variant="ghost" size="sm" aria-label="重置网页缩放" title="重置网页缩放（⌘0）" disabled={!ready}
              onClick={() => onZoom("reset")}>{zoom}%</Button>
            <Tool icon={Plus} label="放大网页" shortcut="⌘+" disabled={!ready || zoom >= 500} onClick={() => onZoom("in")} />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-40 flex-1 space-y-1">
            <div className="flex items-center gap-1.5 font-medium">
              <LockKeyhole className="size-3.5" />
              {isolated ? "独立标签页" : "项目标签页"}
            </div>
            <p className="text-meta leading-5 text-content-secondary">
              {isolated ? "此页不记录历史和书签，Agent 无法访问。关闭此页及其弹窗后清除网站数据。"
                : "本项目的普通标签共享网站数据。重启后保留网站允许保存的登录状态。Agent 可以操作与其聊天关联的普通标签。"}
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={() => onNewTab(!isolated)}>
            {isolated ? "新建项目标签页" : "新建独立标签页"}
          </Button>
        </div>
        {!isolated && <div className="flex flex-wrap items-center justify-between gap-2">
          <span role="status" className="text-meta text-content-secondary">
            {data.library.clearOnExit ? "退出 SoloLab 后将清除此项目的网站数据" : "此项目的 Cookie、存储和缓存"}
          </span>
          <ClearBrowserData action="sites" project={project} data={data} />
        </div>}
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
