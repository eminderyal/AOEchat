import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import type {
  ConversationMode,
  ThinkingDepth,
  TranscriptTurn,
  VoiceName,
  VoiceSessionRecord,
} from "../types/voice";
import { OperationType, db, handleFirestoreError } from "./firebase";

const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;
const VALID_VOICES = new Set<VoiceName>([
  "Zephyr",
  "Kore",
  "Puck",
  "Charon",
  "Fenrir",
]);
const VALID_MODES = new Set<ConversationMode>([
  "standard",
  "thinking",
  "translate",
]);
const VALID_DEPTHS = new Set<ThinkingDepth>(["LOW", "MEDIUM", "HIGH"]);

export function sanitizeDocId(raw: string, fallbackPrefix = "id"): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128);
  if (cleaned.length >= 1 && VALID_ID_RE.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}_${Date.now()}`;
}

function clampVoice(voice: VoiceName): VoiceName {
  return VALID_VOICES.has(voice) ? voice : "Zephyr";
}

function clampMode(mode: ConversationMode): ConversationMode {
  return VALID_MODES.has(mode) ? mode : "standard";
}

function clampDepth(depth: ThinkingDepth): ThinkingDepth {
  return VALID_DEPTHS.has(depth) ? depth : "MEDIUM";
}

function toMillis(value: unknown, fallback = Date.now()): number {
  if (value instanceof Timestamp) {
    return value.toMillis();
  }
  if (typeof value === "number") {
    return value;
  }
  return fallback;
}

export async function ensureUserProfile(
  uid: string,
  displayName: string | null,
  preferredVoice: VoiceName,
  speakTextReplies: boolean
): Promise<void> {
  const safeUid = sanitizeDocId(uid, "user");
  const profilePath = `users/${safeUid}`;
  const ref = doc(db, "users", safeUid);

  try {
    const snap = await getDoc(ref);
    const safeName = (displayName || "Studio User").trim().slice(0, 100) || "Studio User";
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: safeUid,
        displayName: safeName,
        preferredVoice: clampVoice(preferredVoice),
        speakTextReplies: Boolean(speakTextReplies),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: safeName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }
}

export async function updateUserPreferences(
  uid: string,
  preferredVoice: VoiceName,
  speakTextReplies: boolean
): Promise<void> {
  const safeUid = sanitizeDocId(uid, "user");
  const profilePath = `users/${safeUid}`;
  try {
    await updateDoc(doc(db, "users", safeUid), {
      preferredVoice: clampVoice(preferredVoice),
      speakTextReplies: Boolean(speakTextReplies),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, profilePath);
  }
}

export async function createCloudSession(
  uid: string,
  session: VoiceSessionRecord
): Promise<void> {
  const safeUid = sanitizeDocId(uid, "user");
  const safeSid = sanitizeDocId(session.id, "session");
  const path = `users/${safeUid}/sessions/${safeSid}`;

  try {
    await setDoc(doc(db, "users", safeUid, "sessions", safeSid), {
      userId: safeUid,
      title: (session.title.trim() || "Voice Session").slice(0, 120),
      personaId: sanitizeDocId(session.personaId, "conversational").slice(0, 64),
      personaName: (session.personaName.trim() || "Conversational Partner").slice(0, 80),
      voiceName: clampVoice(session.voiceName),
      mode: clampMode(session.mode),
      targetLanguageCode: sanitizeDocId(session.targetLanguageCode || "es", "es").slice(0, 16),
      thinkingDepth: clampDepth(session.thinkingDepth),
      systemInstruction: (session.systemInstruction || "").slice(0, 4000),
      durationSeconds: Math.max(0, Math.min(864000, Math.floor(session.durationSeconds || 0))),
      turnCount: Math.max(0, Math.min(10000, Math.floor(session.turns?.length || 0))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCloudSessionConfig(
  uid: string,
  session: VoiceSessionRecord
): Promise<void> {
  const safeUid = sanitizeDocId(uid, "user");
  const safeSid = sanitizeDocId(session.id, "session");
  const path = `users/${safeUid}/sessions/${safeSid}`;

  try {
    await updateDoc(doc(db, "users", safeUid, "sessions", safeSid), {
      title: (session.title.trim() || "Voice Session").slice(0, 120),
      personaId: sanitizeDocId(session.personaId, "conversational").slice(0, 64),
      personaName: (session.personaName.trim() || "Conversational Partner").slice(0, 80),
      voiceName: clampVoice(session.voiceName),
      mode: clampMode(session.mode),
      targetLanguageCode: sanitizeDocId(session.targetLanguageCode || "es", "es").slice(0, 16),
      thinkingDepth: clampDepth(session.thinkingDepth),
      systemInstruction: (session.systemInstruction || "").slice(0, 4000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCloudSessionMetrics(
  uid: string,
  sessionId: string,
  title: string,
  durationSeconds: number,
  turnCount: number
): Promise<void> {
  const safeUid = sanitizeDocId(uid, "user");
  const safeSid = sanitizeDocId(sessionId, "session");
  const path = `users/${safeUid}/sessions/${safeSid}`;

  try {
    await updateDoc(doc(db, "users", safeUid, "sessions", safeSid), {
      title: (title.trim() || "Voice Session").slice(0, 120),
      durationSeconds: Math.max(0, Math.min(864000, Math.floor(durationSeconds))),
      turnCount: Math.max(0, Math.min(10000, Math.floor(turnCount))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addCloudTurn(
  uid: string,
  sessionId: string,
  turn: TranscriptTurn
): Promise<void> {
  const safeUid = sanitizeDocId(uid, "user");
  const safeSid = sanitizeDocId(sessionId, "session");
  const safeTid = sanitizeDocId(turn.id, "turn");
  const path = `users/${safeUid}/sessions/${safeSid}/turns/${safeTid}`;
  const text = turn.text.trim().slice(0, 16000);
  if (!text) return;

  try {
    await setDoc(doc(db, "users", safeUid, "sessions", safeSid, "turns", safeTid), {
      userId: safeUid,
      sessionId: safeSid,
      role: turn.role === "assistant" ? "assistant" : "user",
      text,
      modeUsed: clampMode(turn.modeUsed || "standard"),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCloudSession(
  uid: string,
  sessionId: string
): Promise<void> {
  const safeUid = sanitizeDocId(uid, "user");
  const safeSid = sanitizeDocId(sessionId, "session");
  const turnsPath = `users/${safeUid}/sessions/${safeSid}/turns`;
  const sessionPath = `users/${safeUid}/sessions/${safeSid}`;

  try {
    const turnsQuery = query(
      collection(db, "users", safeUid, "sessions", safeSid, "turns"),
      where("userId", "==", safeUid),
      limit(500)
    );
    const turnsSnap = await getDocs(turnsQuery);
    await Promise.all(
      turnsSnap.docs.map((turnDoc) => deleteDoc(turnDoc.ref))
    );
    await deleteDoc(doc(db, "users", safeUid, "sessions", safeSid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${turnsPath} -> ${sessionPath}`);
  }
}

export function subscribeToUserSessions(
  uid: string,
  onSessions: (sessions: Omit<VoiceSessionRecord, "turns">[]) => void
): Unsubscribe {
  const safeUid = sanitizeDocId(uid, "user");
  const path = `users/${safeUid}/sessions`;
  const q = query(
    collection(db, "users", safeUid, "sessions"),
    where("userId", "==", safeUid),
    limit(50)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((docSnap) => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          title: typeof data.title === "string" ? data.title : "Voice Session",
          personaId: typeof data.personaId === "string" ? data.personaId : "conversational",
          personaName:
            typeof data.personaName === "string"
              ? data.personaName
              : "Conversational Partner",
          voiceName: clampVoice(data.voiceName as VoiceName),
          mode: clampMode(data.mode as ConversationMode),
          targetLanguageCode:
            typeof data.targetLanguageCode === "string"
              ? data.targetLanguageCode
              : "es",
          thinkingDepth: clampDepth(data.thinkingDepth as ThinkingDepth),
          systemInstruction:
            typeof data.systemInstruction === "string" ? data.systemInstruction : "",
          durationSeconds:
            typeof data.durationSeconds === "number" ? data.durationSeconds : 0,
          createdAt: toMillis(data.createdAt),
          updatedAt: toMillis(data.updatedAt),
        };
      });
      items.sort((a, b) => b.updatedAt - a.updatedAt);
      onSessions(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeToSessionTurns(
  uid: string,
  sessionId: string,
  onTurns: (turns: TranscriptTurn[]) => void
): Unsubscribe {
  const safeUid = sanitizeDocId(uid, "user");
  const safeSid = sanitizeDocId(sessionId, "session");
  const path = `users/${safeUid}/sessions/${safeSid}/turns`;
  const q = query(
    collection(db, "users", safeUid, "sessions", safeSid, "turns"),
    where("userId", "==", safeUid),
    limit(500)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const turns: TranscriptTurn[] = snapshot.docs.map((docSnap) => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          role: data.role === "assistant" ? "assistant" : "user",
          text: typeof data.text === "string" ? data.text : "",
          timestamp: toMillis(data.createdAt),
          isFinal: true,
          modeUsed: clampMode((data.modeUsed as ConversationMode) || "standard"),
        };
      });
      turns.sort((a, b) => a.timestamp - b.timestamp);
      onTurns(turns);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}
