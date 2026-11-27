export interface ChatRoom {
  id: string;
  roomCode: string;
  name: string;
  topic: string;
  hostId: string;
  hostName: string;
  maxGuests: number;
  guestCount: number;
  isOpen: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface RoomGuest {
  uid: string;
  roomId: string;
  displayName: string;
  isMuted: boolean;
  joinedAt: number;
  updatedAt: number;
}

export interface RoomMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderRole: "host" | "guest";
  text: string;
  createdAt: number;
}

export interface JoinedRoomRef {
  userId: string;
  roomId: string;
  roomName: string;
  joinedAt: number;
}

export interface RoomPresencePeer {
  uid: string;
  displayName: string;
  role: "host" | "guest";
  isMuted: boolean;
}
