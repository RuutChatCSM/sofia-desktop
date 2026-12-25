// Composer dictation: one recorded clip in, its text out. Voice Mode is a live
// realtime conversation; dictation only fills the composer, so a single
// transcription request is enough and nothing is sent to the agent until the
// user presses Send.
import { ApiError } from "./errors.js";

export const VOICE_DICTATION_MODEL = "gpt-4o-mini-transcribe";
/** OpenAI accepts up to 25 MB per clip; base64 adds a third. */
export const VOICE_DICTATION_MAX_BASE64_LENGTH = 33 * 1024 * 1024;

const AUDIO_EXTENSION_BY_TYPE: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
};

export type VoiceDictationInput = { audio: Uint8Array<ArrayBuffer>; mimeType: string; language?: string; prompt?: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Validate the JSON body: base64 audio, a known audio type, optional ISO language. */
export function readVoiceDictationInput(body: unknown): VoiceDictationInput {
  if (!isRecord(body)) throw new ApiError(400, "invalid_payload", "Expected a JSON body");
  const audio = typeof body.audio === "string" ? body.audio.trim() : "";
  if (!audio) throw new ApiError(400, "invalid_payload", "audio is required");
  if (audio.length > VOICE_DICTATION_MAX_BASE64_LENGTH) {
    throw new ApiError(413, "voice_clip_too_large", "That recording is too long to transcribe. Keep dictation under about ten minutes.");
  }
  const mimeType = (typeof body.mimeType === "string" ? body.mimeType : "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (!AUDIO_EXTENSION_BY_TYPE[mimeType]) throw new ApiError(400, "invalid_payload", "Unsupported audio format");
  const language = typeof body.language === "string" && /^[a-z]{2}(-[A-Za-z]{2})?$/.test(body.language.trim())
    ? body.language.trim().slice(0, 2)
    : undefined;
  // A short hint (e.g. the workspace or file names in play) improves spelling of
  // technical words; it is capped so it can never carry the conversation.
  const prompt = typeof body.prompt === "string" && body.prompt.trim() ? body.prompt.trim().slice(0, 500) : undefined;
  const decoded = Buffer.from(audio, "base64");
  const audioBytes = new Uint8Array(new ArrayBuffer(decoded.byteLength));
  audioBytes.set(decoded);
  if (audioBytes.byteLength === 0) throw new ApiError(400, "invalid_payload", "audio is not valid base64");
  return { audio: audioBytes, mimeType, ...(language ? { language } : {}), ...(prompt ? { prompt } : {}) };
}

/** Send one clip to OpenAI's transcription endpoint and return its text. */
export async function transcribeVoiceDictation(input: {
  apiKey: string;
  clip: VoiceDictationInput;
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>;
  model?: string;
}): Promise<{ ok: true; text: string; model: string }> {
  const model = input.model ?? VOICE_DICTATION_MODEL;
  const form = new FormData();
  const extension = AUDIO_EXTENSION_BY_TYPE[input.clip.mimeType] ?? "webm";
  form.append("file", new Blob([input.clip.audio], { type: input.clip.mimeType }), `dictation.${extension}`);
  form.append("model", model);
  form.append("response_format", "json");
  if (input.clip.language) form.append("language", input.clip.language);
  if (input.clip.prompt) form.append("prompt", input.clip.prompt);

  const response = await input.fetchImpl("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${input.apiKey}` },
    body: form,
  });
  const raw = await response.text();
  let payload: unknown = null;
  try {
    payload = raw ? JSON.parse(raw) : null;
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const error = isRecord(payload) && isRecord(payload.error) ? payload.error : null;
    const message = typeof error?.message === "string" ? error.message : response.statusText;
    throw new ApiError(response.status === 401 ? 400 : 502, "voice_transcription_failed", message || "The recording could not be transcribed");
  }
  const text = isRecord(payload) && typeof payload.text === "string" ? payload.text.trim() : "";
  return { ok: true, text, model };
}

export type DictationFetch = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * Sofia Cloud dictation for signed-in users: the clip goes to the Sofia Models
 * broker, which transcribes with the platform key and bills the organisation's
 * plan. `null` means "cloud voice is not available here, try the user's own
 * key" (not configured on the broker, or an older broker without the route);
 * every other failure is the user's to see.
 */
export async function transcribeWithSofiaCloud(input: {
  config: { baseUrl: string; apiKey: string };
  body: Record<string, unknown>;
  fetchImpl: DictationFetch;
}): Promise<{ ok: true; text: string; model: string; source: "sofia-models" } | null> {
  const response = await input.fetchImpl(`${input.config.baseUrl}/voice/transcribe`, {
    method: "POST",
    headers: { Authorization: `Bearer ${input.config.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(input.body),
  });
  const raw = await response.text();
  let payload: unknown = null;
  try {
    payload = raw ? JSON.parse(raw) : null;
  } catch {
    payload = null;
  }
  if (response.status === 404 || response.status === 503) return null;
  if (!response.ok) {
    const error = isRecord(payload) && isRecord(payload.error) ? payload.error : null;
    const message = typeof error?.message === "string" ? error.message : "";
    if (response.status === 401) {
      throw new ApiError(401, "sofia_cloud_auth_failed", "Your Sofia Cloud session has expired. Sign in again to keep using voice.");
    }
    if (response.status === 402 || response.status === 403) {
      throw new ApiError(402, "sofia_cloud_plan_required", message || "Voice dictation is included with a Sofia Cloud plan. Upgrade to use it.");
    }
    if (response.status === 429) {
      throw new ApiError(429, "rate_limit_exceeded", message || "Your organization has reached its voice usage limit.");
    }
    throw new ApiError(502, "voice_transcription_failed", message || "Sofia Cloud could not transcribe the recording.");
  }
  const text = isRecord(payload) && typeof payload.text === "string" ? payload.text.trim() : "";
  const model = isRecord(payload) && typeof payload.model === "string" ? payload.model : VOICE_DICTATION_MODEL;
  return { ok: true, text, model, source: "sofia-models" };
}

/** Shown when neither Sofia Cloud nor a personal key can transcribe. */
export const VOICE_DICTATION_SETUP_MESSAGE =
  "Voice dictation needs Sofia Cloud or an OpenAI key. Sign in to Sofia Cloud (voice is included with a plan), or add your own OPENAI_API_KEY in Settings → Environment.";

