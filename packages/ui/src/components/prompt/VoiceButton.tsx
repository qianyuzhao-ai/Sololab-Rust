import { useEffect, useRef, useState, type RefObject } from "react";
import { Check, LoaderCircle, Mic, X } from "lucide-react";
import { cn } from "../../lib/utils";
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

export type DictationPhase = "idle" | "starting" | "recording" | "transcribing";

export type Dictate = (
  update: (
    phase:
      | "starting"
      | "recording"
      | "transcribing"
      | "level"
      | "cancel"
      | "error"
      | "final",
    text: string,
  ) => void,
) => { stop(): void; cancel(): void };

export function useDictation(
  insert: (text: string) => void,
  report: (message: string) => void,
  dictate?: Dictate,
) {
  const native = useRef<ReturnType<Dictate> | null>(null);
  const current = useRef<Recognizer | null>(null);
  const levelRef = useRef(0);
  const [phase, setPhase] = useState<DictationPhase>("idle");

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
    levelRef.current = 0;
    setPhase("idle");
  }

  function toggle() {
    if (dictate) {
      if (native.current) {
        if (phase === "starting") {
          cancel();
          return;
        }
        levelRef.current = 0;
        setPhase("transcribing");
        native.current.stop();
        return;
      }
      report("");
      levelRef.current = 0;
      setPhase("starting");
      native.current = dictate((state, text) => {
        if (state === "level") {
          const parsed = Number.parseFloat(text);
          if (Number.isFinite(parsed)) {
            levelRef.current = Math.max(0, Math.min(1, parsed));
          }
          return;
        }
        if (state === "starting" || state === "recording" || state === "transcribing") {
          if (state !== "recording") levelRef.current = 0;
          setPhase(state);
          return;
        }
        native.current = null;
        levelRef.current = 0;
        setPhase("idle");
        if (state === "final") insert(text);
        if (state === "error") report(text);
      });
      return;
    }
    if (current.current) {
      levelRef.current = 0;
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
        levelRef.current = 0;
        setPhase("idle");
        if (transcript.trim()) insert(transcript);
        else report("没有识别到声音，请检查输入设备。");
      };
      rec.start();
      current.current = rec;
      levelRef.current = 0.25;
      setPhase("recording");
    } catch {
      report("无法启动语音输入，请使用系统听写。");
    }
  }
  return { phase, levelRef, hasNativeLevel: Boolean(dictate), toggle, cancel };
}

type Dictation = ReturnType<typeof useDictation>;

// Smooth double-harmonic audio wave line rendered via rAF + delta-time so it
// natively matches ProMotion 120Hz (and 60Hz) displays without React re-renders.
function AudioWaveLine({
  levelRef,
  mode,
  width,
  height,
  synthetic,
}: {
  levelRef: RefObject<number>;
  mode: "starting" | "recording";
  width: number;
  height: number;
  synthetic: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let phase = 0;
    let smooth = mode === "starting" ? 0.08 : 0.14;
    let last = performance.now();

    function resolveColors() {
      const dark =
        document.documentElement.classList.contains("dark") ||
        document.documentElement.dataset.theme === "dark";
      return dark
        ? { primary: "#60a5fa", secondary: "rgba(129, 140, 248, 0.45)" }
        : { primary: "#3e63dd", secondary: "rgba(62, 99, 221, 0.34)" };
    }

    function drawCurve(
      stroke: string,
      lineWidth: number,
      amp: number,
      freq: number,
      phaseOffset: number,
    ) {
      if (!ctx) return;
      const midY = height / 2;
      const padX = 2;
      const span = width - padX * 2;
      const steps = Math.max(24, Math.round(span));

      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = padX + t * span;
        // Taper smoothly to 0 at both ends for a clean acoustic wave envelope
        const envelope = Math.pow(Math.sin(Math.PI * t), 1.45);
        const y =
          midY +
          Math.sin(t * Math.PI * 2 * freq - phaseOffset) * amp * envelope;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke();
    }

    function render(now: number) {
      if (!ctx) return;
      const dt = Math.min(Math.max((now - last) / 1000, 0.001), 0.05);
      last = now;

      let target = mode === "starting" ? 0.08 : levelRef.current;
      if (mode === "recording" && synthetic) {
        target = 0.28 + 0.16 * Math.sin(now * 0.0055);
      }
      const rate = target > smooth ? 20 : 7;
      smooth += (target - smooth) * (1 - Math.exp(-dt * rate));

      const speed = mode === "starting" ? 2.4 : 3.6 + smooth * 7.5;
      if (!reduced) phase += dt * speed;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const { primary, secondary } = resolveColors();
      const maxAmp = height * 0.42;
      const primaryAmp =
        mode === "starting"
          ? height * 0.12
          : Math.max(1.8, (0.16 + smooth * 0.84) * maxAmp);

      if (mode === "recording") {
        drawCurve(secondary, 1.5, primaryAmp * 0.72, 2.15, -phase * 0.78 + 1.3);
      }
      drawCurve(
        primary,
        mode === "starting" ? 1.6 : 1.9,
        primaryAmp,
        mode === "starting" ? 1.5 : 2.35,
        phase,
      );
      ctx.restore();

      if (!reduced) {
        raf = requestAnimationFrame(render);
      }
    }

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [levelRef, mode, width, height, synthetic]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="shrink-0"
      style={{ width, height }}
    />
  );
}

export function VoiceButton({
  phase,
  levelRef,
  hasNativeLevel,
  toggle,
  cancel,
}: Dictation) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (phase !== "recording") {
      setSeconds(0);
      return;
    }
    const start = Date.now();
    const timer = window.setInterval(
      () => setSeconds(Math.floor((Date.now() - start) / 1000)),
      500,
    );
    return () => window.clearInterval(timer);
  }, [phase]);

  const time = [Math.floor(seconds / 60), seconds % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");

  const active = phase !== "idle";

  return (
    <div
      data-voice-morph={phase}
      className={cn(
        "flex h-8 shrink-0 items-center overflow-hidden rounded-full transition-[width,background-color,border-color,padding] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
        phase === "idle" && "w-8 justify-end border border-transparent bg-transparent p-0",
        phase === "starting" &&
          "w-[152px] justify-between gap-1.5 border border-status-progress/30 bg-status-progress-subtle pr-1 pl-1",
        phase === "recording" &&
          "w-[234px] justify-between gap-1.5 border border-status-progress/30 bg-status-progress-subtle pr-1 pl-1",
        phase === "transcribing" &&
          "w-[126px] justify-between gap-1.5 border border-status-progress/30 bg-status-progress-subtle pr-2.5 pl-1",
      )}
    >
      {!active ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-dictation-toggle=""
          aria-label="语音输入"
          aria-pressed={false}
          onClick={toggle}
          className="size-8 rounded-full text-foreground"
        >
          <Mic aria-hidden="true" />
        </Button>
      ) : (
        <>
          <button
            type="button"
            aria-label={phase === "transcribing" ? "取消转写" : "取消录音"}
            title="取消 (Esc)"
            onClick={cancel}
            className="grid size-[22px] shrink-0 cursor-pointer place-items-center rounded-full bg-foreground/5 text-oreo-secondary transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:outline-none"
          >
            <X className="size-3" strokeWidth={2.3} aria-hidden="true" />
          </button>

          {phase === "starting" && (
            <>
              <span
                role="status"
                className="shrink-0 text-xs font-medium whitespace-nowrap text-status-progress"
              >
                启动中…
              </span>
              <AudioWaveLine
                levelRef={levelRef}
                mode="starting"
                width={38}
                height={18}
                synthetic={false}
              />
              <button
                type="button"
                disabled
                aria-label="正在启动麦克风"
                className="grid size-6 shrink-0 place-items-center rounded-full bg-status-progress/35 text-white"
              >
                <Check className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
              </button>
            </>
          )}

          {phase === "recording" && (
            <>
              <span
                role="status"
                className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium whitespace-nowrap text-status-progress"
              >
                <span
                  aria-hidden="true"
                  className="size-1.5 rounded-full bg-status-progress motion-safe:animate-pulse"
                />
                录制中
              </span>
              <AudioWaveLine
                levelRef={levelRef}
                mode="recording"
                width={64}
                height={20}
                synthetic={!hasNativeLevel}
              />
              <span className="shrink-0 font-mono text-[11px] text-oreo-secondary tabular-nums">
                {time}
              </span>
              <button
                type="button"
                data-dictation-toggle=""
                aria-label="完成录音"
                aria-pressed={true}
                title="完成录音"
                onClick={toggle}
                className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full bg-status-progress text-white transition-transform hover:opacity-92 active:scale-95 focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:outline-none"
              >
                <Check className="size-3.5" strokeWidth={2.6} aria-hidden="true" />
              </button>
            </>
          )}

          {phase === "transcribing" && (
            <span
              role="status"
              className="inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 text-xs font-medium whitespace-nowrap text-status-progress"
            >
              <LoaderCircle
                className="size-3.5 shrink-0 motion-safe:animate-spin"
                aria-hidden="true"
              />
              正在转写…
            </span>
          )}
        </>
      )}
    </div>
  );
}
