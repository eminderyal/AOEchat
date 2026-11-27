import { useState } from "react";
import { Check, Play, Square, Volume2 } from "lucide-react";
import { STUDIO_VOICES } from "../data/presets";
import type { VoiceName } from "../types/voice";

interface VoiceDirectoryProps {
  selectedVoice: VoiceName;
  previewingVoice: VoiceName | null;
  onSelectVoiceAndUse: (voice: VoiceName) => void;
  onPreviewVoice: (voice: VoiceName, customText?: string) => void;
}

export function VoiceDirectory({
  selectedVoice,
  previewingVoice,
  onSelectVoiceAndUse,
  onPreviewVoice,
}: VoiceDirectoryProps) {
  const [customScript, setCustomScript] = useState("");

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50/50 px-6 py-8 dark:bg-[#0B1120]">
      <div className="mx-auto max-w-4xl">
        <div className="border-b border-slate-200 pb-6 dark:border-slate-800">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Studio Voice Library
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Audition each prebuilt voice profile using live text-to-speech
            synthesis, or enter a custom phrase below to test cadence and
            clarity before starting a session.
          </p>

          <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="text"
              value={customScript}
              onChange={(e) => setCustomScript(e.target.value)}
              placeholder="Optional custom audition line (leave blank to use each voice's default sample)..."
              className="min-h-[42px] flex-1 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </div>
        </div>

        <div className="mt-6 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/70">
          {STUDIO_VOICES.map((voice) => {
            const isSelected = voice.name === selectedVoice;
            const isPreviewing = previewingVoice === voice.name;
            const activeText = customScript.trim() || voice.sampleLine;

            return (
              <div
                key={voice.name}
                className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2.5">
                    <Volume2 className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      {voice.name}
                    </h2>
                    <span
                      className="text-slate-300 dark:text-slate-700"
                      aria-hidden="true"
                    >
                      ·
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {voice.register}
                    </span>
                  </div>

                  <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
                    {voice.timbre}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Recommended for: {voice.bestFor}
                  </p>
                  <p className="mt-2.5 text-xs italic text-slate-500 dark:text-slate-400">
                    &ldquo;{activeText}&rdquo;
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onPreviewVoice(voice.name, customScript)}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    {isPreviewing ? (
                      <>
                        <Square className="h-3.5 w-3.5 fill-current text-blue-600 dark:text-blue-400" />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5 fill-current" />
                        <span>Audition</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onSelectVoiceAndUse(voice.name)}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                      isSelected
                        ? "border border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
                        : "bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                    }`}
                  >
                    {isSelected && <Check className="h-3.5 w-3.5" />}
                    <span>{isSelected ? "Active Voice" : "Use in Studio"}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
