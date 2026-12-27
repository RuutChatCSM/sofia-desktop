import { describe, expect, it } from "bun:test";

import { readVoiceDictationInput, transcribeVoiceDictation, transcribeWithSofiaCloud, VOICE_DICTATION_MODEL } from "./voice-transcribe.js";

const clip = Buffer.from("fake-opus-bytes").toString("base64");

describe("composer dictation", () => {
  it("accepts a base64 clip with a known audio type and drops codec parameters", () => {
    const input = readVoiceDictationInput({ audio: clip, mimeType: "audio/webm;codecs=opus", language: "en-US", prompt: "  sofia  " });
    expect(input.mimeType).toBe("audio/webm");
    expect(input.language).toBe("en");
    expect(input.prompt).toBe("sofia");
    expect(Buffer.from(input.audio).toString()).toBe("fake-opus-bytes");
  });

  it("rejects missing audio and unknown formats", () => {
    expect(() => readVoiceDictationInput({ mimeType: "audio/webm" })).toThrow();
    expect(() => readVoiceDictationInput({ audio: clip, mimeType: "video/mp4" })).toThrow();
    expect(() => readVoiceDictationInput(null)).toThrow();
  });

  it("posts the clip as multipart and returns trimmed text", async () => {
    let seen: { url: string; auth: string | null; model: unknown; file: unknown } | null = null;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      const form = init.body as FormData;
      seen = {
        url,
        auth: new Headers(init.headers).get("authorization"),
        model: form.get("model"),
        file: form.get("file"),
      };
      return new Response(JSON.stringify({ text: "  open the settings page \n" }), { status: 200 });
    }) as unknown as typeof fetch;
    const result = await transcribeVoiceDictation({
      apiKey: "sk-test",
      clip: readVoiceDictationInput({ audio: clip, mimeType: "audio/webm" }),
      fetchImpl,
    });
    expect(result).toEqual({ ok: true, text: "open the settings page", model: VOICE_DICTATION_MODEL });
    expect(seen!.url).toBe("https://api.openai.com/v1/audio/transcriptions");
    expect(seen!.auth).toBe("Bearer sk-test");
    expect(seen!.model).toBe(VOICE_DICTATION_MODEL);
    expect(seen!.file).toBeInstanceOf(Blob);
  });

  it("surfaces the provider's error message", async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ error: { message: "Invalid file format." } }), { status: 400 })) as unknown as typeof fetch;
    await expect(transcribeVoiceDictation({
      apiKey: "sk-test",
      clip: readVoiceDictationInput({ audio: clip, mimeType: "audio/webm" }),
      fetchImpl,
    })).rejects.toMatchObject({ message: "Invalid file format." });
  });
});

describe("Sofia Cloud dictation", () => {
  const config = { baseUrl: "https://inference.example.test", apiKey: "ow_inf_test" };
  const body = { audio: clip, mimeType: "audio/webm" };
  const reply = (status: number, payload: unknown) => (async () => new Response(JSON.stringify(payload), { status })) as never;

  it("uses the signed-in plan and returns the text", async () => {
    let seen: { url: string; auth: string | null } | null = null;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen = { url, auth: new Headers(init.headers).get("authorization") };
      return new Response(JSON.stringify({ ok: true, text: " hello ", model: "gpt-4o-mini-transcribe" }), { status: 200 });
    }) as never;
    const result = await transcribeWithSofiaCloud({ config, body, fetchImpl });
    expect(result).toEqual({ ok: true, text: "hello", model: "gpt-4o-mini-transcribe", source: "sofia-models" });
    expect(seen!.url).toBe("https://inference.example.test/voice/transcribe");
    expect(seen!.auth).toBe("Bearer ow_inf_test");
  });

  it("falls back to a personal key when cloud voice is unavailable", async () => {
    expect(await transcribeWithSofiaCloud({ config, body, fetchImpl: reply(503, { error: { message: "Managed voice is not configured." } }) })).toBeNull();
    expect(await transcribeWithSofiaCloud({ config, body, fetchImpl: reply(404, {}) })).toBeNull();
  });

  it("tells the user what to do on plan, limit and session problems", async () => {
    await expect(transcribeWithSofiaCloud({ config, body, fetchImpl: reply(429, { error: { message: "Your organization has reached its voice usage limit." } }) }))
      .rejects.toMatchObject({ status: 429, message: "Your organization has reached its voice usage limit." });
    await expect(transcribeWithSofiaCloud({ config, body, fetchImpl: reply(401, {}) }))
      .rejects.toMatchObject({ status: 401 });
    await expect(transcribeWithSofiaCloud({ config, body, fetchImpl: reply(402, {}) }))
      .rejects.toMatchObject({ status: 402 });
  });
});
