import { useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";
import { Button } from "../../ui/button";

interface Recognizer {
  processLocally: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult:
    | ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void)
    | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export function VoiceButton({
  insert,
  report,
}: {
  insert: (value: string) => void;
  report: (value: string) => void;
}) {
  const api = window as Window & {
    SpeechRecognition?: new () => Recognizer;
    webkitSpeechRecognition?: new () => Recognizer;
  };
  const Speech = api.SpeechRecognition ?? api.webkitSpeechRecognition;
  const [recording, setRecording] = useState(false);
  const current = useRef<Recognizer | null>(null);
  useEffect(
    () => () => {
      const r = current.current;
      if (r) {
        r.onend = r.onerror = r.onresult = null;
        r.abort();
      }
    },
    [],
  );
  function toggle() {
    if (current.current) {
      current.current.stop();
      return;
    }
    if (!Speech || !("processLocally" in Speech.prototype)) {
      report("此环境不支持本地语音识别，请使用系统听写。");
      return;
    }
    try {
      const rec = new Speech();
      rec.lang = navigator.language;
      rec.processLocally = true;
      rec.onresult = (e) => insert(e.results[0][0].transcript);
      rec.onerror = () => report("无法转写，请检查麦克风权限和本地语言包。");
      rec.onend = () => {
        current.current = null;
        setRecording(false);
      };
      rec.start();
      current.current = rec;
      setRecording(true);
    } catch {
      report("无法启动语音输入，请使用系统听写。");
    }
  }
  if (!Speech || !("processLocally" in Speech.prototype)) return null;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={recording ? "结束录音" : "语音输入"}
      aria-pressed={recording}
      onClick={toggle}
      className={
        recording
          ? "rounded-full bg-status-progress-subtle text-status-progress ring-4 ring-status-progress/10"
          : "rounded-full text-foreground opacity-0 group-hover/input:opacity-100 group-focus-within/input:opacity-100"
      }
    >
      <Mic strokeWidth={1.55} />
    </Button>
  );
}
