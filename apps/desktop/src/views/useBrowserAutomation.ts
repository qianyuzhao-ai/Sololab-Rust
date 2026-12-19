import { useCallback, useEffect, useRef, useState } from "react";
import { providerDisplayName } from "@sololab/ui";
import { browserControl, onBrowserAction, type BrowserControlState, type BrowserToolAction } from "../bridge/browser";
import type { BrowserActivityEntry, BrowserProps } from "./useBrowser";

const actions: Record<string, string> = {
  browser_open: "打开网页", browser_click: "点击元素", browser_press: "按键",
  browser_fill: "填写表单", browser_scroll: "滚动页面", browser_tabs: "管理标签页",
  browser_status: "检查浏览器", browser_snapshot: "读取快照", browser_screenshot: "截取页面",
  browser_console: "查看控制台", browser_network: "查看网络", browser_wait: "等待元素",
  browser_handoff: "请求接管",
};

function describe(action: BrowserToolAction) {
  if (action.tabAction) {
    return { list: "列出标签页", new: "新建标签页", switch: "切换标签页", close: "关闭标签页" }[action.tabAction];
  }
  return actions[action.tool] ?? action.tool;
}

export function useBrowserAutomation(
  { chat, onOwners }: BrowserProps,
  sessionName: string,
  connected: boolean,
  notice: (message: string) => void,
) {
  const [state, setState] = useState<BrowserControlState>();
  const [pending, setPending] = useState(false);
  const sequence = useRef(0);
  const control = useCallback(async (action: Parameters<typeof browserControl>[1]) => {
    if (!sessionName) return;
    const current = ++sequence.current;
    if (action !== "status") setPending(true);
    try {
      const next = await browserControl(sessionName, action);
      if (sequence.current === current) setState(next);
    } catch (err) {
      if (sequence.current === current) notice(String(err));
    } finally {
      if (action !== "status") setPending(false);
    }
  }, [sessionName, notice]);

  useEffect(() => {
    if (!sessionName) return;
    const off = onBrowserAction((action) => {
      if (action.sessionName === sessionName) void control("status");
    });
    void control("status");
    return () => {
      sequence.current++;
      off();
    };
  }, [control, sessionName, connected]);

  const { sessions } = chat;
  function name(id: string) {
    const session = sessions[id];
    return session ? [providerDisplayName(session.provider), session.title].filter(Boolean).join(" · ") : "Agent";
  }
  useEffect(() => {
    if (state) onOwners(state.owners);
  }, [state, onOwners]);
  useEffect(() => () => onOwners({}), [onOwners]);

  const entries: BrowserActivityEntry[] = (state?.actions ?? []).map((event) => ({
    id: event.id,
    action: describe(event),
    params: { 对话: name(event.sessionId), 标签: event.tabId },
    status: event.phase === "failed" ? "error" : event.phase === "completed" ? "ok" : "running",
    durationMs: event.durationMs ?? undefined,
    timestamp: event.timestamp,
  }));
  const pause = state?.pause;
  const running = state?.actions.find(a => a.phase === "started" && a.reveal);
  const owner = pause?.sessionId;
  return {
    state, pause, pending, control, entries,
    action: running ? name(running.sessionId) + " · " + describe(running) : null,
    owner: owner ? name(owner) : null,
    stop: owner && sessions[owner]?.runningTurn ? async () => {
      setPending(true);
      try {
        await chat.onCancel(owner);
      } catch (error) {
        notice(String(error));
      } finally {
        setPending(false);
      }
    } : undefined,
  };
}
