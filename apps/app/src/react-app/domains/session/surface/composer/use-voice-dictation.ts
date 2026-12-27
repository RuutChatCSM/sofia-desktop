// Composer dictation: record a clip with the microphone, transcribe it once on
// stop, and hand the text to the composer. Nothing reaches the agent until the
// user sends. The live input level is written straight to a CSS variable on
// the meter element so recording never re-renders the composer per frame.
import { useCallback, useEffect, useRef, useState } from "react";

export type DictationClip = { audio: string; mimeType: string };
export type DictationStatus = "idle" | "starting" | "recording" | "transcribing";

/** Long enough for a detailed prompt; short enough to stay one request. */
export const DICTATION_MAX_MS = 5 * 60 * 1000;

const PREFERRED_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

function pickMimeType(): string {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return "";
  return PREFERRED_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < buffer.length; index += chunk) {
    binary += String.fromCharCode(...buffer.subarray(index, index + chunk));
  }
  return btoa(binary);
}

export function dictationSupported(): boolean {
  return typeof navigator !== "undefined"
    && Boolean(navigator.mediaDevices?.getUserMedia)
    && typeof MediaRecorder !== "undefined";
}

function describeMicError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Microphone access is blocked. Allow Sofia in System Settings → Privacy & Security → Microphone.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone was found.";
  if (name === "NotReadableError") return "The microphone is in use by another app.";
  return error instanceof Error && error.message ? error.message : "The microphone could not be started.";
}

export function useVoiceDictation(options: {
  transcribe: ((clip: DictationClip) => Promise<string>) | undefined;
  onText: (text: string) => void;
  /** `cause` is the thrown error when there is one (server errors carry a `code`). */
  onError: (message: string, cause?: unknown) => void;
}) {
  const [status, setStatus] = useState<DictationStatus>("idle");
  const [elapsedMs, setElapsedMs] = useState(0);
  const meterRef = useRef<HTMLElement | null>(null);
  const latest = useRef(options);
  latest.current = options;

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const frameRef = useRef<number | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const limitRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const discardRef = useRef(false);
  const startedAtRef = useRef(0);

  const releaseDevices = useCallback(() => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    if (tickRef.current !== null) clearInterval(tickRef.current);
    tickRef.current = null;
    if (limitRef.current !== null) clearTimeout(limitRef.current);
    limitRef.current = null;
    for (const track of streamRef.current?.getTracks() ?? []) track.stop();
    streamRef.current = null;
    void audioContextRef.current?.close().catch(() => undefined);
    audioContextRef.current = null;
    meterRef.current?.style.setProperty("--dictation-level", "0");
  }, []);

  const finish = useCallback(async (mimeType: string) => {
    const chunks = chunksRef.current;
    chunksRef.current = [];
    recorderRef.current = null;
    releaseDevices();
    if (discardRef.current || chunks.length === 0) {
      setStatus("idle");
      return;
    }
    const transcribe = latest.current.transcribe;
    if (!transcribe) {
      setStatus("idle");
      return;
    }
    setStatus("transcribing");
    try {
      const blob = new Blob(chunks, { type: mimeType || chunks[0]?.type || "audio/webm" });
      const text = (await transcribe({ audio: await blobToBase64(blob), mimeType: blob.type || "audio/webm" })).trim();
      if (text) latest.current.onText(text);
      else latest.current.onError("No speech was detected. Try again a little closer to the microphone.");
    } catch (error) {
      latest.current.onError(error instanceof Error && error.message ? error.message : "The recording could not be transcribed.", error);
    } finally {
      setStatus("idle");
    }
  }, [releaseDevices]);

  const stop = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    discardRef.current = false;
    recorder.stop();
  }, []);

  const cancel = useCallback(() => {
    const recorder = recorderRef.current;
    discardRef.current = true;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    else {
      releaseDevices();
      setStatus("idle");
    }
  }, [releaseDevices]);

  const start = useCallback(async () => {
    if (status !== "idle" || !latest.current.transcribe) return;
    if (!dictationSupported()) {
      latest.current.onError("Dictation is not available in this runtime.");
      return;
    }
    setStatus("starting");
    discardRef.current = false;
    chunksRef.current = [];
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      streamRef.current = stream;
      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 48_000 } : undefined);
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => { void finish(recorder.mimeType || mimeType); };
      recorder.start(1000);

      // Input level for the meter: RMS of the waveform, eased so it breathes
      // instead of flickering.
      const AudioContextCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioContextCtor) {
        const context = new AudioContextCtor();
        audioContextRef.current = context;
        const analyser = context.createAnalyser();
        analyser.fftSize = 512;
        context.createMediaStreamSource(stream).connect(analyser);
        const samples = new Uint8Array(analyser.fftSize);
        let level = 0;
        const sample = () => {
          analyser.getByteTimeDomainData(samples);
          let sum = 0;
          for (const value of samples) {
            const centered = (value - 128) / 128;
            sum += centered * centered;
          }
          const rms = Math.min(1, Math.sqrt(sum / samples.length) * 4);
          level = level * 0.7 + rms * 0.3;
          meterRef.current?.style.setProperty("--dictation-level", level.toFixed(3));
          frameRef.current = requestAnimationFrame(sample);
        };
        frameRef.current = requestAnimationFrame(sample);
      }

      startedAtRef.current = Date.now();
      setElapsedMs(0);
      tickRef.current = setInterval(() => setElapsedMs(Date.now() - startedAtRef.current), 250);
      limitRef.current = setTimeout(() => stop(), DICTATION_MAX_MS);
      setStatus("recording");
    } catch (error) {
      releaseDevices();
      recorderRef.current = null;
      setStatus("idle");
      latest.current.onError(describeMicError(error));
    }
  }, [finish, releaseDevices, status, stop]);

  // Never leave the microphone live behind an unmounted composer.
  useEffect(() => () => {
    discardRef.current = true;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    releaseDevices();
  }, [releaseDevices]);

  return { status, elapsedMs, meterRef, start, stop, cancel };
}
