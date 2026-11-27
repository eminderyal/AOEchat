import { useEffect, useRef } from "react";
import { Mic, MicOff, Phone, PhoneOff, Radio } from "lucide-react";
import type {
  ConversationMode,
  LiveConnectionState,
  MicCaptureMode,
  VoiceName,
} from "../types/voice";
import { formatDuration } from "../lib/audio";

interface AcousticStageProps {
  connectionState: LiveConnectionState;
  isMuted: boolean;
  micCaptureMode: MicCaptureMode;
  isPushToTalkActive: boolean;
  elapsedSeconds: number;
  voiceName: VoiceName;
  personaName: string;
  mode: ConversationMode;
  targetLanguageName?: string;
  errorMessage: string | null;
  inputAnalyserRef: React.RefObject<AnalyserNode | null>;
  outputAnalyserRef: React.RefObject<AnalyserNode | null>;
  isDark: boolean;
  onStartCall: () => void;
  onStopCall: () => void;
  onToggleMute: () => void;
  onChangeMicCaptureMode: (mode: MicCaptureMode) => void;
  onPushToTalkChange: (active: boolean) => void;
  onDismissError: () => void;
}

export function AcousticStage({
  connectionState,
  isMuted,
  micCaptureMode,
  isPushToTalkActive,
  elapsedSeconds,
  voiceName,
  personaName,
  mode,
  targetLanguageName,
  errorMessage,
  inputAnalyserRef,
  outputAnalyserRef,
  isDark,
  onStartCall,
  onStopCall,
  onToggleMute,
  onChangeMicCaptureMode,
  onPushToTalkChange,
  onDismissError,
}: AcousticStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isLive =
    connectionState === "listening" ||
    connectionState === "speaking" ||
    connectionState === "thinking";

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    let rafId = 0;
    const barCount = 56;
    const smoothedBars = new Float32Array(barCount);
    const freqBuffer = new Uint8Array(128);

    const drawFrame = (time: number) => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const targetWidth = Math.max(1, Math.floor(rect.width * dpr));
      const targetHeight = Math.max(1, Math.floor(rect.height * dpr));

      if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
        canvas.width = targetWidth;
        canvas.height = targetHeight;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const w = rect.width;
      const h = rect.height;
      ctx.clearRect(0, 0, w, h);

      const centerY = h / 2;
      const spacing = w / barCount;
      const barWidth = Math.max(2, Math.min(4.5, spacing * 0.45));

      const activeOutput = outputAnalyserRef.current;
      const activeInput = inputAnalyserRef.current;

      let outputEnergy = 0;
      if (activeOutput && isLive) {
        activeOutput.getByteFrequencyData(freqBuffer);
        for (let i = 0; i < 32; i++) {
          outputEnergy += freqBuffer[i];
        }
        outputEnergy /= 32 * 255;
      }

      const usingOutput = outputEnergy > 0.03 || connectionState === "speaking";
      const analyserToUse = usingOutput ? activeOutput : activeInput;

      if (analyserToUse && isLive && !isMuted) {
        analyserToUse.getByteFrequencyData(freqBuffer);
      } else if (usingOutput && activeOutput) {
        activeOutput.getByteFrequencyData(freqBuffer);
      }

      for (let i = 0; i < barCount; i++) {
        let targetAmp = 0.06;
        const centerDist = Math.abs(i - barCount / 2) / (barCount / 2);
        const envelope = 1 - centerDist * 0.55;

        if (prefersReducedMotion) {
          targetAmp = isLive ? 0.22 * envelope : 0.06;
        } else if (connectionState === "connecting") {
          targetAmp =
            (0.14 + 0.1 * Math.sin(time * 0.005 + i * 0.35)) * envelope;
        } else if (connectionState === "thinking") {
          targetAmp =
            (0.18 + 0.14 * Math.sin(time * 0.006 + i * 0.4)) * envelope;
        } else if (isLive) {
          const canShowInput =
            !isMuted &&
            (micCaptureMode === "open" || isPushToTalkActive);

          if (usingOutput || canShowInput) {
            const binIdx = Math.min(
              freqBuffer.length - 1,
              Math.floor((i / barCount) * 44)
            );
            const rawNorm = freqBuffer[binIdx] / 255;
            const idleFloor =
              0.08 + 0.03 * Math.sin(time * 0.0025 + i * 0.22);
            targetAmp = Math.max(idleFloor, rawNorm * 0.92) * envelope;
          } else {
            targetAmp = 0.05;
          }
        } else {
          targetAmp =
            (0.05 + 0.025 * Math.sin(time * 0.0018 + i * 0.2)) * envelope;
        }

        smoothedBars[i] += (targetAmp - smoothedBars[i]) * 0.26;
        const barHeight = Math.max(4, smoothedBars[i] * (h * 0.82));
        const x = i * spacing + (spacing - barWidth) / 2;
        const y = centerY - barHeight / 2;

        if (connectionState === "error") {
          ctx.fillStyle = isDark ? "#EF4444" : "#DC2626";
        } else if (usingOutput) {
          ctx.fillStyle = isDark ? "#34D399" : "#059669";
        } else if (connectionState === "thinking") {
          ctx.fillStyle = isDark ? "#FBBF24" : "#D97706";
        } else if (isLive && !isMuted) {
          ctx.fillStyle = isDark ? "#60A5FA" : "#2563EB";
        } else {
          ctx.fillStyle = isDark ? "#334155" : "#CBD5E1";
        }

        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, barWidth / 2);
        ctx.fill();
      }

      if (!prefersReducedMotion) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, [
    connectionState,
    isMuted,
    micCaptureMode,
    isPushToTalkActive,
    inputAnalyserRef,
    outputAnalyserRef,
    isLive,
    isDark,
  ]);

  const statusMeta = (() => {
    switch (connectionState) {
      case "connecting":
        return {
          label: "Connecting audio stream",
          tone: "text-amber-700 dark:text-amber-400",
          dot: "bg-amber-500",
        };
      case "speaking":
        return {
          label: `${voiceName} speaking`,
          tone: "text-emerald-700 dark:text-emerald-400",
          dot: "bg-emerald-500",
        };
      case "thinking":
        return {
          label: "Reasoning in progress",
          tone: "text-amber-700 dark:text-amber-400",
          dot: "bg-amber-500",
        };
      case "listening":
        if (isMuted) {
          return {
            label: "Live · Microphone muted",
            tone: "text-amber-700 dark:text-amber-400",
            dot: "bg-amber-500",
          };
        }
        if (micCaptureMode === "push" && !isPushToTalkActive) {
          return {
            label: "Live · Hold Space or Talk to speak",
            tone: "text-slate-700 dark:text-slate-300",
            dot: "bg-blue-500",
          };
        }
        return {
          label: "Live · Listening",
          tone: "text-blue-700 dark:text-blue-400",
          dot: "bg-blue-600",
        };
      case "error":
        return {
          label: "Connection interrupted",
          tone: "text-red-700 dark:text-red-400",
          dot: "bg-red-600",
        };
      default:
        return {
          label: "Studio ready",
          tone: "text-slate-600 dark:text-slate-400",
          dot: "bg-slate-400 dark:bg-slate-600",
        };
    }
  })();

  const modeSummary =
    mode === "translate"
      ? `Speech translation to ${targetLanguageName || "Spanish"}`
      : mode === "thinking"
        ? `${voiceName} · ${personaName} · Extended Thinking`
        : `${voiceName} · ${personaName}`;

  return (
    <section className="border-b border-slate-200 bg-white px-6 py-5 dark:border-slate-800 dark:bg-slate-900/70">
      {errorMessage && (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between gap-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
        >
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={onDismissError}
            className="shrink-0 text-xs font-medium underline hover:no-underline"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 text-sm font-medium">
            {isLive && (
              <span
                className={`inline-block h-2 w-2 shrink-0 rounded-full ${statusMeta.dot}`}
                aria-hidden="true"
              />
            )}
            <span className={statusMeta.tone}>{statusMeta.label}</span>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
              {formatDuration(elapsedSeconds)}
            </span>
          </div>
          <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
            {modeSummary}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="flex items-center rounded-lg border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950/60"
            role="group"
            aria-label="Microphone capture mode"
          >
            <button
              type="button"
              onClick={() => onChangeMicCaptureMode("open")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                micCaptureMode === "open"
                  ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              Open Mic
            </button>
            <button
              type="button"
              onClick={() => onChangeMicCaptureMode("push")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                micCaptureMode === "push"
                  ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              Hold to Talk
            </button>
          </div>

          {isLive && (
            <button
              type="button"
              onClick={onToggleMute}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                isMuted
                  ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              }`}
            >
              {isMuted ? (
                <>
                  <MicOff className="h-3.5 w-3.5" />
                  <span>Unmute</span>
                </>
              ) : (
                <>
                  <Mic className="h-3.5 w-3.5" />
                  <span>Mute</span>
                </>
              )}
            </button>
          )}

          {isLive && micCaptureMode === "push" && !isMuted && (
            <button
              type="button"
              onMouseDown={() => onPushToTalkChange(true)}
              onMouseUp={() => onPushToTalkChange(false)}
              onMouseLeave={() => onPushToTalkChange(false)}
              onTouchStart={(e) => {
                e.preventDefault();
                onPushToTalkChange(true);
              }}
              onTouchEnd={() => onPushToTalkChange(false)}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                isPushToTalkActive
                  ? "bg-blue-700 text-white"
                  : "border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              <span>{isPushToTalkActive ? "Transmitting" : "Hold to Talk"}</span>
            </button>
          )}

          {isLive || connectionState === "connecting" ? (
            <button
              type="button"
              onClick={onStopCall}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
            >
              <PhoneOff className="h-3.5 w-3.5" />
              <span>End Call</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartCall}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <Phone className="h-3.5 w-3.5" />
              <span>Start Voice Call</span>
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 h-24 w-full overflow-hidden rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 dark:border-slate-800 dark:bg-slate-950/50">
        <canvas
          ref={canvasRef}
          className="h-full w-full"
          aria-label="Real-time voice frequency visualizer"
        />
      </div>
    </section>
  );
}
