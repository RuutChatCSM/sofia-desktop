/** @jsxImportSource react */
// Mic control beside Send. Idle: a mic button. Recording: a live level meter,
// the elapsed time, Cancel and Done. Transcribing: a quiet spinner. Enter
// finishes and Esc cancels while recording, wherever focus is.
import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router";
import { Check, LoaderCircle, Mic, X } from "lucide-react";

import { toast } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";
import { DICTATION_MAX_MS, useVoiceDictation, type DictationClip } from "./use-voice-dictation";

function errorCode(cause: unknown): string {
  return cause && typeof cause === "object" && "code" in cause && typeof cause.code === "string" ? cause.code : "";
}

function formatElapsed(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function DictationButton(props: {
  transcribe: (clip: DictationClip) => Promise<string>;
  onText: (text: string) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const navigate = useNavigate();
  // The floating dock is its own small window: settings belong to the main
  // window, so there the message stands on its own.
  const inDock = useLocation().pathname.startsWith("/dock");
  const dictation = useVoiceDictation({
    transcribe: props.transcribe,
    onText: props.onText,
    onError: (message, cause) => {
      const code = errorCode(cause);
      if (inDock) {
        toast.error(message);
      } else if (code === "voice_setup_required") {
        // Two ways in: the Sofia Cloud plan (no key to manage) or a personal key.
        toast.error("Set up voice dictation", {
          description: "Sign in to Sofia Cloud (voice is included with a plan), or add your own OpenAI key.",
          action: { label: "Sign in", onClick: () => void navigate("/settings/cloud-account") },
          cancel: { label: "Add a key", onClick: () => void navigate("/settings/environment") },
          duration: 12_000,
        });
      } else if (code === "sofia_cloud_auth_failed" || code === "sofia_cloud_plan_required") {
        toast.error(message, {
          action: { label: code === "sofia_cloud_auth_failed" ? "Sign in" : "See plans", onClick: () => void navigate("/settings/cloud-account") },
          duration: 12_000,
        });
      } else {
        toast.error(message);
      }
    },
  });
  const recording = dictation.status === "recording";

  useEffect(() => {
    if (!recording) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        dictation.cancel();
      } else if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        // Enter while dictating means "I'm done talking", never "send".
        event.preventDefault();
        event.stopPropagation();
        dictation.stop();
      }
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [dictation.cancel, dictation.stop, recording]);

  const size = props.compact ? "size-6" : "size-8";

  if (recording) {
    const nearLimit = dictation.elapsedMs > DICTATION_MAX_MS - 15_000;
    return (
      <div
        className={cn("flex items-center gap-1 rounded-full bg-red-2 pl-2.5 pr-0.5 text-red-11 ring-1 ring-red-5", props.compact ? "h-6" : "h-8")}
        role="status"
        aria-live="polite"
        aria-label="Listening. Press Enter to finish or Escape to cancel."
      >
        <span className="sofia-dictation-dot" aria-hidden="true" />
        <span
          ref={(element) => { dictation.meterRef.current = element; }}
          className="sofia-dictation-meter"
          aria-hidden="true"
        >
          {[0.55, 0.85, 1, 0.75, 0.5].map((weight, index) => (
            <span key={index} style={{ ["--bar-weight" as string]: weight }} />
          ))}
        </span>
        <span className={cn("min-w-[2.25rem] text-center text-[11px] font-medium tabular-nums", nearLimit && "font-semibold")}>
          {formatElapsed(dictation.elapsedMs)}
        </span>
        <button
          type="button"
          className={cn("inline-flex items-center justify-center rounded-full text-red-11 transition-colors hover:bg-red-4", props.compact ? "size-5" : "size-7")}
          aria-label="Cancel dictation"
          title="Cancel (Esc)"
          onClick={dictation.cancel}
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={cn("inline-flex items-center justify-center rounded-full bg-red-9 text-white transition-colors hover:bg-red-10", props.compact ? "size-5" : "size-7")}
          aria-label="Finish dictation"
          title="Done (Enter)"
          onClick={dictation.stop}
        >
          <Check className="size-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  const busy = dictation.status === "starting" || dictation.status === "transcribing";
  return (
    <button
      type="button"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full text-gray-11 transition-colors hover:bg-gray-3 hover:text-gray-12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-7 disabled:cursor-not-allowed disabled:opacity-50",
        size,
      )}
      aria-label={dictation.status === "transcribing" ? "Transcribing your recording" : "Dictate a message"}
      title={dictation.status === "transcribing" ? "Transcribing…" : "Dictate (speak your prompt)"}
      disabled={props.disabled || busy}
      onClick={() => void dictation.start()}
      data-dictation-button=""
    >
      {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}
    </button>
  );
}
