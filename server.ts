import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const MAX_METADATA_HEADER_LENGTH = 8 * 1024;

function resolvePort(rawPort: string | undefined): number {
  if (rawPort === undefined || rawPort.trim() === "") {
    return 3000;
  }

  if (!/^\d+$/.test(rawPort)) {
    throw new Error(`PORT debe ser un nÃºmero entero entre 1 y 65535; se recibiÃ³ "${rawPort}".`);
  }

  const port = Number(rawPort);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT debe estar entre 1 y 65535; se recibiÃ³ "${rawPort}".`);
  }

  return port;
}

const PORT = resolvePort(process.env.PORT);

app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ limit: "100kb", extended: true }));

const audioBodyParser = express.raw({
  type: "application/octet-stream",
  limit: MAX_AUDIO_BYTES,
});

class RequestValidationError extends Error {}

function getAudioPayload(req: express.Request) {
  const mimeType = req.get("x-audio-mime-type")?.trim();
  if (!mimeType || !/^audio\/[a-z0-9][a-z0-9.+-]*$/i.test(mimeType)) {
    throw new RequestValidationError("Falta un tipo MIME de audio vÃ¡lido.");
  }

  if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
    throw new RequestValidationError("Faltan los datos del archivo de audio.");
  }

  return {
    fileData: req.body.toString("base64"),
    mimeType,
  };
}

function decodeMetadataHeader<T>(req: express.Request, name: string, fallback: T): T {
  const encoded = req.get(name);
  if (!encoded) {
    return fallback;
  }

  if (
    encoded.length > MAX_METADATA_HEADER_LENGTH ||
    encoded.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)
  ) {
    throw new RequestValidationError(`El encabezado ${name} no es vÃ¡lido o es demasiado grande.`);
  }

  try {
    return JSON.parse(Buffer.from(encoded, "base64").toString("utf8")) as T;
  } catch {
    throw new RequestValidationError(`El encabezado ${name} no contiene metadatos vÃ¡lidos.`);
  }
}

function sendEndpointError(res: express.Response, error: unknown, fallbackMessage: string) {
  if (error instanceof RequestValidationError) {
    return res.status(400).json({ error: error.message });
  }

  const message = error instanceof Error ? error.message : fallbackMessage;
  return res.status(500).json({ error: message || fallbackMessage });
}

function isTransientNetworkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const cause = error instanceof Error && "cause" in error ? String(error.cause) : "";
  return /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ECONNREFUSED/i.test(`${message} ${cause}`);
}

async function withOpenAIRetry<T>(operation: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try { return await operation(); }
    catch (error) {
      lastError = error;
      if (!isTransientNetworkError(error) || attempt === 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }
  throw lastError;
}
function getOpenAIKey() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY no est? configurada. Agr?gala en el archivo .env.");
  }
  return apiKey;
}

async function transcribeWithOpenAI(fileData: string, mimeType: string, additionalPrompt: string) {
  const form = new FormData();
  form.append("file", new Blob([Buffer.from(fileData, "base64")], { type: mimeType }), "audio");
  form.append("model", "gpt-4o-transcribe-diarize");
  form.append("response_format", "diarized_json");
  form.append("chunking_strategy", "auto");
  form.append("language", "es");

  const response = await withOpenAIRetry(() => fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${getOpenAIKey()}` },
    body: form,
  }));

  if (!response.ok) {
    const details = await response.text();
    throw new Error(`OpenAI respondi? ${response.status}: ${details}`);
  }

  return response.json() as Promise<{
    text?: string;
    segments?: Array<{ speaker?: string; start?: number; text?: string }>;
  }>;
}

// REST Endpoints

// 1. Health & Configuration Status Check
app.get("/api/health", (req, res) => {
  const hasKey = !!process.env.OPENAI_API_KEY;
  res.json({
    status: "ok",
    hasApiKey: hasKey,
    message: hasKey ? "API de OpenAI lista y configurada." : "Falta configurar OPENAI_API_KEY.",
  });
});

// OpenAI's transcription endpoint does not expose a token-count preview.
app.post("/api/count-tokens", audioBodyParser, (req, res) => {
  res.status(501).json({ error: "OpenAI no ofrece conteo previo de tokens de audio; la transcripci?n se cobra seg?n el uso real." });
});

function formatTimestamp(seconds: number): string {
  const totalSeconds = Math.max(0, Math.round(seconds));
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

// 3. Audio transcription endpoint with OpenAI speaker diarization
app.post("/api/transcribe", audioBodyParser, async (req, res) => {
  try {
    const { fileData, mimeType } = getAudioPayload(req);
    const additionalPrompt = decodeMetadataHeader<unknown>(req, "x-additional-prompt", "");
    if (typeof additionalPrompt !== "string" || additionalPrompt.length > 4000) {
      throw new RequestValidationError("Las instrucciones adicionales no son v?lidas o son demasiado largas.");
    }

    const transcription = await transcribeWithOpenAI(fileData, mimeType, additionalPrompt);
    const segments = (transcription.segments ?? []).map((segment) => ({
      speaker: segment.speaker || "Hablante",
      timestamp: formatTimestamp(segment.start ?? 0),
      text: segment.text || "",
    }));
    const speakers = [...new Set(segments.map((segment) => segment.speaker))];
    const text = transcription.text || segments.map((segment) => segment.text).join(" ");

    res.json({
      summary: text ? `Transcripci?n generada por OpenAI: ${text.slice(0, 500)}${text.length > 500 ? "?" : ""}` : "No se detect? texto en el audio.",
      speakers,
      segments,
    });
  } catch (error) {
    console.error("Error en transcripci?n con OpenAI:", error);
    sendEndpointError(res, error, "Ocurri? un error al procesar el audio con OpenAI.");
  }
});

app.use((error: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (error?.type === "entity.too.large") {
    return res.status(413).json({
      error: `El archivo de audio supera el lÃ­mite permitido de ${MAX_AUDIO_BYTES / 1024 / 1024} MB.`,
    });
  }

  next(error);
});

// Start server and configure SPA/dev bridges
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Servidor activo en el puerto ${PORT}`);
  });
}

startServer();


