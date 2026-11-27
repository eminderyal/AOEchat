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
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from "firebase/firestore";
import type {
  ChatRoom,
  JoinedRoomRef,
  RoomGuest,
  RoomMessage,
} from "../types/voice";
import { OperationType, db, handleFirestoreError } from "./firebase";

const MAX_ROOM_GUESTS = 10;

export function sanitizeDocId(raw: string, prefix = "id"): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128);
  return cleaned.length > 0 ? cleaned : `${prefix}_${Date.now()}`;
}

export function generateRoomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "RM-";
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

export function sanitizeRoomCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 32);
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

function mapRoomDoc(id: string, data: Record<string, unknown>): ChatRoom {
  return {
    id,
    roomCode: typeof data.roomCode === "string" ? data.roomCode : id,
    name: typeof data.name === "string" ? data.name : "Chat Room",
    topic: typeof data.topic === "string" ? data.topic : "",
    hostId: typeof data.hostId === "string" ? data.hostId : "",
    hostName: typeof data.hostName === "string" ? data.hostName : "Host",
    maxGuests:
      typeof data.maxGuests === "number" ? data.maxGuests : MAX_ROOM_GUESTS,
    guestCount: typeof data.guestCount === "number" ? data.guestCount : 0,
    isOpen: typeof data.isOpen === "boolean" ? data.isOpen : true,
    createdAt: toMillis(data.createdAt),
    updatedAt: toMillis(data.updatedAt),
  };
}

export async function ensureUserProfile(
  uid: string,
  displayName: string | null
): Promise<void> {
  const safeUid = sanitizeDocId(uid, "user");
  const path = `users/${safeUid}`;
  const userRef = doc(db, "users", safeUid);
  const cleanName = (displayName || "Participant").trim().slice(0, 100) || "Participant";

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: safeUid,
        displayName: cleanName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (snap.data().displayName !== cleanName) {
      await updateDoc(userRef, {
        displayName: cleanName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createChatRoom(
  hostId: string,
  hostName: string,
  name: string,
  topic: string
): Promise<ChatRoom> {
  const safeHostId = sanitizeDocId(hostId, "user");
  const roomCode = generateRoomCode();
  const path = `rooms/${roomCode}`;

  const cleanName = name.trim().slice(0, 80) || "Untitled Room";
  const cleanTopic = topic.trim().slice(0, 200);
  const cleanHostName = (hostName || "Host").trim().slice(0, 100) || "Host";

  try {
    await setDoc(doc(db, "rooms", roomCode), {
      roomCode,
      name: cleanName,
      topic: cleanTopic,
      hostId: safeHostId,
      hostName: cleanHostName,
      maxGuests: MAX_ROOM_GUESTS,
      guestCount: 0,
      isOpen: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const now = Date.now();
    return {
      id: roomCode,
      roomCode,
      name: cleanName,
      topic: cleanTopic,
      hostId: safeHostId,
      hostName: cleanHostName,
      maxGuests: MAX_ROOM_GUESTS,
      guestCount: 0,
      isOpen: true,
      createdAt: now,
      updatedAt: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function joinChatRoom(
  rawRoomCode: string,
  uid: string,
  displayName: string
): Promise<ChatRoom> {
  const roomCode = sanitizeRoomCode(rawRoomCode);
  if (roomCode.length < 4) {
    throw new Error("Please enter a valid room code.");
  }

  const safeUid = sanitizeDocId(uid, "user");
  const cleanDisplayName =
    (displayName || "Guest").trim().slice(0, 100) || "Guest";
  const roomRef = doc(db, "rooms", roomCode);
  const guestRef = doc(db, "rooms", roomCode, "guests", safeUid);
  const joinedRef = doc(db, "users", safeUid, "joinedRooms", roomCode);

  try {
    return await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists()) {
        throw new Error("Room not found. Check the room code and try again.");
      }

      const room = mapRoomDoc(
        roomSnap.id,
        roomSnap.data() as Record<string, unknown>
      );

      if (room.hostId === safeUid) {
        return room;
      }

      const guestSnap = await tx.get(guestRef);
      if (guestSnap.exists()) {
        const joinedSnap = await tx.get(joinedRef);
        if (!joinedSnap.exists()) {
          tx.set(joinedRef, {
            userId: safeUid,
            roomId: roomCode,
            roomName: room.name.slice(0, 80),
            joinedAt: serverTimestamp(),
          });
        }
        return room;
      }

      if (!room.isOpen) {
        throw new Error("This room is currently locked by the host.");
      }

      if (room.guestCount >= room.maxGuests) {
        throw new Error(
          `This room is full (${room.maxGuests} / ${room.maxGuests} guests).`
        );
      }

      tx.set(guestRef, {
        uid: safeUid,
        roomId: roomCode,
        displayName: cleanDisplayName,
        isMuted: false,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(roomRef, {
        guestCount: room.guestCount + 1,
        updatedAt: serverTimestamp(),
      });

      tx.set(joinedRef, {
        userId: safeUid,
        roomId: roomCode,
        roomName: room.name.slice(0, 80),
        joinedAt: serverTimestamp(),
      });

      return {
        ...room,
        guestCount: room.guestCount + 1,
      };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes("Room not found") ||
        error.message.includes("locked") ||
        error.message.includes("full") ||
        error.message.includes("valid room code"))
    ) {
      throw error;
    }
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `rooms/${roomCode}/guests/${safeUid}`
    );
  }
}

export async function leaveChatRoom(
  roomCode: string,
  uid: string
): Promise<void> {
  const safeCode = sanitizeRoomCode(roomCode);
  const safeUid = sanitizeDocId(uid, "user");
  const roomRef = doc(db, "rooms", safeCode);
  const guestRef = doc(db, "rooms", safeCode, "guests", safeUid);
  const joinedRef = doc(db, "users", safeUid, "joinedRooms", safeCode);

  try {
    await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      const guestSnap = await tx.get(guestRef);
      const joinedSnap = await tx.get(joinedRef);

      if (guestSnap.exists()) {
        tx.delete(guestRef);
      }
      if (joinedSnap.exists()) {
        tx.delete(joinedRef);
      }
      if (roomSnap.exists() && guestSnap.exists()) {
        const currentCount = Number(roomSnap.data().guestCount || 0);
        tx.update(roomRef, {
          guestCount: Math.max(0, currentCount - 1),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `rooms/${safeCode}/guests/${safeUid}`
    );
  }
}

export async function removeJoinedRoomRef(
  roomCode: string,
  uid: string
): Promise<void> {
  const safeCode = sanitizeRoomCode(roomCode);
  const safeUid = sanitizeDocId(uid, "user");
  const path = `users/${safeUid}/joinedRooms/${safeCode}`;
  try {
    await deleteDoc(doc(db, "users", safeUid, "joinedRooms", safeCode));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function removeGuestFromRoom(
  roomCode: string,
  guestUid: string
): Promise<void> {
  const safeCode = sanitizeRoomCode(roomCode);
  const safeGuestUid = sanitizeDocId(guestUid, "user");
  const roomRef = doc(db, "rooms", safeCode);
  const guestRef = doc(db, "rooms", safeCode, "guests", safeGuestUid);

  try {
    await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      const guestSnap = await tx.get(guestRef);
      if (!roomSnap.exists() || !guestSnap.exists()) {
        return;
      }
      tx.delete(guestRef);
      const currentCount = Number(roomSnap.data().guestCount || 0);
      tx.update(roomRef, {
        guestCount: Math.max(0, currentCount - 1),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `rooms/${safeCode}/guests/${safeGuestUid}`
    );
  }
}

export async function toggleRoomLock(
  roomCode: string,
  isOpen: boolean
): Promise<void> {
  const safeCode = sanitizeRoomCode(roomCode);
  const path = `rooms/${safeCode}`;
  try {
    await updateDoc(doc(db, "rooms", safeCode), {
      isOpen: Boolean(isOpen),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateGuestMuteState(
  roomCode: string,
  uid: string,
  isMuted: boolean
): Promise<void> {
  const safeCode = sanitizeRoomCode(roomCode);
  const safeUid = sanitizeDocId(uid, "user");
  const path = `rooms/${safeCode}/guests/${safeUid}`;
  try {
    const snap = await getDoc(doc(db, "rooms", safeCode, "guests", safeUid));
    if (!snap.exists()) return;
    await updateDoc(doc(db, "rooms", safeCode, "guests", safeUid), {
      isMuted: Boolean(isMuted),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteChatRoom(roomCode: string): Promise<void> {
  const safeCode = sanitizeRoomCode(roomCode);
  const path = `rooms/${safeCode}`;

  try {
    // Delete messages in chunks before closing out the room
    const msgsSnap = await getDocs(
      query(
        collection(db, "rooms", safeCode, "messages"),
        where("roomId", "==", safeCode),
        limit(500)
      )
    );
    for (let i = 0; i < msgsSnap.docs.length; i += 400) {
      const msgBatch = writeBatch(db);
      for (const msgDoc of msgsSnap.docs.slice(i, i + 400)) {
        msgBatch.delete(msgDoc.ref);
      }
      await msgBatch.commit();
    }

    // Delete all guests and the room document in one atomic batch so
    // !existsAfter(room) holds for every guest deletion in firestore.rules
    const guestsSnap = await getDocs(
      query(
        collection(db, "rooms", safeCode, "guests"),
        where("roomId", "==", safeCode),
        limit(50)
      )
    );
    const finalBatch = writeBatch(db);
    for (const guestDoc of guestsSnap.docs) {
      finalBatch.delete(guestDoc.ref);
    }
    finalBatch.delete(doc(db, "rooms", safeCode));
    await finalBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function sendRoomMessage(
  roomCode: string,
  senderId: string,
  senderName: string,
  senderRole: "host" | "guest",
  text: string
): Promise<void> {
  const safeCode = sanitizeRoomCode(roomCode);
  const safeSenderId = sanitizeDocId(senderId, "user");
  const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `rooms/${safeCode}/messages/${msgId}`;
  const cleanText = text.trim().slice(0, 4000);
  if (!cleanText) return;

  try {
    await setDoc(doc(db, "rooms", safeCode, "messages", msgId), {
      roomId: safeCode,
      senderId: safeSenderId,
      senderName:
        (senderName || "Participant").trim().slice(0, 100) || "Participant",
      senderRole: senderRole === "host" ? "host" : "guest",
      text: cleanText,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeToHostedRooms(
  uid: string,
  onRooms: (rooms: ChatRoom[]) => void
): Unsubscribe {
  const safeUid = sanitizeDocId(uid, "user");
  const path = "rooms";
  const q = query(
    collection(db, "rooms"),
    where("hostId", "==", safeUid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) =>
        mapRoomDoc(d.id, d.data() as Record<string, unknown>)
      );
      list.sort((a, b) => b.updatedAt - a.updatedAt);
      onRooms(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeToJoinedRoomRefs(
  uid: string,
  onRefs: (refs: JoinedRoomRef[]) => void
): Unsubscribe {
  const safeUid = sanitizeDocId(uid, "user");
  const path = `users/${safeUid}/joinedRooms`;
  const q = query(
    collection(db, "users", safeUid, "joinedRooms"),
    where("userId", "==", safeUid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const refs: JoinedRoomRef[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          userId: typeof data.userId === "string" ? data.userId : safeUid,
          roomId: typeof data.roomId === "string" ? data.roomId : d.id,
          roomName: typeof data.roomName === "string" ? data.roomName : d.id,
          joinedAt: toMillis(data.joinedAt),
        };
      });
      refs.sort((a, b) => b.joinedAt - a.joinedAt);
      onRefs(refs);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeToRoom(
  roomCode: string,
  onRoom: (room: ChatRoom | null) => void
): Unsubscribe {
  const safeCode = sanitizeRoomCode(roomCode);
  const path = `rooms/${safeCode}`;
  return onSnapshot(
    doc(db, "rooms", safeCode),
    (snap) => {
      if (!snap.exists()) {
        onRoom(null);
        return;
      }
      onRoom(mapRoomDoc(snap.id, snap.data() as Record<string, unknown>));
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeToRoomGuests(
  roomCode: string,
  onGuests: (guests: RoomGuest[]) => void
): Unsubscribe {
  const safeCode = sanitizeRoomCode(roomCode);
  const path = `rooms/${safeCode}/guests`;
  const q = query(
    collection(db, "rooms", safeCode, "guests"),
    where("roomId", "==", safeCode),
    limit(20)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: RoomGuest[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          uid: typeof data.uid === "string" ? data.uid : d.id,
          roomId: typeof data.roomId === "string" ? data.roomId : safeCode,
          displayName:
            typeof data.displayName === "string" ? data.displayName : "Guest",
          isMuted: Boolean(data.isMuted),
          joinedAt: toMillis(data.joinedAt),
          updatedAt: toMillis(data.updatedAt),
        };
      });
      list.sort((a, b) => a.joinedAt - b.joinedAt);
      onGuests(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeToRoomMessages(
  roomCode: string,
  onMessages: (messages: RoomMessage[]) => void
): Unsubscribe {
  const safeCode = sanitizeRoomCode(roomCode);
  const path = `rooms/${safeCode}/messages`;
  const q = query(
    collection(db, "rooms", safeCode, "messages"),
    where("roomId", "==", safeCode),
    limit(300)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: RoomMessage[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          roomId: typeof data.roomId === "string" ? data.roomId : safeCode,
          senderId: typeof data.senderId === "string" ? data.senderId : "",
          senderName:
            typeof data.senderName === "string"
              ? data.senderName
              : "Participant",
          senderRole: data.senderRole === "host" ? "host" : "guest",
          text: typeof data.text === "string" ? data.text : "",
          createdAt: toMillis(data.createdAt),
        };
      });
      list.sort((a, b) => a.createdAt - b.createdAt);
      onMessages(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}
