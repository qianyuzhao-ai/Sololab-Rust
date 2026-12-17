import { useEffect, useRef, useState } from "react";
import { AudioLines, LoaderCircle, Mic, Square } from "lucide-react";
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
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

function abort(rec: Recognizer) {
  rec.onend = rec.onerror = rec.onresult = null;
  rec.abort();
}

export type Dictate = (
  update: (phase: "recording" | "transcribing" | "cancel" | "error" | "final", text: string) => void,
) => { stop(): void; cancel(): void };

export function useDictation(
  insert: (text: string) => void,
  report: (message: string) => void,
  dictate?: Dictate,
) {
  const native = useRef<ReturnType<Dictate> | null>(null);
  const current = useRef<Recognizer | null>(null);
  const [phase, setPhase] = useState<"idle" | "recording" | "transcribing">(
    "idle",
  );
  useEffect(
    () => () => {
      native.current?.cancel();
      if (current.current) abort(current.current);
    },
    [],
  );

  function cancel() {
    native.current?.cancel();
    native.current = null;
    if (current.current) abort(current.current);
    current.current = null;
    setPhase("idle");
  }

  function toggle() {
    if (dictate) {
      if (native.current) {
        setPhase("transcribing");
        native.current.stop();
        return;
      }
      report("");
      setPhase("recording");
      native.current = dictate((state, text) => {
        if (state === "recording" || state === "transcribing") {
          setPhase(state);
          return;
        }
        native.current = null;
        setPhase("idle");
        if (state === "final") insert(text);
        if (state === "error") report(text);
      });
      return;
    }
    if (current.current) {
      setPhase("transcribing");
      current.current.stop();
      return;
    }
    const api = window as Window & {
      SpeechRecognition?: new () => Recognizer;
      webkitSpeechRecognition?: new () => Recognizer;
    };
    const Speech = api.SpeechRecognition ?? api.webkitSpeechRecognition;
    if (!Speech || !("processLocally" in Speech.prototype)) {
      report("此环境不支持本地语音识别，请使用系统听写。");
      return;
    }
    try {
      const rec = new Speech();
      rec.lang = navigator.language;
      rec.processLocally = true;
      let transcript = "";
      rec.onresult = (event) => {
        transcript = Array.from(
          event.results,
          (result) => result[0].transcript,
        ).join("");
      };
      rec.onerror = ({ error }) => {
        cancel();
        report(
          error === "not-allowed"
            ? "需要麦克风权限才能使用语音输入。"
            : error === "no-speech"
              ? "没有识别到声音，请检查输入设备。"
              : "无法转写，请检查麦克风权限和本地语言包。",
        );
      };
      rec.onend = () => {
        current.current = null;
        setPhase("idle");
        if (transcript.trim()) insert(transcript);
        else report("没有识别到声音，请检查输入设备。");
      };
      rec.start();
      current.current = rec;
      setPhase("recording");
    } catch {
      report("无法启动语音输入，请使用系统听写。");
    }
  }
  return { phase, toggle, cancel };
}

type Dictation = ReturnType<typeof useDictation>;

export function VoiceStatus({ phase, toggle, cancel }: Dictation) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (phase !== "recording") return;
    const start = Date.now();
    const timer = window.setInterval(
      () => setSeconds(Math.floor((Date.now() - start) / 1000)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [phase]);
  const time = [Math.floor(seconds / 60), seconds % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  return (
    <div className="flex items-center gap-2 rounded-2xl bg-oreo-elevated px-3 py-2 text-xs font-medium">
      {phase === "recording" ? (
        <AudioLines className="size-5 text-status-progress" aria-hidden="true" />
      ) : (
        <LoaderCircle className="size-5 motion-safe:animate-spin" aria-hidden="true" />
      )}
      <span role="status" className="mr-auto tabular-nums">
        {phase === "recording" ? `正在录音　${time}` : "正在转写…"}
      </span>
      <Button type="button" size="xs" variant="outline" onClick={cancel}>
        取消
      </Button>
      {phase === "recording" && (
        <Button type="button" size="xs" variant="outline" onClick={toggle}>
          完成录音
        </Button>
      )}
    </div>
  );
}

export function VoiceButton({ phase, toggle }: Dictation) {
  const recording = phase === "recording";
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      data-dictation-toggle=""
      aria-label={recording ? "结束录音" : "语音输入"}
      aria-pressed={recording}
      disabled={phase === "transcribing"}
      onClick={toggle}
      className={
        recording
          ? "rounded-full bg-status-progress-subtle text-status-progress ring-4 ring-status-progress/10"
          : "rounded-full text-foreground"
      }
    >
      {recording ? (
        <Square className="size-3" fill="currentColor" aria-hidden="true" />
      ) : (
        <Mic aria-hidden="true" />
      )}
    </Button>
  );
}
