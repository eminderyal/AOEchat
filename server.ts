import "dotenv/config";
import express from "express";
import { createServer } from "http";
import path from "path";
import { fileURLToPath } from "url";
import { WebSocket, WebSocketServer } from "ws";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

interface RoomPeer {
  ws: WebSocket;
  uid: string;
  displayName: string;
  role: "host" | "guest";
  isMuted: boolean;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("/{*splat}", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const httpServer = createServer(app);
  const roomWss = new WebSocketServer({ noServer: true });
  const activeRooms = new Map<string, Map<string, RoomPeer>>();

  const broadcastRoomPresence = (roomId: string) => {
    const roomMap = activeRooms.get(roomId);
    if (!roomMap) return;
    const peers = Array.from(roomMap.values()).map((p) => ({
      uid: p.uid,
      displayName: p.displayName,
      role: p.role,
      isMuted: p.isMuted,
    }));
    const payload = JSON.stringify({
      type: "room:presence",
      roomId,
      peers,
    });
    for (const peer of roomMap.values()) {
      if (peer.ws.readyState === WebSocket.OPEN) {
        peer.ws.send(payload);
      }
    }
  };

  httpServer.on("upgrade", (request, socket, head) => {
    const reqUrl = new URL(request.url || "/", `http://${request.headers.host}`);
    if (reqUrl.pathname === "/room-ws") {
      roomWss.handleUpgrade(request, socket, head, (ws) => {
        roomWss.emit("connection", ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  roomWss.on("connection", (clientWs) => {
    let joinedRoomId: string | null = null;
    let joinedUid: string | null = null;

    const leaveCurrentRoom = () => {
      if (!joinedRoomId || !joinedUid) return;
      const roomMap = activeRooms.get(joinedRoomId);
      if (roomMap) {
        const current = roomMap.get(joinedUid);
        if (current && current.ws === clientWs) {
          roomMap.delete(joinedUid);
          if (roomMap.size === 0) {
            activeRooms.delete(joinedRoomId);
          } else {
            broadcastRoomPresence(joinedRoomId);
          }
        }
      }
      joinedRoomId = null;
      joinedUid = null;
    };

    clientWs.on("message", (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString()) as {
          type?: string;
          roomId?: string;
          uid?: string;
          displayName?: string;
          role?: string;
          isMuted?: boolean;
          isSpeaking?: boolean;
          data?: string;
        };

        if (msg.type === "room:join") {
          const roomId = typeof msg.roomId === "string" ? msg.roomId.trim() : "";
          const uid = typeof msg.uid === "string" ? msg.uid.trim() : "";
          const displayName =
            typeof msg.displayName === "string" && msg.displayName.trim()
              ? msg.displayName.trim().slice(0, 100)
              : "Participant";
          const role = msg.role === "host" ? "host" : "guest";
          const isMuted = Boolean(msg.isMuted);

          if (!roomId || !uid) {
            clientWs.send(
              JSON.stringify({
                type: "room:error",
                message: "Room ID and user ID are required.",
              })
            );
            return;
          }

          leaveCurrentRoom();

          let roomMap = activeRooms.get(roomId);
          if (!roomMap) {
            roomMap = new Map<string, RoomPeer>();
            activeRooms.set(roomId, roomMap);
          }

          if (role === "guest" && !roomMap.has(uid)) {
            const liveGuestCount = Array.from(roomMap.values()).filter(
              (p) => p.role === "guest"
            ).length;
            if (liveGuestCount >= 10) {
              clientWs.send(
                JSON.stringify({
                  type: "room:error",
                  message: "Room voice channel is full (10 / 10 guests).",
                })
              );
              return;
            }
          }

          const existingPeer = roomMap.get(uid);
          if (existingPeer && existingPeer.ws !== clientWs) {
            try {
              existingPeer.ws.close();
            } catch {
              // ignore
            }
          }

          joinedRoomId = roomId;
          joinedUid = uid;
          roomMap.set(uid, {
            ws: clientWs,
            uid,
            displayName,
            role,
            isMuted,
          });

          broadcastRoomPresence(roomId);
          return;
        }

        if (!joinedRoomId || !joinedUid) return;
        const roomMap = activeRooms.get(joinedRoomId);
        if (!roomMap) return;

        if (msg.type === "room:mute") {
          const peer = roomMap.get(joinedUid);
          if (peer) {
            peer.isMuted = Boolean(msg.isMuted);
            broadcastRoomPresence(joinedRoomId);
          }
          return;
        }

        if (msg.type === "room:speaking") {
          const payload = JSON.stringify({
            type: "room:speaking",
            uid: joinedUid,
            isSpeaking: Boolean(msg.isSpeaking),
          });
          for (const peer of roomMap.values()) {
            if (peer.uid !== joinedUid && peer.ws.readyState === WebSocket.OPEN) {
              peer.ws.send(payload);
            }
          }
          return;
        }

        if (msg.type === "room:audio" && typeof msg.data === "string") {
          const sender = roomMap.get(joinedUid);
          if (!sender || sender.isMuted) return;
          const payload = JSON.stringify({
            type: "room:audio",
            fromUid: joinedUid,
            fromName: sender.displayName,
            data: msg.data,
          });
          for (const peer of roomMap.values()) {
            if (peer.uid !== joinedUid && peer.ws.readyState === WebSocket.OPEN) {
              peer.ws.send(payload);
            }
          }
          return;
        }

        if (msg.type === "room:leave") {
          leaveCurrentRoom();
        }
      } catch {
        // ignore malformed frames
      }
    });

    clientWs.on("close", () => {
      leaveCurrentRoom();
    });

    clientWs.on("error", () => {
      leaveCurrentRoom();
    });
  });

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Cadence Chat Rooms listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
