import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import {
  ArrowLeft,
  Check,
  Copy,
  Lock,
  LogIn,
  LogOut,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Plus,
  Send,
  Trash2,
  Unlock,
  UserMinus,
  Users,
} from "lucide-react";
import {
  base64Pcm16ToFloat32,
  downsampleTo16kHz,
  float32ToBase64Pcm16,
  formatTimeShort,
} from "../lib/audio";
import {
  createChatRoom,
  deleteChatRoom,
  joinChatRoom,
  leaveChatRoom,
  removeGuestFromRoom,
  removeJoinedRoomRef,
  sanitizeRoomCode,
  sendRoomMessage,
  subscribeToRoom,
  subscribeToRoomGuests,
  subscribeToRoomMessages,
  toggleRoomLock,
  updateGuestMuteState,
} from "../lib/firestoreRooms";
import type {
  ChatRoom,
  JoinedRoomRef,
  RoomGuest,
  RoomMessage,
  RoomPresencePeer,
} from "../types/voice";

interface ChatRoomViewProps {
  user: User | null;
  authReady: boolean;
  isSigningIn: boolean;
  hostedRooms: ChatRoom[];
  joinedRefs: JoinedRoomRef[];
  activeRoomCode: string | null;
  onSelectRoomCode: (roomCode: string | null) => void;
  onActiveRoomChange: (room: ChatRoom | null) => void;
  initialRoomCode: string | null;
  onClearInitialRoomCode: () => void;
  onSignIn: () => void;
  onFatalError: (err: Error) => void;
}

export function ChatRoomView({
  user,
  authReady,
  isSigningIn,
  hostedRooms,
  joinedRefs,
  activeRoomCode,
  onSelectRoomCode,
  onActiveRoomChange,
  initialRoomCode,
  onClearInitialRoomCode,
  onSignIn,
  onFatalError,
}: ChatRoomViewProps) {
  const [activeRoom, setActiveRoom] = useState<ChatRoom | null>(null);
  const [guests, setGuests] = useState<RoomGuest[]>([]);
  const [guestsLoaded, setGuestsLoaded] = useState(false);
  const [messages, setMessages] = useState<RoomMessage[]>([]);

  const [newRoomName, setNewRoomName] = useState("");
  const [newRoomTopic, setNewRoomTopic] = useState("");
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [messageDraft, setMessageDraft] = useState("");
  const [roomError, setRoomError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isJoining, setIsJoining] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Live multi-user WebSocket voice state
  const [isVoiceJoined, setIsVoiceJoined] = useState(false);
  const [isVoiceMuted, setIsVoiceMuted] = useState(false);
  const [localMicLevel, setLocalMicLevel] = useState(0);
  const [livePeers, setLivePeers] = useState<RoomPresencePeer[]>([]);
  const [speakingUids, setSpeakingUids] = useState<Record<string, boolean>>({});

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const peerNextTimeRef = useRef<Map<string, number>>(new Map());
  const isVoiceMutedRef = useRef(isVoiceMuted);
  isVoiceMutedRef.current = isVoiceMuted;
  const isVoiceJoinedRef = useRef(isVoiceJoined);
  isVoiceJoinedRef.current = isVoiceJoined;
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const autoJoinedCodeRef = useRef<string | null>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  useEffect(() => {
    setConfirmDelete(false);
    setRoomError(null);
  }, [activeRoomCode]);

  // Handle incoming ?room=... invite link automatically once signed in
  useEffect(() => {
    if (!initialRoomCode) return;
    setJoinCodeInput(initialRoomCode);
    if (!authReady || !user) return;
    if (autoJoinedCodeRef.current === initialRoomCode) return;

    autoJoinedCodeRef.current = initialRoomCode;
    setIsJoining(true);
    setRoomError(null);

    void joinChatRoom(
      initialRoomCode,
      user.uid,
      user.displayName || user.email || "Guest"
    )
      .then((room) => {
        onSelectRoomCode(room.roomCode);
        onClearInitialRoomCode();
      })
      .catch((err) => {
        setRoomError(
          err instanceof Error ? err.message : "Could not join chat room."
        );
      })
      .finally(() => {
        setIsJoining(false);
      });
  }, [
    authReady,
    initialRoomCode,
    onClearInitialRoomCode,
    onSelectRoomCode,
    user,
  ]);

  // Subscribe to active room details, guests, and messages
  useEffect(() => {
    if (!authReady || !user || !activeRoomCode) {
      setActiveRoom(null);
      onActiveRoomChange(null);
      setGuests([]);
      setGuestsLoaded(false);
      setMessages([]);
      return;
    }

    let unsubRoom: (() => void) | undefined;
    let unsubGuests: (() => void) | undefined;
    let unsubMsgs: (() => void) | undefined;

    try {
      unsubRoom = subscribeToRoom(activeRoomCode, (room) => {
        setActiveRoom(room);
        onActiveRoomChange(room);
        if (!room) {
          void removeJoinedRoomRef(activeRoomCode, user.uid).catch(() => {});
          setRoomError("This room is no longer available.");
          onSelectRoomCode(null);
        }
      });
      unsubGuests = subscribeToRoomGuests(activeRoomCode, (nextGuests) => {
        setGuests(nextGuests);
        setGuestsLoaded(true);
      });
      unsubMsgs = subscribeToRoomMessages(activeRoomCode, setMessages);
    } catch (err) {
      onFatalError(err instanceof Error ? err : new Error(String(err)));
    }

    return () => {
      unsubRoom?.();
      unsubGuests?.();
      unsubMsgs?.();
    };
  }, [
    activeRoomCode,
    authReady,
    onActiveRoomChange,
    onFatalError,
    onSelectRoomCode,
    user,
  ]);

  // Live room presence WebSocket (connects when inside a room; captures mic only when voice is joined)
  const stopVoiceCapture = useCallback(() => {
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
        processorRef.current.onaudioprocess = null;
      } catch {
        // ignore
      }
      processorRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }
    peerNextTimeRef.current.clear();
    setIsVoiceJoined(false);
    setIsVoiceMuted(false);
    setLocalMicLevel(0);
  }, []);

  useEffect(() => {
    if (!user || !activeRoomCode || !activeRoom) {
      stopVoiceCapture();
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
      setLivePeers([]);
      setSpeakingUids({});
      return;
    }

    const role: "host" | "guest" =
      activeRoom.hostId === user.uid ? "host" : "guest";
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${protocol}//${window.location.host}/room-ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: "room:join",
          roomId: activeRoomCode,
          uid: user.uid,
          displayName: user.displayName || user.email || "Participant",
          role,
          isMuted: isVoiceMutedRef.current,
        })
      );
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as {
          type?: string;
          peers?: RoomPresencePeer[];
          uid?: string;
          isSpeaking?: boolean;
          fromUid?: string;
          data?: string;
          message?: string;
        };

        if (msg.type === "room:presence" && Array.isArray(msg.peers)) {
          setLivePeers(msg.peers);
          return;
        }

        if (msg.type === "room:speaking" && msg.uid) {
          setSpeakingUids((prev) => ({
            ...prev,
            [msg.uid!]: Boolean(msg.isSpeaking),
          }));
          return;
        }

        if (
          msg.type === "room:audio" &&
          msg.fromUid &&
          msg.data &&
          isVoiceJoinedRef.current &&
          outputCtxRef.current
        ) {
          const ctx = outputCtxRef.current;
          if (ctx.state === "suspended") {
            ctx.resume().catch(() => {});
          }
          const samples = base64Pcm16ToFloat32(msg.data);
          if (samples.length === 0) return;

          const buffer = ctx.createBuffer(1, samples.length, 16000);
          buffer.getChannelData(0).set(samples);

          const source = ctx.createBufferSource();
          source.buffer = buffer;
          source.connect(ctx.destination);

          const now = ctx.currentTime;
          const prevNext = peerNextTimeRef.current.get(msg.fromUid) ?? 0;
          const startAt = Math.max(now + 0.015, prevNext);
          source.start(startAt);
          peerNextTimeRef.current.set(msg.fromUid, startAt + buffer.duration);
          return;
        }

        if (msg.type === "room:error" && msg.message) {
          setRoomError(msg.message);
        }
      } catch {
        // ignore malformed frames
      }
    };

    return () => {
      stopVoiceCapture();
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "room:leave" }));
      }
      ws.close();
      if (wsRef.current === ws) {
        wsRef.current = null;
      }
    };
  }, [
    activeRoom?.id,
    activeRoom?.hostId,
    activeRoomCode,
    stopVoiceCapture,
    user,
  ]);

  const handleToggleVoice = async () => {
    if (isVoiceJoined) {
      stopVoiceCapture();
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({ type: "room:speaking", isSpeaking: false })
        );
      }
      if (user) {
        setSpeakingUids((prev) => ({ ...prev, [user.uid]: false }));
      }
      return;
    }

    setRoomError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      streamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      inputCtxRef.current = inputCtx;
      if (inputCtx.state === "suspended") {
        await inputCtx.resume();
      }

      const outputCtx = new AudioContext({ sampleRate: 16000 });
      outputCtxRef.current = outputCtx;
      if (outputCtx.state === "suspended") {
        await outputCtx.resume();
      }

      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(2048, 1, 1);
      processorRef.current = processor;

      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);

      let lastSpeakingState = false;
      processor.onaudioprocess = (event) => {
        if (
          !wsRef.current ||
          wsRef.current.readyState !== WebSocket.OPEN ||
          isVoiceMutedRef.current
        ) {
          setLocalMicLevel(0);
          if (
            lastSpeakingState &&
            wsRef.current?.readyState === WebSocket.OPEN
          ) {
            lastSpeakingState = false;
            wsRef.current.send(
              JSON.stringify({ type: "room:speaking", isSpeaking: false })
            );
            if (user) {
              setSpeakingUids((prev) => ({ ...prev, [user.uid]: false }));
            }
          }
          return;
        }

        const raw = event.inputBuffer.getChannelData(0);
        const resampled = downsampleTo16kHz(raw, inputCtx.sampleRate);
        let sumSq = 0;
        for (let i = 0; i < resampled.length; i++) {
          sumSq += resampled[i] * resampled[i];
        }
        const rms = Math.sqrt(sumSq / resampled.length);
        setLocalMicLevel(Math.min(1, rms * 5));
        const speakingNow = rms > 0.015;

        if (speakingNow !== lastSpeakingState) {
          lastSpeakingState = speakingNow;
          wsRef.current.send(
            JSON.stringify({ type: "room:speaking", isSpeaking: speakingNow })
          );
          if (user) {
            setSpeakingUids((prev) => ({ ...prev, [user.uid]: speakingNow }));
          }
        }

        if (speakingNow) {
          const data = float32ToBase64Pcm16(resampled);
          wsRef.current.send(JSON.stringify({ type: "room:audio", data }));
        }
      };

      setIsVoiceJoined(true);
    } catch (err) {
      stopVoiceCapture();
      setRoomError(
        err instanceof Error
          ? err.message
          : "Microphone access is required for room voice."
      );
    }
  };

  const handleToggleMute = async () => {
    const nextMuted = !isVoiceMuted;
    setIsVoiceMuted(nextMuted);
    if (nextMuted) {
      setLocalMicLevel(0);
    }
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({ type: "room:mute", isMuted: nextMuted })
      );
    }
    if (user && activeRoom && activeRoom.hostId !== user.uid) {
      await updateGuestMuteState(activeRoom.roomCode, user.uid, nextMuted).catch(
        () => {}
      );
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !newRoomName.trim() || isCreating) return;
    setIsCreating(true);
    setRoomError(null);
    try {
      const created = await createChatRoom(
        user.uid,
        user.displayName || user.email || "Host",
        newRoomName,
        newRoomTopic
      );
      setNewRoomName("");
      setNewRoomTopic("");
      onSelectRoomCode(created.roomCode);
    } catch (err) {
      setRoomError(
        err instanceof Error ? err.message : "Unable to create chat room."
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !joinCodeInput.trim() || isJoining) return;
    setIsJoining(true);
    setRoomError(null);
    try {
      const joined = await joinChatRoom(
        joinCodeInput,
        user.uid,
        user.displayName || user.email || "Guest"
      );
      setJoinCodeInput("");
      onSelectRoomCode(joined.roomCode);
    } catch (err) {
      setRoomError(
        err instanceof Error ? err.message : "Unable to join chat room."
      );
    } finally {
      setIsJoining(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeRoom || !messageDraft.trim() || isSending) return;
    const text = messageDraft.trim();
    setMessageDraft("");
    setIsSending(true);
    setRoomError(null);
    try {
      const role = activeRoom.hostId === user.uid ? "host" : "guest";
      await sendRoomMessage(
        activeRoom.roomCode,
        user.uid,
        user.displayName || user.email || "Participant",
        role,
        text
      );
    } catch (err) {
      setMessageDraft(text);
      setRoomError(
        err instanceof Error ? err.message : "Unable to send message."
      );
    } finally {
      setIsSending(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!activeRoom) return;
    const url = `${window.location.origin}/?room=${encodeURIComponent(activeRoom.roomCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      setRoomError(`Share this room code: ${activeRoom.roomCode}`);
    }
  };

  if (!authReady) {
    return (
      <div className="flex flex-1 items-center justify-center bg-slate-50 px-6 dark:bg-[#0B1120]">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Checking authentication...
        </p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex flex-1 items-center justify-center bg-slate-50 px-6 dark:bg-[#0B1120]">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-blue-600 dark:border-slate-800 dark:bg-slate-950 dark:text-blue-400">
            <Users className="h-5 w-5" />
          </div>
          <h1 className="mt-4 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            {initialRoomCode
              ? `Sign in to join room ${sanitizeRoomCode(initialRoomCode)}`
              : "Sign in for Multi-User Chat Rooms"}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Create a room as host and invite up to 10 real participants via room
            code or invite link for live voice and text chat.
          </p>
          <button
            type="button"
            disabled={isSigningIn}
            onClick={onSignIn}
            className="mt-5 inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
          >
            <LogIn className="h-3.5 w-3.5" />
            <span>{isSigningIn ? "Signing in..." : "Sign in with Google"}</span>
          </button>
        </div>
      </div>
    );
  }

  // Active Room Detail View
  if (activeRoomCode && activeRoom) {
    const isHost = activeRoom.hostId === user.uid;
    const isJoinedGuest = guests.some((g) => g.uid === user.uid);
    const livePeerMap = new Map(livePeers.map((p) => [p.uid, p]));
    const hostPeer = livePeerMap.get(activeRoom.hostId);

    // If a guest was removed by the host while viewing the room
    if (guestsLoaded && !isHost && !isJoinedGuest) {
      return (
        <div className="flex flex-1 items-center justify-center bg-slate-50 px-6 dark:bg-[#0B1120]">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900">
            <h1 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              You are not in {activeRoom.name}
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              You may have been removed by the host or have not joined this room
              as a guest yet.
            </p>
            <div className="mt-5 flex items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={isJoining}
                onClick={() => {
                  setIsJoining(true);
                  setRoomError(null);
                  void joinChatRoom(
                    activeRoom.roomCode,
                    user.uid,
                    user.displayName || user.email || "Guest"
                  )
                    .catch((err) => {
                      setRoomError(
                        err instanceof Error
                          ? err.message
                          : "Unable to rejoin room."
                      );
                    })
                    .finally(() => setIsJoining(false));
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
              >
                <Users className="h-3.5 w-3.5" />
                <span>{isJoining ? "Joining..." : "Join Room"}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void removeJoinedRoomRef(activeRoom.roomCode, user.uid).catch(
                    () => {}
                  );
                  onSelectRoomCode(null);
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <span>Back to Lobby</span>
              </button>
            </div>
            {roomError && (
              <p className="mt-3 text-xs text-red-600 dark:text-red-400">
                {roomError}
              </p>
            )}
          </div>
        </div>
      );
    }

    return (
      <div className="flex min-h-0 flex-1 flex-col bg-slate-50/40 dark:bg-[#0B1120]">
        {/* Room Header Bar */}
        <section className="border-b border-slate-200 bg-white px-6 py-4 dark:border-slate-800 dark:bg-slate-900/70">
          {roomError && (
            <div
              role="alert"
              className="mb-3 flex items-center justify-between gap-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
            >
              <span>{roomError}</span>
              <button
                type="button"
                onClick={() => setRoomError(null)}
                className="underline hover:no-underline"
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onSelectRoomCode(null)}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  aria-label="Back to all rooms"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <div className="min-w-0">
                  <h1 className="truncate font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    {activeRoom.name}
                  </h1>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                      {activeRoom.roomCode}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">
                      {guests.length} / {activeRoom.maxGuests} guests
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{activeRoom.isOpen ? "Open" : "Locked"}</span>
                    {activeRoom.topic && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{activeRoom.topic}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyInvite}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {copiedInvite ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Invite Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Invite Link</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleToggleVoice}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap transition-colors ${
                  isVoiceJoined
                    ? "bg-red-600 hover:bg-red-700"
                    : "bg-blue-600 hover:bg-blue-700"
                }`}
              >
                {isVoiceJoined ? (
                  <>
                    <PhoneOff className="h-3.5 w-3.5" />
                    <span>Leave Voice</span>
                  </>
                ) : (
                  <>
                    <Phone className="h-3.5 w-3.5" />
                    <span>Join Voice</span>
                  </>
                )}
              </button>

              {isVoiceJoined && (
                <button
                  type="button"
                  onClick={handleToggleMute}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    isVoiceMuted
                      ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                      : "border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  }`}
                >
                  {isVoiceMuted ? (
                    <>
                      <MicOff className="h-3.5 w-3.5" />
                      <span>Muted</span>
                    </>
                  ) : (
                    <>
                      <Mic className="h-3.5 w-3.5" />
                      <span>Mic On</span>
                      <span
                        className="ml-1 inline-block h-1.5 w-8 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
                        aria-hidden="true"
                      >
                        <span
                          className="block h-full bg-emerald-500 transition-[width] duration-75"
                          style={{
                            width: `${Math.round(localMicLevel * 100)}%`,
                          }}
                        />
                      </span>
                    </>
                  )}
                </button>
              )}

              {isHost ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      void toggleRoomLock(
                        activeRoom.roomCode,
                        !activeRoom.isOpen
                      ).catch((err) =>
                        setRoomError(
                          err instanceof Error
                            ? err.message
                            : "Unable to update room lock."
                        )
                      )
                    }
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    {activeRoom.isOpen ? (
                      <>
                        <Lock className="h-3.5 w-3.5" />
                        <span>Lock</span>
                      </>
                    ) : (
                      <>
                        <Unlock className="h-3.5 w-3.5" />
                        <span>Unlock</span>
                      </>
                    )}
                  </button>

                  {confirmDelete ? (
                    <button
                      type="button"
                      onClick={() => {
                        void deleteChatRoom(activeRoom.roomCode)
                          .then(() => {
                            setConfirmDelete(false);
                            onSelectRoomCode(null);
                          })
                          .catch((err) =>
                            setRoomError(
                              err instanceof Error
                                ? err.message
                                : "Unable to delete room."
                            )
                          );
                      }}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap hover:bg-red-700"
                    >
                      <span>Confirm Delete</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 whitespace-nowrap hover:bg-red-50 dark:border-slate-700 dark:bg-slate-800 dark:text-red-400 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    void leaveChatRoom(activeRoom.roomCode, user.uid)
                      .then(() => onSelectRoomCode(null))
                      .catch((err) =>
                        setRoomError(
                          err instanceof Error
                            ? err.message
                            : "Unable to leave room."
                        )
                      );
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Leave Room</span>
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Room Body: Chat Feed + Real Participant Roster */}
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
              {messages.length === 0 ? (
                <div className="mx-auto flex h-full max-w-md flex-col items-center justify-center py-12 text-center">
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    Room ready
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    Send a message below or click Join Voice to talk live with
                    joined participants.
                  </p>
                </div>
              ) : (
                <div className="mx-auto max-w-3xl divide-y divide-slate-200/70 dark:divide-slate-800/80">
                  {messages.map((msg) => (
                    <article key={msg.id} className="py-3.5 first:pt-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span
                          className={`font-semibold ${
                            msg.senderId === user.uid
                              ? "text-blue-700 dark:text-blue-400"
                              : "text-slate-900 dark:text-slate-100"
                          }`}
                        >
                          {msg.senderName}
                        </span>
                        <span
                          className="text-slate-300 dark:text-slate-700"
                          aria-hidden="true"
                        >
                          ·
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {msg.senderRole === "host" ? "Host" : "Guest"}
                        </span>
                        <span
                          className="text-slate-300 dark:text-slate-700"
                          aria-hidden="true"
                        >
                          ·
                        </span>
                        <span className="font-mono text-slate-500 dark:text-slate-400">
                          {formatTimeShort(msg.createdAt)}
                        </span>
                      </div>
                      <p className="mt-1 text-[15px] leading-relaxed text-slate-800 dark:text-slate-200">
                        {msg.text}
                      </p>
                    </article>
                  ))}
                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>

            <form
              onSubmit={handleSendMessage}
              className="border-t border-slate-200 bg-white px-6 py-3.5 dark:border-slate-800 dark:bg-slate-900/70"
            >
              <div className="mx-auto flex max-w-3xl items-center gap-3">
                <input
                  type="text"
                  value={messageDraft}
                  onChange={(e) => setMessageDraft(e.target.value)}
                  placeholder="Write a message to the room..."
                  maxLength={4000}
                  className="min-h-[42px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
                />
                <button
                  type="submit"
                  disabled={!messageDraft.trim() || isSending}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-slate-800 disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Send</span>
                </button>
              </div>
            </form>
          </div>

          {/* Right Roster: Real Host + Real Joined Guests Only */}
          <aside className="w-full shrink-0 overflow-y-auto border-t border-slate-200 bg-white p-5 lg:w-[300px] lg:border-t-0 lg:border-l dark:border-slate-800 dark:bg-slate-900/70">
            <div>
              <h2 className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
                Room Host
              </h2>
              <div
                className={`mt-2.5 flex items-center justify-between rounded-lg border px-3 py-2.5 transition-colors ${
                  speakingUids[activeRoom.hostId]
                    ? "border-emerald-400 bg-emerald-50/40 dark:border-emerald-700 dark:bg-emerald-950/20"
                    : "border-slate-200/80 dark:border-slate-800"
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {activeRoom.hostName}
                    {activeRoom.hostId === user.uid ? " (You)" : ""}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {speakingUids[activeRoom.hostId]
                      ? "Speaking"
                      : hostPeer
                        ? hostPeer.isMuted
                          ? "Connected · Muted"
                          : "Connected"
                        : "Offline"}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Guests
                </h2>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  {guests.length} / {activeRoom.maxGuests}
                </span>
              </div>

              {guests.length === 0 ? (
                <p className="mt-3 rounded-lg border border-dashed border-slate-200 px-3 py-4 text-xs leading-relaxed text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  No guests have joined yet. Share the invite link or room code{" "}
                  <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                    {activeRoom.roomCode}
                  </span>{" "}
                  so up to 10 guests can join.
                </p>
              ) : (
                <div className="mt-2.5 space-y-2">
                  {guests.map((guest) => {
                    const livePeer = livePeerMap.get(guest.uid);
                    const isSpeaking = Boolean(speakingUids[guest.uid]);
                    return (
                      <div
                        key={guest.uid}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors ${
                          isSpeaking
                            ? "border-emerald-400 bg-emerald-50/40 dark:border-emerald-700 dark:bg-emerald-950/20"
                            : "border-slate-200/80 dark:border-slate-800"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                            {guest.displayName}
                            {guest.uid === user.uid ? " (You)" : ""}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {isSpeaking
                              ? "Speaking"
                              : livePeer
                                ? livePeer.isMuted
                                  ? "Connected · Muted"
                                  : "Connected"
                                : "Joined"}
                          </div>
                        </div>

                        {isHost && (
                          <button
                            type="button"
                            onClick={() =>
                              void removeGuestFromRoom(
                                activeRoom.roomCode,
                                guest.uid
                              ).catch((err) =>
                                setRoomError(
                                  err instanceof Error
                                    ? err.message
                                    : "Unable to remove guest."
                                )
                              )
                            }
                            title={`Remove ${guest.displayName}`}
                            aria-label={`Remove ${guest.displayName}`}
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30 dark:hover:text-red-400"
                          >
                            <UserMinus className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    );
  }

  // Room Lobby View (Create / Join / List Rooms)
  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50/50 px-6 py-8 dark:bg-[#0B1120]">
      <div className="mx-auto max-w-4xl">
        <div className="border-b border-slate-200 pb-6 dark:border-slate-800">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Multi-User Chat Rooms
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Create a private voice and text room and share the room code or
            invite link. Up to 10 authenticated guests can join each room.
          </p>
        </div>

        {roomError && (
          <div
            role="alert"
            className="mt-5 flex items-center justify-between gap-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
          >
            <span>{roomError}</span>
            <button
              type="button"
              onClick={() => setRoomError(null)}
              className="text-xs font-medium underline hover:no-underline"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="mt-6 grid gap-6 md:grid-cols-2">
          {/* Create Room */}
          <form
            onSubmit={handleCreateRoom}
            className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70"
          >
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Create a Chat Room
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Host a new room with capacity for 10 guests.
              </p>

              <div className="mt-4 space-y-3">
                <div>
                  <label
                    htmlFor="new-room-name"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Room Name
                  </label>
                  <input
                    id="new-room-name"
                    type="text"
                    required
                    maxLength={80}
                    value={newRoomName}
                    onChange={(e) => setNewRoomName(e.target.value)}
                    placeholder="e.g. Design Critique"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label
                    htmlFor="new-room-topic"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Topic (optional)
                  </label>
                  <input
                    id="new-room-topic"
                    type="text"
                    maxLength={200}
                    value={newRoomTopic}
                    onChange={(e) => setNewRoomTopic(e.target.value)}
                    placeholder="Weekly audio sync and notes"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={!newRoomName.trim() || isCreating}
              className="mt-5 inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-blue-700 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isCreating ? "Creating..." : "Create Room"}</span>
            </button>
          </form>

          {/* Join Room */}
          <form
            onSubmit={handleJoinRoom}
            className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70"
          >
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Join as Guest
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Enter a room code shared by a host (maximum 10 guests per room).
              </p>

              <div className="mt-4">
                <label
                  htmlFor="join-room-code"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Room Code
                </label>
                <input
                  id="join-room-code"
                  type="text"
                  required
                  maxLength={32}
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  placeholder="RM-XXXXXX"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={!joinCodeInput.trim() || isJoining}
              className="mt-5 inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              <Users className="h-3.5 w-3.5" />
              <span>{isJoining ? "Joining..." : "Join Room"}</span>
            </button>
          </form>
        </div>

        {/* Hosted & Joined Rooms List */}
        <div className="mt-8">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Rooms You Host ({hostedRooms.length})
          </h2>

          {hostedRooms.length === 0 ? (
            <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
              You have not created any rooms yet.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/70">
              {hostedRooms.map((room) => (
                <div
                  key={room.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {room.name}
                      </span>
                      <span
                        className="text-slate-300 dark:text-slate-700"
                        aria-hidden="true"
                      >
                        ·
                      </span>
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        {room.roomCode}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono">
                        {room.guestCount} / {room.maxGuests} guests
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{room.isOpen ? "Open" : "Locked"}</span>
                      {room.topic && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{room.topic}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectRoomCode(room.roomCode)}
                    className="inline-flex min-h-[38px] shrink-0 items-center rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-800 whitespace-nowrap transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                  >
                    Open Room
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {joinedRefs.length > 0 && (
          <div className="mt-8">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Rooms You Joined ({joinedRefs.length})
            </h2>
            <div className="mt-3 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/70">
              {joinedRefs.map((refItem) => (
                <div
                  key={refItem.roomId}
                  className="flex items-center justify-between gap-4 p-4"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {refItem.roomName}
                    </div>
                    <div className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                      {refItem.roomId}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectRoomCode(refItem.roomId)}
                    className="inline-flex min-h-[38px] shrink-0 items-center rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-800 whitespace-nowrap transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                  >
                    Enter Room
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
