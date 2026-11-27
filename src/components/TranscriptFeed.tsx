import { useEffect, useRef, useState } from "react";
import { Download, Mic, Send, Volume2 } from "lucide-react";
import type {
  ConversationMode,
  LiveConnectionState,
  TranscriptTurn,
  VoiceName,
} from "../types/voice";
import { formatTimeShort } from "../lib/audio";

interface TranscriptFeedProps {
  turns: TranscriptTurn[];
  interimUserText: string;
  interimAssistantText: string;
  voiceName: VoiceName;
  mode: ConversationMode;
  connectionState: LiveConnectionState;
  isSendingText: boolean;
  onSendText: (text: string) => void;
  onStartCall: () => void;
  onExportTranscript: () => void;
  onPlayTurnAudio: (audioBase64: string) => void;
}

export function TranscriptFeed({
  turns,
  interimUserText,
  interimAssistantText,
  voiceName,
  mode,
  connectionState,
  isSendingText,
  onSendText,
  onStartCall,
  onExportTranscript,
  onPlayTurnAudio,
}: TranscriptFeedProps) {
  const [draft, setDraft] = useState("");
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const isLive =
    connectionState === "listening" ||
    connectionState === "speaking" ||
    connectionState === "thinking";

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [turns.length, interimUserText, interimAssistantText]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || isSendingText) return;
    onSendText(trimmed);
    setDraft("");
  };

  const hasContent =
    turns.length > 0 ||
    interimUserText.trim().length > 0 ||
    interimAssistantText.trim().length > 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-slate-50/40 dark:bg-[#0B1120]">
      <div className="flex items-center justify-between border-b border-slate-200/80 px-6 py-3 dark:border-slate-800/80">
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-medium text-slate-700 dark:text-slate-200">
            Live Transcript
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">
            {turns.length} {turns.length === 1 ? "turn" : "turns"}
          </span>
        </div>

        {turns.length > 0 && (
          <button
            type="button"
            onClick={onExportTranscript}
            className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-slate-600 whitespace-nowrap shrink-0 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export Markdown</span>
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
        {!hasContent ? (
          <div className="mx-auto flex h-full max-w-lg flex-col items-center justify-center py-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-white text-blue-600 dark:border-slate-800 dark:bg-slate-900 dark:text-blue-400">
              <Mic className="h-5 w-5" />
            </div>
            <h2 className="mt-4 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Start a voice conversation
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Click Start Voice Call to speak in real time with duplex audio and
              automatic interruption handling, or type a message below to begin.
            </p>
            {connectionState === "idle" && (
              <button
                type="button"
                onClick={onStartCall}
                className="mt-6 inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white whitespace-nowrap transition-colors hover:bg-blue-700"
              >
                <Mic className="h-4 w-4" />
                <span>Start Voice Call</span>
              </button>
            )}
          </div>
        ) : (
          <div className="mx-auto max-w-3xl divide-y divide-slate-200/70 dark:divide-slate-800/80">
            {turns.map((turn) => (
              <article key={turn.id} className="py-4 first:pt-0">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2 text-xs">
                    <span
                      className={`font-semibold ${
                        turn.role === "user"
                          ? "text-slate-900 dark:text-slate-100"
                          : "text-blue-700 dark:text-blue-400"
                      }`}
                    >
                      {turn.role === "user" ? "You" : voiceName}
                    </span>
                    <span
                      className="text-slate-300 dark:text-slate-700"
                      aria-hidden="true"
                    >
                      ·
                    </span>
                    <span className="font-mono text-slate-500 dark:text-slate-400">
                      {formatTimeShort(turn.timestamp)}
                    </span>
                  </div>

                  {turn.audioBase64 && (
                    <button
                      type="button"
                      onClick={() => onPlayTurnAudio(turn.audioBase64!)}
                      className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>Replay</span>
                    </button>
                  )}
                </div>

                <p className="mt-1.5 text-[15px] leading-relaxed text-slate-800 dark:text-slate-200">
                  {turn.text}
                </p>
              </article>
            ))}

            {interimUserText.trim().length > 0 && (
              <article className="py-4">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    You
                  </span>
                  <span
                    className="text-slate-300 dark:text-slate-700"
                    aria-hidden="true"
                  >
                    ·
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    Speaking
                  </span>
                </div>
                <p className="mt-1.5 text-[15px] leading-relaxed text-slate-600 italic dark:text-slate-300">
                  {interimUserText}
                </p>
              </article>
            )}

            {interimAssistantText.trim().length > 0 && (
              <article className="py-4">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-blue-700 dark:text-blue-400">
                    {voiceName}
                  </span>
                  <span
                    className="text-slate-300 dark:text-slate-700"
                    aria-hidden="true"
                  >
                    ·
                  </span>
                  <span className="text-emerald-700 dark:text-emerald-400">
                    Speaking
                  </span>
                </div>
                <p className="mt-1.5 text-[15px] leading-relaxed text-slate-800 dark:text-slate-200">
                  {interimAssistantText}
                </p>
              </article>
            )}

            <div ref={scrollEndRef} />
          </div>
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="border-t border-slate-200 bg-white px-6 py-3.5 dark:border-slate-800 dark:bg-slate-900/70"
      >
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            disabled={isLive && mode === "translate"}
            placeholder={
              isLive && mode === "translate"
                ? "Live speech interpreter accepts spoken audio input"
                : isLive
                  ? "Type a message to inject into the live voice session..."
                  : "Type a message for a spoken response, or start a voice call above..."
            }
            className="min-h-[42px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:bg-slate-900"
          />
          <button
            type="submit"
            disabled={
              !draft.trim() ||
              isSendingText ||
              (isLive && mode === "translate")
            }
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{isSendingText ? "Sending" : "Send"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
