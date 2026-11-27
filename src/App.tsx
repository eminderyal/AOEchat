import { useCallback, useEffect, useRef, useState } from "react";
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { Menu, Phone, PhoneOff, SlidersHorizontal, X } from "lucide-react";
import { AcousticStage } from "./components/AcousticStage";
import { InspectorPanel } from "./components/InspectorPanel";
import { Sidebar, type StudioView } from "./components/Sidebar";
import { TranscriptFeed } from "./components/TranscriptFeed";
import { VoiceDirectory } from "./components/VoiceDirectory";
import {
  PERSONA_PRESETS,
  STUDIO_VOICES,
  TRANSLATION_LANGUAGES,
} from "./data/presets";
import {
  base64Pcm16ToFloat32,
  downsampleTo16kHz,
  float32ToBase64Pcm16,
  formatDuration,
} from "./lib/audio";
import { auth, googleProvider } from "./lib/firebase";
import {
  addCloudTurn,
  createCloudSession,
  deleteCloudSession,
  ensureUserProfile,
  subscribeToSessionTurns,
  subscribeToUserSessions,
  updateCloudSessionConfig,
  updateCloudSessionMetrics,
  updateUserPreferences,
} from "./lib/firestoreSessions";
import type {
  ConversationMode,
  LiveConnectionState,
  MicCaptureMode,
  ThinkingDepth,
  TranscriptTurn,
  VoiceName,
  VoiceSessionRecord,
} from "./types/voice";

const STORAGE_KEY = "cadence_voice_sessions_v1";
const THEME_STORAGE_KEY = "cadence_studio_theme_v1";

function createDefaultSession(index = 1): VoiceSessionRecord {
  const preset = PERSONA_PRESETS[0];
  const now = Date.now();
  return {
    id: `session_${now}_${Math.random().toString(36).slice(2, 7)}`,
    title: index === 1 ? "Voice Session 1" : `Voice Session ${index}`,
    personaId: preset.id,
    personaName: preset.name,
    voiceName: preset.recommendedVoice,
    mode: preset.recommendedMode,
    targetLanguageCode: "es",
    thinkingDepth: "MEDIUM",
    systemInstruction: preset.systemInstruction,
    createdAt: now,
    updatedAt: now,
    durationSeconds: 0,
    turns: [],
  };
}

function loadStoredSessions(): VoiceSessionRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // ignore corrupted localStorage
  }
  return [createDefaultSession(1)];
}

export default function App() {
  const [sessions, setSessions] = useState<VoiceSessionRecord[]>(() =>
    loadStoredSessions()
  );
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    const initial = loadStoredSessions();
    return initial[0].id;
  });
  const [activeView, setActiveView] = useState<StudioView>("studio");
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === "dark";
    } catch {
      return false;
    }
  });

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [fatalError, setFatalError] = useState<Error | null>(null);
  const [cloudTurns, setCloudTurns] = useState<TranscriptTurn[]>([]);
  const [turnAudioMap, setTurnAudioMap] = useState<Record<string, string>>({});

  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isMobileInspectorOpen, setIsMobileInspectorOpen] = useState(false);

  const [connectionState, setConnectionState] =
    useState<LiveConnectionState>("idle");
  const [isMuted, setIsMuted] = useState(false);
  const [micCaptureMode, setMicCaptureMode] = useState<MicCaptureMode>("open");
  const [isPushToTalkActive, setIsPushToTalkActive] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [interimUserText, setInterimUserText] = useState("");
  const [interimAssistantText, setInterimAssistantText] = useState("");
  const [isSendingText, setIsSendingText] = useState(false);
  const [previewingVoice, setPreviewingVoice] = useState<VoiceName | null>(
    null
  );
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("default");
  const [speakTextReplies, setSpeakTextReplies] = useState(true);

  if (fatalError) {
    throw fatalError;
  }

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) ?? sessions[0];

  const displayedTurns = user
    ? cloudTurns.map((t) => ({
        ...t,
        audioBase64: turnAudioMap[t.id] ?? t.audioBase64,
      }))
    : activeSession.turns;

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
  }, [isDark]);

  // Persist local sessions when signed out
  useEffect(() => {
    if (user) return;
    try {
      const compact = sessions.map((session) => ({
        ...session,
        turns: session.turns.map(({ audioBase64: _audio, ...rest }) => rest),
      }));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // ignore storage quota errors
    }
  }, [sessions, user]);

  // Firebase Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  // Refs for auth and current state inside callbacks
  const userRef = useRef<User | null>(user);
  userRef.current = user;

  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;

  const activeSessionRef = useRef(activeSession);
  activeSessionRef.current = activeSession;

  const cloudSeededUidRef = useRef<string | null>(null);

  // Initialize user profile and subscribe to cloud sessions when authenticated
  useEffect(() => {
    if (!authReady || !user) {
      cloudSeededUidRef.current = null;
      return;
    }

    let unsubSessions: (() => void) | undefined;

    const initCloud = async () => {
      try {
        await ensureUserProfile(
          user.uid,
          user.displayName,
          activeSessionRef.current.voiceName,
          speakTextReplies
        );
      } catch (err) {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
        return;
      }

      try {
        unsubSessions = subscribeToUserSessions(user.uid, (remoteSessions) => {
          if (remoteSessions.length === 0) {
            if (cloudSeededUidRef.current !== user.uid) {
              cloudSeededUidRef.current = user.uid;
              const seed = activeSessionRef.current || createDefaultSession(1);
              void (async () => {
                try {
                  await createCloudSession(user.uid, seed);
                  for (const turn of seed.turns) {
                    await addCloudTurn(user.uid, seed.id, turn);
                  }
                } catch (err) {
                  setFatalError(
                    err instanceof Error ? err : new Error(String(err))
                  );
                }
              })();
            }
            return;
          }

          setSessions((prev) => {
            const turnLookup = new Map(prev.map((s) => [s.id, s.turns]));
            return remoteSessions.map((rs) => ({
              ...rs,
              turns: turnLookup.get(rs.id) ?? [],
            }));
          });

          setActiveSessionId((prevId) => {
            if (remoteSessions.some((s) => s.id === prevId)) {
              return prevId;
            }
            return remoteSessions[0].id;
          });
        });
      } catch (err) {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      }
    };

    void initCloud();

    return () => {
      if (unsubSessions) {
        unsubSessions();
      }
    };
  }, [authReady, user]); // eslint-disable-line react-hooks/exhaustive-deps

  // Subscribe to active session turns when authenticated
  useEffect(() => {
    if (!authReady || !user || !activeSession.id) {
      setCloudTurns([]);
      return;
    }

    let unsubTurns: (() => void) | undefined;
    try {
      unsubTurns = subscribeToSessionTurns(
        user.uid,
        activeSession.id,
        (turns) => {
          setCloudTurns(turns);
        }
      );
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }

    return () => {
      if (unsubTurns) {
        unsubTurns();
      }
    };
  }, [authReady, user, activeSession.id]);

  // Enumerate microphones
  const refreshAudioDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setAudioDevices(devices.filter((d) => d.kind === "audioinput"));
    } catch {
      // ignore enumeration failure
    }
  }, []);

  useEffect(() => {
    refreshAudioDevices();
  }, [refreshAudioDevices]);

  // Mutable refs for WebSocket & Web Audio callbacks
  const wsRef = useRef<WebSocket | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const inputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputGainRef = useRef<GainNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;

  const micCaptureModeRef = useRef(micCaptureMode);
  micCaptureModeRef.current = micCaptureMode;

  const isPushToTalkRef = useRef(isPushToTalkActive);
  isPushToTalkRef.current = isPushToTalkActive;

  const connectionStateRef = useRef(connectionState);
  connectionStateRef.current = connectionState;

  const activeSessionIdRef = useRef(activeSession.id);
  activeSessionIdRef.current = activeSession.id;

  const activeModeRef = useRef(activeSession.mode);
  activeModeRef.current = activeSession.mode;

  const cloudTurnsRef = useRef(cloudTurns);
  cloudTurnsRef.current = cloudTurns;

  const interimUserRef = useRef("");
  const interimAssistantRef = useRef("");
  const speakingTimerRef = useRef<number | null>(null);

  const isLive =
    connectionState === "listening" ||
    connectionState === "speaking" ||
    connectionState === "thinking";

  const updateSessionLocal = useCallback(
    (
      sessionId: string,
      updater: (prev: VoiceSessionRecord) => VoiceSessionRecord
    ) => {
      setSessions((prev) =>
        prev.map((item) => (item.id === sessionId ? updater(item) : item))
      );
    },
    []
  );

  // Debounced config sync to Firestore when editing settings while signed in
  const configSyncTimerRef = useRef<number | null>(null);
  const syncConfigToCloud = useCallback((updated: VoiceSessionRecord) => {
    const currentUser = userRef.current;
    if (!currentUser) return;
    if (configSyncTimerRef.current !== null) {
      window.clearTimeout(configSyncTimerRef.current);
    }
    configSyncTimerRef.current = window.setTimeout(() => {
      void updateCloudSessionConfig(currentUser.uid, updated).catch((err) => {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      });
    }, 350);
  }, []);

  const updateSessionConfig = useCallback(
    (
      sessionId: string,
      updater: (prev: VoiceSessionRecord) => VoiceSessionRecord
    ) => {
      setSessions((prev) =>
        prev.map((item) => {
          if (item.id !== sessionId) return item;
          const next = updater(item);
          syncConfigToCloud(next);
          return next;
        })
      );
    },
    [syncConfigToCloud]
  );

  const appendTurn = useCallback(
    (
      sessionId: string,
      role: "user" | "assistant",
      text: string,
      audioBase64?: string
    ) => {
      const cleaned = text.trim();
      if (!cleaned) return;
      const newTurn: TranscriptTurn = {
        id: `turn_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        role,
        text: cleaned,
        timestamp: Date.now(),
        audioBase64,
        isFinal: true,
        modeUsed: activeModeRef.current,
      };

      if (audioBase64) {
        setTurnAudioMap((prev) => ({ ...prev, [newTurn.id]: audioBase64 }));
      }

      const targetSession =
        sessionsRef.current.find((s) => s.id === sessionId) ??
        activeSessionRef.current;
      const existingCount = userRef.current
        ? cloudTurnsRef.current.length
        : targetSession.turns.length;

      const shouldAutoTitle =
        existingCount === 0 &&
        role === "user" &&
        targetSession.title.startsWith("Voice Session");
      const nextTitle = shouldAutoTitle
        ? cleaned.slice(0, 36) + (cleaned.length > 36 ? "..." : "")
        : targetSession.title;

      updateSessionLocal(sessionId, (prev) => ({
        ...prev,
        title: nextTitle,
        updatedAt: Date.now(),
        turns: [...prev.turns, newTurn],
      }));

      const currentUser = userRef.current;
      if (currentUser) {
        void (async () => {
          try {
            await addCloudTurn(currentUser.uid, sessionId, newTurn);
            await updateCloudSessionMetrics(
              currentUser.uid,
              sessionId,
              nextTitle,
              targetSession.durationSeconds,
              existingCount + 1
            );
          } catch (err) {
            setFatalError(err instanceof Error ? err : new Error(String(err)));
          }
        })();
      }
    },
    [updateSessionLocal]
  );

  const flushInterims = useCallback(
    (target: "user" | "assistant" | "both") => {
      const sid = activeSessionIdRef.current;
      if (
        (target === "user" || target === "both") &&
        interimUserRef.current.trim()
      ) {
        appendTurn(sid, "user", interimUserRef.current);
        interimUserRef.current = "";
        setInterimUserText("");
      }
      if (
        (target === "assistant" || target === "both") &&
        interimAssistantRef.current.trim()
      ) {
        appendTurn(sid, "assistant", interimAssistantRef.current);
        interimAssistantRef.current = "";
        setInterimAssistantText("");
      }
    },
    [appendTurn]
  );

  const clearAudioPlaybackQueue = useCallback(() => {
    for (const source of activeSourcesRef.current) {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // ignore already stopped sources
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
  }, []);

  const stopCallResources = useCallback(() => {
    if (speakingTimerRef.current !== null) {
      window.clearTimeout(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }

    clearAudioPlaybackQueue();

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
        processorRef.current.onaudioprocess = null;
      } catch {
        // ignore
      }
      processorRef.current = null;
    }

    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }

    if (inputAudioCtxRef.current) {
      inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }

    if (outputAudioCtxRef.current) {
      outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
    }

    inputAnalyserRef.current = null;
    outputAnalyserRef.current = null;
    outputGainRef.current = null;

    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: "stop" }));
        }
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
  }, [clearAudioPlaybackQueue]);

  const flushCloudDuration = useCallback(() => {
    const currentUser = userRef.current;
    const currentSession = activeSessionRef.current;
    if (!currentUser || !currentSession) return;
    void updateCloudSessionMetrics(
      currentUser.uid,
      currentSession.id,
      currentSession.title,
      currentSession.durationSeconds,
      cloudTurnsRef.current.length
    ).catch(() => {});
  }, []);

  const stopCall = useCallback(() => {
    flushInterims("both");
    stopCallResources();
    flushCloudDuration();
    setConnectionState("idle");
    setIsMuted(false);
    setIsPushToTalkActive(false);
  }, [flushCloudDuration, flushInterims, stopCallResources]);

  useEffect(() => {
    return () => {
      stopCallResources();
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
    };
  }, [stopCallResources]);

  // Call duration timer
  useEffect(() => {
    if (!isLive) return;
    const interval = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
      updateSessionLocal(activeSessionIdRef.current, (session) => ({
        ...session,
        durationSeconds: session.durationSeconds + 1,
      }));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isLive, updateSessionLocal]);

  // Spacebar push-to-talk keyboard shortcut
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      if (micCaptureModeRef.current !== "push") return;
      if (
        connectionStateRef.current !== "listening" &&
        connectionStateRef.current !== "speaking" &&
        connectionStateRef.current !== "thinking"
      ) {
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      e.preventDefault();
      setIsPushToTalkActive(true);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      if (micCaptureModeRef.current !== "push") return;
      setIsPushToTalkActive(false);
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, []);

  const schedulePcm24kChunk = useCallback((base64Audio: string) => {
    const ctx = outputAudioCtxRef.current;
    const gainNode = outputGainRef.current;
    if (!ctx || !gainNode) return;

    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const samples = base64Pcm16ToFloat32(base64Audio);
    if (samples.length === 0) return;

    const audioBuffer = ctx.createBuffer(1, samples.length, 24000);
    audioBuffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(gainNode);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.015, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + audioBuffer.duration;

    activeSourcesRef.current.add(source);
    if (connectionStateRef.current !== "thinking") {
      setConnectionState("speaking");
    }

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (
        activeSourcesRef.current.size === 0 &&
        connectionStateRef.current === "speaking"
      ) {
        if (speakingTimerRef.current !== null) {
          window.clearTimeout(speakingTimerRef.current);
        }
        speakingTimerRef.current = window.setTimeout(() => {
          if (
            activeSourcesRef.current.size === 0 &&
            connectionStateRef.current === "speaking"
          ) {
            setConnectionState("listening");
          }
        }, 180);
      }
    };
  }, []);

  const startCall = useCallback(async () => {
    if (
      connectionStateRef.current !== "idle" &&
      connectionStateRef.current !== "error"
    ) {
      return;
    }

    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      setPreviewingVoice(null);
    }

    setErrorMessage(null);
    setElapsedSeconds(0);
    setConnectionState("connecting");

    try {
      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      };
      if (selectedDeviceId && selectedDeviceId !== "default") {
        audioConstraints.deviceId = { exact: selectedDeviceId };
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
      });
      mediaStreamRef.current = stream;
      refreshAudioDevices();

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      inputAudioCtxRef.current = inputCtx;
      if (inputCtx.state === "suspended") {
        await inputCtx.resume();
      }

      const outputCtx = new AudioContext({ sampleRate: 24000 });
      outputAudioCtxRef.current = outputCtx;
      if (outputCtx.state === "suspended") {
        await outputCtx.resume();
      }

      const outputAnalyser = outputCtx.createAnalyser();
      outputAnalyser.fftSize = 256;
      outputAnalyser.smoothingTimeConstant = 0.72;
      outputAnalyserRef.current = outputAnalyser;

      const outputGain = outputCtx.createGain();
      outputGain.gain.value = 1;
      outputGain.connect(outputAnalyser);
      outputAnalyser.connect(outputCtx.destination);
      outputGainRef.current = outputGain;

      const sourceNode = inputCtx.createMediaStreamSource(stream);
      const inputAnalyser = inputCtx.createAnalyser();
      inputAnalyser.fftSize = 256;
      inputAnalyser.smoothingTimeConstant = 0.72;
      inputAnalyserRef.current = inputAnalyser;

      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;

      sourceNode.connect(inputAnalyser);
      inputAnalyser.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);

      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${protocol}//${window.location.host}/live`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: "start",
            config: {
              mode: activeSession.mode,
              voiceName: activeSession.voiceName,
              systemInstruction: activeSession.systemInstruction,
              thinkingDepth: activeSession.thinkingDepth,
              targetLanguageCode: activeSession.targetLanguageCode,
            },
          })
        );
      };

      processor.onaudioprocess = (event) => {
        if (
          !wsRef.current ||
          wsRef.current.readyState !== WebSocket.OPEN ||
          isMutedRef.current
        ) {
          return;
        }
        if (
          connectionStateRef.current !== "listening" &&
          connectionStateRef.current !== "speaking" &&
          connectionStateRef.current !== "thinking"
        ) {
          return;
        }
        if (micCaptureModeRef.current === "push" && !isPushToTalkRef.current) {
          return;
        }

        const rawSamples = event.inputBuffer.getChannelData(0);
        const resampled = downsampleTo16kHz(rawSamples, inputCtx.sampleRate);
        const base64Pcm = float32ToBase64Pcm16(resampled);
        wsRef.current.send(
          JSON.stringify({ type: "audio", data: base64Pcm })
        );
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data as string) as {
            type?: string;
            data?: string;
            text?: string;
            message?: string;
            reason?: string;
            status?: string;
          };

          if (payload.type === "ready") {
            setConnectionState("listening");
            return;
          }

          if (payload.type === "audio" && payload.data) {
            schedulePcm24kChunk(payload.data);
            return;
          }

          if (payload.type === "inputTranscript" && payload.text) {
            if (interimAssistantRef.current.trim()) {
              flushInterims("assistant");
            }
            interimUserRef.current += payload.text;
            setInterimUserText(interimUserRef.current);
            return;
          }

          if (payload.type === "outputTranscript" && payload.text) {
            if (interimUserRef.current.trim()) {
              flushInterims("user");
            }
            interimAssistantRef.current += payload.text;
            setInterimAssistantText(interimAssistantRef.current);
            return;
          }

          if (payload.type === "interrupted") {
            clearAudioPlaybackQueue();
            flushInterims("assistant");
            setConnectionState("listening");
            return;
          }

          if (payload.type === "turnComplete") {
            flushInterims("both");
            if (
              activeSourcesRef.current.size === 0 &&
              connectionStateRef.current !== "thinking"
            ) {
              setConnectionState("listening");
            }
            return;
          }

          if (payload.type === "interactionStatus") {
            if (payload.status === "IN_PROGRESS") {
              setConnectionState("thinking");
            } else if (payload.status === "IDLE") {
              setConnectionState(
                activeSourcesRef.current.size > 0 ? "speaking" : "listening"
              );
            }
            return;
          }

          if (payload.type === "error") {
            setErrorMessage(
              payload.message || "Live voice session encountered an error."
            );
            flushInterims("both");
            stopCallResources();
            flushCloudDuration();
            setConnectionState("error");
            return;
          }

          if (payload.type === "closed") {
            flushInterims("both");
            stopCallResources();
            flushCloudDuration();
            setConnectionState("idle");
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        setErrorMessage("WebSocket audio connection failed. Please try again.");
        stopCallResources();
        flushCloudDuration();
        setConnectionState("error");
      };

      ws.onclose = () => {
        if (
          connectionStateRef.current !== "idle" &&
          connectionStateRef.current !== "error"
        ) {
          flushInterims("both");
          stopCallResources();
          flushCloudDuration();
          setConnectionState("idle");
        }
      };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Could not access your microphone. Please allow microphone permissions.";
      setErrorMessage(msg);
      stopCallResources();
      setConnectionState("error");
    }
  }, [
    activeSession.mode,
    activeSession.systemInstruction,
    activeSession.targetLanguageCode,
    activeSession.thinkingDepth,
    activeSession.voiceName,
    clearAudioPlaybackQueue,
    flushCloudDuration,
    flushInterims,
    refreshAudioDevices,
    schedulePcm24kChunk,
    selectedDeviceId,
    stopCallResources,
  ]);

  const handlePreviewVoice = useCallback(
    async (voice: VoiceName, customText?: string) => {
      if (previewingVoice === voice && previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
        setPreviewingVoice(null);
        return;
      }

      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }

      setPreviewingVoice(voice);
      setErrorMessage(null);

      try {
        const profile = STUDIO_VOICES.find((v) => v.name === voice);
        const sampleText =
          customText && customText.trim()
            ? customText.trim()
            : profile?.sampleLine ||
              `Hello, this is ${voice} speaking from Cadence Voice Studio.`;

        const res = await fetch("/api/tts/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            voiceName: voice,
            sampleText,
            style: profile?.styleHint,
          }),
        });

        const data = (await res.json()) as {
          audioBase64?: string;
          error?: string;
        };

        if (!res.ok || !data.audioBase64) {
          throw new Error(data.error || "Unable to preview voice.");
        }

        const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
        previewAudioRef.current = audio;
        audio.onended = () => {
          setPreviewingVoice(null);
          previewAudioRef.current = null;
        };
        audio.onerror = () => {
          setPreviewingVoice(null);
          previewAudioRef.current = null;
        };
        await audio.play();
      } catch (err) {
        setPreviewingVoice(null);
        setErrorMessage(
          err instanceof Error ? err.message : "Voice preview failed."
        );
      }
    },
    [previewingVoice]
  );

  const handlePlayTurnAudio = useCallback((audioBase64: string) => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
    }
    const audio = new Audio(`data:audio/wav;base64,${audioBase64}`);
    previewAudioRef.current = audio;
    audio.play().catch(() => {});
  }, []);

  const handleSendText = useCallback(
    async (text: string) => {
      setErrorMessage(null);
      if (isLive && wsRef.current?.readyState === WebSocket.OPEN) {
        appendTurn(activeSession.id, "user", text);
        wsRef.current.send(JSON.stringify({ type: "text", text }));
        return;
      }

      setIsSendingText(true);
      const historySnapshot = displayedTurns.map((t) => ({
        role: t.role,
        text: t.text,
      }));
      appendTurn(activeSession.id, "user", text);

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: text,
            history: historySnapshot,
            systemInstruction: activeSession.systemInstruction,
            voiceName: activeSession.voiceName,
            includeAudio: speakTextReplies,
          }),
        });
        const data = (await res.json()) as {
          text?: string;
          audioBase64?: string;
          error?: string;
        };
        if (!res.ok || !data.text) {
          throw new Error(data.error || "Failed to generate reply.");
        }
        appendTurn(activeSession.id, "assistant", data.text, data.audioBase64);
        if (data.audioBase64 && speakTextReplies) {
          handlePlayTurnAudio(data.audioBase64);
        }
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : "Unable to send message."
        );
      } finally {
        setIsSendingText(false);
      }
    },
    [
      activeSession.id,
      activeSession.systemInstruction,
      activeSession.voiceName,
      appendTurn,
      displayedTurns,
      handlePlayTurnAudio,
      isLive,
      speakTextReplies,
    ]
  );

  const handleCreateSession = useCallback(() => {
    if (isLive || connectionState === "connecting") {
      stopCall();
    }
    const next = createDefaultSession(sessions.length + 1);
    setSessions((prev) => [next, ...prev]);
    setActiveSessionId(next.id);
    setElapsedSeconds(0);
    setErrorMessage(null);

    if (userRef.current) {
      void createCloudSession(userRef.current.uid, next).catch((err) => {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      });
    }
  }, [connectionState, isLive, sessions.length, stopCall]);

  const handleSelectSession = useCallback(
    (id: string) => {
      if (id === activeSessionId) return;
      if (isLive || connectionState === "connecting") {
        stopCall();
      }
      setActiveSessionId(id);
      setElapsedSeconds(0);
      setErrorMessage(null);
    },
    [activeSessionId, connectionState, isLive, stopCall]
  );

  const handleDeleteSession = useCallback(
    (id: string) => {
      if (sessions.length <= 1) return;
      if (
        id === activeSessionId &&
        (isLive || connectionState === "connecting")
      ) {
        stopCall();
      }
      setSessions((prev) => {
        const remaining = prev.filter((s) => s.id !== id);
        if (id === activeSessionId && remaining.length > 0) {
          setActiveSessionId(remaining[0].id);
        }
        return remaining;
      });

      if (userRef.current) {
        void deleteCloudSession(userRef.current.uid, id).catch((err) => {
          setFatalError(err instanceof Error ? err : new Error(String(err)));
        });
      }
    },
    [activeSessionId, connectionState, isLive, sessions.length, stopCall]
  );

  const handleSelectPersona = useCallback(
    (personaId: string) => {
      if (personaId === "custom") {
        updateSessionConfig(activeSession.id, (prev) => ({
          ...prev,
          personaId: "custom",
          personaName: "Custom Persona",
        }));
        return;
      }
      const preset = PERSONA_PRESETS.find((p) => p.id === personaId);
      if (!preset) return;
      updateSessionConfig(activeSession.id, (prev) => ({
        ...prev,
        personaId: preset.id,
        personaName: preset.name,
        mode: preset.recommendedMode,
        voiceName: preset.recommendedVoice,
        systemInstruction: preset.systemInstruction,
      }));
    },
    [activeSession.id, updateSessionConfig]
  );

  const handleExportTranscript = useCallback(() => {
    const lines = [
      `# ${activeSession.title}`,
      `Persona: ${activeSession.personaName} · Voice: ${activeSession.voiceName} · Duration: ${formatDuration(activeSession.durationSeconds)}`,
      "",
      ...displayedTurns.map(
        (turn) =>
          `**${turn.role === "user" ? "You" : activeSession.voiceName}**: ${turn.text}\n`
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${activeSession.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [activeSession, displayedTurns]);

  const handleSignIn = useCallback(async () => {
    setIsSigningIn(true);
    setErrorMessage(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Google sign-in failed."
      );
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    if (isLive || connectionState === "connecting") {
      stopCall();
    }
    try {
      await signOut(auth);
      const local = loadStoredSessions();
      setSessions(local);
      setActiveSessionId(local[0].id);
      setCloudTurns([]);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to sign out."
      );
    }
  }, [connectionState, isLive, stopCall]);

  const handleToggleSpeakTextReplies = useCallback(
    (enabled: boolean) => {
      setSpeakTextReplies(enabled);
      if (userRef.current) {
        void updateUserPreferences(
          userRef.current.uid,
          activeSessionRef.current.voiceName,
          enabled
        ).catch(() => {});
      }
    },
    []
  );

  const targetLangName = TRANSLATION_LANGUAGES.find(
    (l) => l.code === activeSession.targetLanguageCode
  )?.name;

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-50 text-slate-900 dark:bg-[#0B1120] dark:text-slate-100">
      <Sidebar
        sessions={sessions}
        activeSessionId={activeSession.id}
        activeView={activeView}
        isDark={isDark}
        isOpenMobile={isMobileSidebarOpen}
        user={user}
        authReady={authReady}
        isSigningIn={isSigningIn}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        onSelectView={setActiveView}
        onSelectSession={handleSelectSession}
        onCreateSession={handleCreateSession}
        onDeleteSession={handleDeleteSession}
        onToggleTheme={() => setIsDark((prev) => !prev)}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 lg:px-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              aria-label="Open navigation"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 lg:hidden dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="font-medium text-slate-500 whitespace-nowrap dark:text-slate-400">
                {activeView === "studio" ? "Voice Studio" : "Voice Library"}
              </span>
              {activeView === "studio" && (
                <>
                  <span
                    className="text-slate-300 dark:text-slate-700"
                    aria-hidden="true"
                  >
                    /
                  </span>
                  <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                    {activeSession.title}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {activeView === "studio" && (
              <button
                type="button"
                onClick={() => setIsMobileInspectorOpen(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 hover:bg-slate-50 xl:hidden dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Configure</span>
              </button>
            )}

            {activeView === "voices" ? (
              <button
                type="button"
                onClick={() => setActiveView("studio")}
                className="inline-flex min-h-[38px] items-center rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-blue-700"
              >
                Open Studio
              </button>
            ) : isLive || connectionState === "connecting" ? (
              <button
                type="button"
                onClick={stopCall}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-red-600 px-4 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-red-700"
              >
                <PhoneOff className="h-3.5 w-3.5" />
                <span>End Call</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={startCall}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-blue-700"
              >
                <Phone className="h-3.5 w-3.5" />
                <span>Start Voice Call</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Workspace */}
        {activeView === "voices" ? (
          <VoiceDirectory
            selectedVoice={activeSession.voiceName}
            previewingVoice={previewingVoice}
            onPreviewVoice={handlePreviewVoice}
            onSelectVoiceAndUse={(voice) => {
              updateSessionConfig(activeSession.id, (prev) => ({
                ...prev,
                voiceName: voice,
              }));
              setActiveView("studio");
            }}
          />
        ) : (
          <div className="flex min-h-0 flex-1">
            <main className="flex min-w-0 flex-1 flex-col">
              <AcousticStage
                connectionState={connectionState}
                isMuted={isMuted}
                micCaptureMode={micCaptureMode}
                isPushToTalkActive={isPushToTalkActive}
                elapsedSeconds={elapsedSeconds}
                voiceName={activeSession.voiceName}
                personaName={activeSession.personaName}
                mode={activeSession.mode}
                targetLanguageName={targetLangName}
                errorMessage={errorMessage}
                inputAnalyserRef={inputAnalyserRef}
                outputAnalyserRef={outputAnalyserRef}
                isDark={isDark}
                onStartCall={startCall}
                onStopCall={stopCall}
                onToggleMute={() => setIsMuted((prev) => !prev)}
                onChangeMicCaptureMode={(nextMode) => {
                  setMicCaptureMode(nextMode);
                  setIsPushToTalkActive(false);
                }}
                onPushToTalkChange={setIsPushToTalkActive}
                onDismissError={() => setErrorMessage(null)}
              />

              <TranscriptFeed
                turns={displayedTurns}
                interimUserText={interimUserText}
                interimAssistantText={interimAssistantText}
                voiceName={activeSession.voiceName}
                mode={activeSession.mode}
                connectionState={connectionState}
                isSendingText={isSendingText}
                onSendText={handleSendText}
                onStartCall={startCall}
                onExportTranscript={handleExportTranscript}
                onPlayTurnAudio={handlePlayTurnAudio}
              />
            </main>

            <div className="hidden h-full w-[320px] shrink-0 xl:block">
              <InspectorPanel
                voiceName={activeSession.voiceName}
                mode={activeSession.mode}
                thinkingDepth={activeSession.thinkingDepth}
                targetLanguageCode={activeSession.targetLanguageCode}
                personaId={activeSession.personaId}
                systemInstruction={activeSession.systemInstruction}
                isLive={isLive || connectionState === "connecting"}
                previewingVoice={previewingVoice}
                audioDevices={audioDevices}
                selectedDeviceId={selectedDeviceId}
                speakTextReplies={speakTextReplies}
                onSelectVoice={(voice) => {
                  updateSessionConfig(activeSession.id, (prev) => ({
                    ...prev,
                    voiceName: voice,
                  }));
                  if (userRef.current) {
                    void updateUserPreferences(
                      userRef.current.uid,
                      voice,
                      speakTextReplies
                    ).catch(() => {});
                  }
                }}
                onPreviewVoice={handlePreviewVoice}
                onSelectMode={(mode: ConversationMode) =>
                  updateSessionConfig(activeSession.id, (prev) => ({
                    ...prev,
                    mode,
                  }))
                }
                onSelectThinkingDepth={(thinkingDepth: ThinkingDepth) =>
                  updateSessionConfig(activeSession.id, (prev) => ({
                    ...prev,
                    thinkingDepth,
                  }))
                }
                onSelectTargetLanguage={(targetLanguageCode) =>
                  updateSessionConfig(activeSession.id, (prev) => ({
                    ...prev,
                    targetLanguageCode,
                  }))
                }
                onSelectPersona={handleSelectPersona}
                onChangeSystemInstruction={(systemInstruction) =>
                  updateSessionConfig(activeSession.id, (prev) => ({
                    ...prev,
                    personaId: "custom",
                    personaName: "Custom Persona",
                    systemInstruction,
                  }))
                }
                onSelectAudioDevice={setSelectedDeviceId}
                onToggleSpeakTextReplies={handleToggleSpeakTextReplies}
              />
            </div>

            {isMobileInspectorOpen && (
              <div className="fixed inset-0 z-40 flex justify-end xl:hidden">
                <div
                  className="fixed inset-0 bg-slate-950/40"
                  onClick={() => setIsMobileInspectorOpen(false)}
                  aria-hidden="true"
                />
                <div className="relative z-50 flex h-full w-[320px] max-w-full flex-col bg-white dark:bg-slate-900">
                  <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                    <span className="font-display text-sm font-semibold">
                      Session Settings
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsMobileInspectorOpen(false)}
                      aria-label="Close settings"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="min-h-0 flex-1">
                    <InspectorPanel
                      voiceName={activeSession.voiceName}
                      mode={activeSession.mode}
                      thinkingDepth={activeSession.thinkingDepth}
                      targetLanguageCode={activeSession.targetLanguageCode}
                      personaId={activeSession.personaId}
                      systemInstruction={activeSession.systemInstruction}
                      isLive={isLive || connectionState === "connecting"}
                      previewingVoice={previewingVoice}
                      audioDevices={audioDevices}
                      selectedDeviceId={selectedDeviceId}
                      speakTextReplies={speakTextReplies}
                      onSelectVoice={(voice) => {
                        updateSessionConfig(activeSession.id, (prev) => ({
                          ...prev,
                          voiceName: voice,
                        }));
                        if (userRef.current) {
                          void updateUserPreferences(
                            userRef.current.uid,
                            voice,
                            speakTextReplies
                          ).catch(() => {});
                        }
                      }}
                      onPreviewVoice={handlePreviewVoice}
                      onSelectMode={(mode: ConversationMode) =>
                        updateSessionConfig(activeSession.id, (prev) => ({
                          ...prev,
                          mode,
                        }))
                      }
                      onSelectThinkingDepth={(thinkingDepth: ThinkingDepth) =>
                        updateSessionConfig(activeSession.id, (prev) => ({
                          ...prev,
                          thinkingDepth,
                        }))
                      }
                      onSelectTargetLanguage={(targetLanguageCode) =>
                        updateSessionConfig(activeSession.id, (prev) => ({
                          ...prev,
                          targetLanguageCode,
                        }))
                      }
                      onSelectPersona={handleSelectPersona}
                      onChangeSystemInstruction={(systemInstruction) =>
                        updateSessionConfig(activeSession.id, (prev) => ({
                          ...prev,
                          personaId: "custom",
                          personaName: "Custom Persona",
                          systemInstruction,
                        }))
                      }
                      onSelectAudioDevice={setSelectedDeviceId}
                      onToggleSpeakTextReplies={handleToggleSpeakTextReplies}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
