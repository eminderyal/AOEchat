import "dotenv/config";
import express from "express";
import { createServer } from "http";
import path from "path";
import { fileURLToPath } from "url";
import { WebSocket, WebSocketServer } from "ws";
import {
  GoogleGenAI,
  InteractionStatus,
  Modality,
  ThinkingLevel,
} from "@google/genai";
import type { LiveServerMessage } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Check your Settings > Secrets panel."
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function parseErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  if (error && typeof error === "object") {
    const obj = error as Record<string, unknown>;
    if (typeof obj.message === "string" && obj.message.trim()) {
      return obj.message;
    }
    if (obj.error) {
      return parseErrorMessage(obj.error);
    }
    try {
      const serialized = JSON.stringify(error);
      if (serialized && serialized !== "{}") {
        return serialized;
      }
    } catch {
      // ignore circular JSON
    }
  }
  return "An unexpected server error occurred.";
}

const VALID_VOICES = new Set(["Zephyr", "Kore", "Puck", "Charon", "Fenrir"]);

function sanitizeVoice(voiceName: unknown): string {
  if (typeof voiceName === "string" && VALID_VOICES.has(voiceName)) {
    return voiceName;
  }
  return "Zephyr";
}

function mapThinkingLevel(level: unknown): ThinkingLevel {
  if (level === "LOW") return ThinkingLevel.LOW;
  if (level === "HIGH") return ThinkingLevel.HIGH;
  return ThinkingLevel.MEDIUM;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "4mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, hasKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post("/api/tts/preview", async (req, res) => {
    try {
      const voiceName = sanitizeVoice(req.body?.voiceName);
      const sampleText =
        typeof req.body?.sampleText === "string" && req.body.sampleText.trim()
          ? req.body.sampleText.trim().slice(0, 600)
          : "Hello, this is a live voice preview from Cadence Voice Studio.";
      const style =
        typeof req.body?.style === "string" && req.body.style.trim()
          ? req.body.style.trim().slice(0, 120)
          : "Warm, natural studio voice";

      const ai = createGeminiClient();
      const response = await ai.models.generateContent({
        model: "gemini-3.8-flash-lite-tts",
        contents: [
          {
            role: "user",
            parts: [
              {
                text: sampleText,
                speechMetadata: {
                  style,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

      if (!base64Audio) {
        res.status(502).json({ error: "No audio returned from TTS model." });
        return;
      }

      res.json({
        audioBase64: base64Audio,
        mimeType: "audio/wav",
        voiceName,
      });
    } catch (error) {
      const message = parseErrorMessage(error);
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/chat", async (req, res) => {
    try {
      const prompt =
        typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
      const history = Array.isArray(req.body?.history) ? req.body.history : [];
      const systemInstruction =
        typeof req.body?.systemInstruction === "string" &&
        req.body.systemInstruction.trim()
          ? req.body.systemInstruction.trim()
          : "You are Cadence, a warm and concise voice assistant. Respond naturally in plain spoken prose without markdown bullets.";
      const voiceName = sanitizeVoice(req.body?.voiceName);
      const includeAudio = Boolean(req.body?.includeAudio);

      if (!prompt) {
        res.status(400).json({ error: "Message text is required." });
        return;
      }

      const ai = createGeminiClient();
      const contents = [
        ...history
          .filter(
            (item: unknown): item is { role: string; text: string } =>
              Boolean(
                item &&
                  typeof item === "object" &&
                  "role" in item &&
                  "text" in item &&
                  typeof (item as { text: unknown }).text === "string"
              )
          )
          .slice(-12)
          .map((item: { role: string; text: string }) => ({
            role: item.role === "assistant" ? "model" : "user",
            parts: [{ text: item.text }],
          })),
        { role: "user", parts: [{ text: prompt }] },
      ];

      const textResponse = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents,
        config: {
          systemInstruction,
        },
      });

      const replyText = (textResponse.text ?? "").trim();
      if (!replyText) {
        res.status(502).json({ error: "Model returned an empty response." });
        return;
      }

      let audioBase64: string | undefined;
      if (includeAudio) {
        try {
          const ttsResponse = await ai.models.generateContent({
            model: "gemini-3.8-flash-lite-tts",
            contents: [
              {
                role: "user",
                parts: [
                  {
                    text: replyText.slice(0, 1200),
                    speechMetadata: {
                      style: "Natural, conversational spoken response",
                    },
                  },
                ],
              },
            ],
            config: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
            },
          });
          audioBase64 =
            ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        } catch {
          // Return text even if TTS synthesis fails
        }
      }

      res.json({
        text: replyText,
        audioBase64,
        mimeType: audioBase64 ? "audio/wav" : undefined,
      });
    } catch (error) {
      const message = parseErrorMessage(error);
      res.status(500).json({ error: message });
    }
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
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on("upgrade", (request, socket, head) => {
    const reqUrl = new URL(request.url || "/", `http://${request.headers.host}`);
    if (reqUrl.pathname === "/live") {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit("connection", ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on("connection", (clientWs) => {
    let liveSession: Awaited<ReturnType<GoogleGenAI["live"]["connect"]>> | null =
      null;
    let isClosing = false;
    let activeMode = "standard";

    const safeSend = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const cleanupSession = () => {
      if (isClosing) return;
      isClosing = true;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore close errors
        }
        liveSession = null;
      }
    };

    clientWs.on("message", async (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString()) as {
          type?: string;
          data?: string;
          text?: string;
          config?: {
            mode?: string;
            voiceName?: string;
            systemInstruction?: string;
            thinkingDepth?: string;
            targetLanguageCode?: string;
          };
        };

        if (msg.type === "start") {
          if (liveSession) {
            return;
          }

          const cfg = msg.config || {};
          activeMode =
            cfg.mode === "thinking" || cfg.mode === "translate"
              ? cfg.mode
              : "standard";
          const voiceName = sanitizeVoice(cfg.voiceName);
          const systemInstruction =
            typeof cfg.systemInstruction === "string" &&
            cfg.systemInstruction.trim()
              ? cfg.systemInstruction.trim()
              : "You are Cadence, a clear, natural voice conversation partner.";

          const ai = createGeminiClient();

          const onLiveMessage = (message: LiveServerMessage) => {
            const content = message.serverContent;

            if (content?.inputTranscription?.text) {
              safeSend({
                type: "inputTranscript",
                text: content.inputTranscription.text,
              });
            }

            if (content?.outputTranscription?.text) {
              safeSend({
                type: "outputTranscript",
                text: content.outputTranscription.text,
              });
            }

            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                safeSend({
                  type: "audio",
                  data: part.inlineData.data,
                });
              }
            }

            if (content?.interrupted) {
              safeSend({ type: "interrupted" });
            }

            if (content?.turnComplete) {
              safeSend({ type: "turnComplete" });
            }

            if (content?.interactionStatus) {
              safeSend({
                type: "interactionStatus",
                status:
                  content.interactionStatus === InteractionStatus.IN_PROGRESS
                    ? "IN_PROGRESS"
                    : "IDLE",
              });
            }
          };

          const callbacks = {
            onmessage: onLiveMessage,
            onerror: (err: unknown) => {
              safeSend({
                type: "error",
                message: parseErrorMessage(err),
              });
            },
            onclose: (event?: { reason?: string }) => {
              if (!isClosing) {
                safeSend({
                  type: "closed",
                  reason: event?.reason || "Live session ended.",
                });
              }
            },
          };

          if (activeMode === "translate") {
            const targetLanguageCode =
              typeof cfg.targetLanguageCode === "string" &&
              cfg.targetLanguageCode.trim()
                ? cfg.targetLanguageCode.trim()
                : "es";

            liveSession = await ai.live.connect({
              model: "gemini-3.5-live-translate-preview",
              config: {
                responseModalities: [Modality.AUDIO],
                inputAudioTranscription: {},
                outputAudioTranscription: {},
                translationConfig: {
                  targetLanguageCode,
                  echoTargetLanguage: false,
                },
              },
              callbacks,
            });
          } else if (activeMode === "thinking") {
            liveSession = await ai.live.connect({
              model: "gemini-3.8-live-extended-thinking",
              config: {
                responseModalities: [Modality.AUDIO],
                thinkingConfig: {
                  thinkingLevel: mapThinkingLevel(cfg.thinkingDepth),
                },
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName },
                  },
                },
                inputAudioTranscription: {},
                outputAudioTranscription: {},
                systemInstruction,
              },
              callbacks,
            });
          } else {
            liveSession = await ai.live.connect({
              model: "gemini-3.8-live",
              config: {
                responseModalities: [Modality.AUDIO],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName },
                  },
                },
                inputAudioTranscription: {},
                outputAudioTranscription: {},
                systemInstruction,
              },
              callbacks,
            });
          }

          if (isClosing) {
            cleanupSession();
            return;
          }

          safeSend({ type: "ready", mode: activeMode });
          return;
        }

        if (msg.type === "audio" && typeof msg.data === "string" && liveSession) {
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: "audio/pcm;rate=16000",
            },
          });
          return;
        }

        if (
          msg.type === "text" &&
          typeof msg.text === "string" &&
          msg.text.trim() &&
          liveSession &&
          activeMode !== "translate"
        ) {
          liveSession.sendRealtimeInput({
            text: msg.text.trim(),
          });
          return;
        }

        if (msg.type === "stop") {
          cleanupSession();
          safeSend({ type: "closed", reason: "Session stopped by user." });
        }
      } catch (error) {
        safeSend({
          type: "error",
          message: parseErrorMessage(error),
        });
      }
    });

    clientWs.on("close", () => {
      cleanupSession();
    });

    clientWs.on("error", () => {
      cleanupSession();
    });
  });

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Cadence Voice Studio listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
