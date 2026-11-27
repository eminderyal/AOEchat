export type VoiceName = "Zephyr" | "Kore" | "Puck" | "Charon" | "Fenrir";

export type ConversationMode = "standard" | "thinking" | "translate";

export type ThinkingDepth = "LOW" | "MEDIUM" | "HIGH";

export type MicCaptureMode = "open" | "push";

export type LiveConnectionState =
  | "idle"
  | "connecting"
  | "listening"
  | "speaking"
  | "thinking"
  | "error";

export interface VoiceProfile {
  name: VoiceName;
  register: string;
  timbre: string;
  bestFor: string;
  sampleLine: string;
  styleHint: string;
}

export interface PersonaPreset {
  id: string;
  name: string;
  category: string;
  summary: string;
  recommendedMode: ConversationMode;
  recommendedVoice: VoiceName;
  systemInstruction: string;
}

export interface TranscriptTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: number;
  audioBase64?: string;
  isFinal: boolean;
  modeUsed?: ConversationMode;
}

export interface VoiceSessionRecord {
  id: string;
  title: string;
  personaId: string;
  personaName: string;
  voiceName: VoiceName;
  mode: ConversationMode;
  targetLanguageCode: string;
  thinkingDepth: ThinkingDepth;
  systemInstruction: string;
  createdAt: number;
  updatedAt: number;
  durationSeconds: number;
  turns: TranscriptTurn[];
}

export interface TranslationLanguage {
  code: string;
  name: string;
  nativeName: string;
}
