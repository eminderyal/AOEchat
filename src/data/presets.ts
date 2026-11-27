import type {
  PersonaPreset,
  TranslationLanguage,
  VoiceProfile,
} from "../types/voice";

export const STUDIO_VOICES: VoiceProfile[] = [
  {
    name: "Zephyr",
    register: "Mid-range · Warm",
    timbre: "Balanced, clear, conversational cadence with natural pacing.",
    bestFor: "Everyday voice dialogue, coaching, and general assistance",
    sampleLine:
      "Good morning. Whenever you are ready to talk through your ideas, just speak naturally and I will follow along.",
    styleHint: "Warm, natural, relaxed conversational pace",
  },
  {
    name: "Kore",
    register: "Alto · Composed",
    timbre: "Crisp articulation, calm authority, studio-grade diction.",
    bestFor: "Structured briefings, language practice, and editorial review",
    sampleLine:
      "Let us break the problem into three manageable parts and work through each step together clearly.",
    styleHint: "Clear, composed, articulate studio presenter",
  },
  {
    name: "Puck",
    register: "Tenor · Expressive",
    timbre: "Energetic, responsive inflection with agile phrasing.",
    bestFor: "Rapid brainstorming, creative sparring, and lively Q&A",
    sampleLine:
      "Wait, that actually opens up a really interesting angle. Want to test that premise right now?",
    styleHint: "Curious, upbeat, lively conversationalist",
  },
  {
    name: "Charon",
    register: "Baritone · Grounded",
    timbre: "Measured, resonant lower register with steady cadence.",
    bestFor: "Technical deep dives, executive prep, and calm reflection",
    sampleLine:
      "Take a moment to weigh the trade-offs. Once the core constraint is clear, the architecture follows.",
    styleHint: "Calm, grounded, measured baritone",
  },
  {
    name: "Fenrir",
    register: "Deep · Direct",
    timbre: "Focused, incisive delivery with minimal filler.",
    bestFor: "Mock interviews, debate practice, and high-focus drills",
    sampleLine:
      "Give me your thesis in thirty seconds, and then we will stress-test every assumption behind it.",
    styleHint: "Direct, focused, incisive",
  },
];

export const PERSONA_PRESETS: PersonaPreset[] = [
  {
    id: "conversational",
    name: "Conversational Partner",
    category: "General Dialogue",
    summary:
      "Natural spoken back-and-forth with concise turns built for real-time listening and interruption.",
    recommendedMode: "standard",
    recommendedVoice: "Zephyr",
    systemInstruction:
      "You are Cadence, a sharp, warm voice conversation partner. Speak naturally in short, clear spoken turns suitable for real-time audio dialogue. Avoid markdown lists, bullet symbols, or long monologues unless the user asks for depth. Ask thoughtful follow-up questions when helpful.",
  },
  {
    id: "language-tutor",
    name: "Language Tutor",
    category: "Practice & Fluency",
    summary:
      "Patient bilingual speaking practice that adapts to your pace and offers gentle phrasing corrections.",
    recommendedMode: "standard",
    recommendedVoice: "Kore",
    systemInstruction:
      "You are a patient, encouraging spoken language tutor. Converse naturally with the user in the language they choose or practice. Keep responses conversational, gently model more natural phrasing when they make mistakes, and check comprehension naturally without lecturing.",
  },
  {
    id: "executive-coach",
    name: "Interview & Pitch Coach",
    category: "Preparation",
    summary:
      "Simulated stakeholder Q&A and presentation rehearsal with direct, constructive spoken feedback.",
    recommendedMode: "standard",
    recommendedVoice: "Fenrir",
    systemInstruction:
      "You are an incisive executive communication and interview coach. Listen carefully to the user's pitch or answer, ask one probing follow-up question at a time, and offer crisp spoken feedback on clarity, pacing, and structure.",
  },
  {
    id: "deep-sparring",
    name: "Technical Sparring",
    category: "Extended Thinking",
    summary:
      "Deep architectural reasoning and multi-step trade-off analysis powered by Extended Thinking.",
    recommendedMode: "thinking",
    recommendedVoice: "Charon",
    systemInstruction:
      "You are a principal systems architect sparring with an engineer over voice. Reason carefully through system boundaries, failure modes, and trade-offs, then deliver clear, concise spoken guidance without reading out code syntax verbatim.",
  },
  {
    id: "live-interpreter",
    name: "Live Speech Interpreter",
    category: "Translation",
    summary:
      "Low-latency speech-to-speech translation that speaks your words in the selected target language.",
    recommendedMode: "translate",
    recommendedVoice: "Kore",
    systemInstruction: "",
  },
];

export const TRANSLATION_LANGUAGES: TranslationLanguage[] = [
  { code: "es", name: "Spanish", nativeName: "Español" },
  { code: "fr", name: "French", nativeName: "Français" },
  { code: "de", name: "German", nativeName: "Deutsch" },
  { code: "ja", name: "Japanese", nativeName: "日本語" },
  { code: "ko", name: "Korean", nativeName: "한국어" },
  { code: "zh", name: "Mandarin Chinese", nativeName: "中文" },
  { code: "pt", name: "Portuguese", nativeName: "Português" },
  { code: "it", name: "Italian", nativeName: "Italiano" },
  { code: "ar", name: "Arabic", nativeName: "العربية" },
  { code: "hi", name: "Hindi", nativeName: "हिन्दी" },
];
