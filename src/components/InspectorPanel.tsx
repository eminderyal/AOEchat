import { Play, Square, Volume2 } from "lucide-react";
import {
  PERSONA_PRESETS,
  STUDIO_VOICES,
  TRANSLATION_LANGUAGES,
} from "../data/presets";
import type {
  ConversationMode,
  ThinkingDepth,
  VoiceName,
} from "../types/voice";

interface InspectorPanelProps {
  voiceName: VoiceName;
  mode: ConversationMode;
  thinkingDepth: ThinkingDepth;
  targetLanguageCode: string;
  personaId: string;
  systemInstruction: string;
  isLive: boolean;
  previewingVoice: VoiceName | null;
  audioDevices: MediaDeviceInfo[];
  selectedDeviceId: string;
  speakTextReplies: boolean;
  onSelectVoice: (voice: VoiceName) => void;
  onPreviewVoice: (voice: VoiceName) => void;
  onSelectMode: (mode: ConversationMode) => void;
  onSelectThinkingDepth: (depth: ThinkingDepth) => void;
  onSelectTargetLanguage: (code: string) => void;
  onSelectPersona: (personaId: string) => void;
  onChangeSystemInstruction: (value: string) => void;
  onSelectAudioDevice: (deviceId: string) => void;
  onToggleSpeakTextReplies: (enabled: boolean) => void;
}

export function InspectorPanel({
  voiceName,
  mode,
  thinkingDepth,
  targetLanguageCode,
  personaId,
  systemInstruction,
  isLive,
  previewingVoice,
  audioDevices,
  selectedDeviceId,
  speakTextReplies,
  onSelectVoice,
  onPreviewVoice,
  onSelectMode,
  onSelectThinkingDepth,
  onSelectTargetLanguage,
  onSelectPersona,
  onChangeSystemInstruction,
  onSelectAudioDevice,
  onToggleSpeakTextReplies,
}: InspectorPanelProps) {
  return (
    <aside className="flex h-full w-full flex-col overflow-y-auto border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70">
      <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
        <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
          Session Configuration
        </h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          {isLive
            ? "Changes take effect on your next call"
            : "Configure voice, reasoning, and persona"}
        </p>
      </div>

      <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
        {/* Mode */}
        <div className="px-5 py-4">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Session Mode
          </label>
          <div className="mt-2 grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950/60">
            {(
              [
                { id: "standard", label: "Standard" },
                { id: "thinking", label: "Thinking" },
                { id: "translate", label: "Translate" },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={isLive}
                onClick={() => onSelectMode(item.id)}
                className={`rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-60 ${
                  mode === item.id
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {mode === "thinking" && (
            <div className="mt-3">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Reasoning depth</span>
              </div>
              <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950/60">
                {(["LOW", "MEDIUM", "HIGH"] as const).map((depth) => (
                  <button
                    key={depth}
                    type="button"
                    disabled={isLive}
                    onClick={() => onSelectThinkingDepth(depth)}
                    className={`rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-60 ${
                      thinkingDepth === depth
                        ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                    }`}
                  >
                    {depth.charAt(0) + depth.slice(1).toLowerCase()}
                  </button>
                ))}
              </div>
            </div>
          )}

          {mode === "translate" && (
            <div className="mt-3">
              <label
                htmlFor="target-lang-select"
                className="block text-xs text-slate-500 dark:text-slate-400"
              >
                Target spoken language
              </label>
              <select
                id="target-lang-select"
                value={targetLanguageCode}
                disabled={isLive}
                onChange={(e) => onSelectTargetLanguage(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {TRANSLATION_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.name} ({lang.nativeName})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Voice Selection */}
        {mode !== "translate" && (
          <div className="px-5 py-4">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Studio Voice
              </label>
              <span className="text-xs text-slate-400 dark:text-slate-500">
                5 voices
              </span>
            </div>

            <div className="mt-2.5 space-y-1.5">
              {STUDIO_VOICES.map((voice) => {
                const isSelected = voice.name === voiceName;
                const isPreviewing = previewingVoice === voice.name;
                return (
                  <div
                    key={voice.name}
                    className={`flex items-center justify-between rounded-lg border px-3 py-2 transition-colors ${
                      isSelected
                        ? "border-blue-500/70 bg-blue-50/50 dark:border-blue-500/50 dark:bg-blue-950/30"
                        : "border-slate-200/80 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/40 dark:hover:border-slate-700"
                    }`}
                  >
                    <button
                      type="button"
                      disabled={isLive}
                      onClick={() => onSelectVoice(voice.name)}
                      className="min-w-0 flex-1 text-left disabled:cursor-not-allowed"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {voice.name}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {voice.register}
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onPreviewVoice(voice.name)}
                      title={`Preview ${voice.name}`}
                      aria-label={`Preview ${voice.name}`}
                      className="ml-2 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    >
                      {isPreviewing ? (
                        <Square className="h-3 w-3 fill-current text-blue-600 dark:text-blue-400" />
                      ) : (
                        <Play className="h-3 w-3 fill-current" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Persona & System Instructions */}
        <div className="px-5 py-4">
          <label
            htmlFor="persona-select"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Persona Preset
          </label>
          <select
            id="persona-select"
            value={personaId}
            disabled={isLive}
            onChange={(e) => onSelectPersona(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            {PERSONA_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
            <option value="custom">Custom Instructions</option>
          </select>

          <label
            htmlFor="system-instructions"
            className="mt-3 block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            System Instructions
          </label>
          {mode === "translate" ? (
            <p className="mt-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
              Live Interpreter runs as a direct speech-to-speech pipeline and
              does not use custom system instructions.
            </p>
          ) : (
            <textarea
              id="system-instructions"
              rows={4}
              value={systemInstruction}
              disabled={isLive}
              onChange={(e) => onChangeSystemInstruction(e.target.value)}
              placeholder="Describe how the assistant should speak and behave..."
              className="mt-1.5 w-full resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:focus:bg-slate-900"
            />
          )}
        </div>

        {/* Audio & Playback Options */}
        <div className="px-5 py-4 space-y-3">
          <div>
            <label
              htmlFor="mic-device-select"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Microphone Input
            </label>
            <select
              id="mic-device-select"
              value={selectedDeviceId}
              disabled={isLive}
              onChange={(e) => onSelectAudioDevice(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-blue-500 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="default">System Default Microphone</option>
              {audioDevices
                .filter((d) => d.deviceId && d.deviceId !== "default")
                .map((device, index) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.label || `Microphone ${index + 1}`}
                  </option>
                ))}
            </select>
          </div>

          <div className="flex items-center justify-between pt-1">
            <div className="flex items-center gap-2">
              <Volume2 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
              <span className="text-xs text-slate-700 dark:text-slate-300">
                Speak text-chat replies
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={speakTextReplies}
              onClick={() => onToggleSpeakTextReplies(!speakTextReplies)}
              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                speakTextReplies
                  ? "bg-blue-600"
                  : "bg-slate-300 dark:bg-slate-700"
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  speakTextReplies ? "translate-x-4" : "translate-x-0"
                }`}
              />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
