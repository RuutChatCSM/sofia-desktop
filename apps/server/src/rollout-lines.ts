import { createReadStream } from "node:fs";
import { open } from "node:fs/promises";
import { StringDecoder } from "node:string_decoder";
import { createZstdDecompress } from "node:zlib";

export const MAX_ROLLOUT_LINE_CHARS = 64 * 1024 * 1024;

export class RolloutRecordTooLargeError extends Error {}

/**
 * Snapshot-length, chunked JSONL reads: never allocate the entire rollout and
 * never block the event loop. Rollouts reach hundreds of MB; a synchronous read
 * froze every SSE stream this server serves until it finished.
 */
export async function* readRolloutLines(path: string): AsyncGenerator<string> {
  const decoder = new StringDecoder("utf8");
  let pending = "";
  for await (const bytes of path.endsWith(".zst") ? expandedChunks(path) : fileChunks(path)) {
    const chunk = decoder.write(bytes);
    let start = 0;
    for (;;) {
      const end = chunk.indexOf("\n", start);
      const segment = end < 0 ? chunk.slice(start) : chunk.slice(start, end);
      if (pending.length + segment.length > MAX_ROLLOUT_LINE_CHARS) {
        throw new RolloutRecordTooLargeError("Session history contains a record exceeding the safe 64 Mi-character read limit.");
      }
      pending += segment;
      if (end < 0) break;
      yield pending;
      pending = "";
      start = end + 1;
    }
  }
  pending += decoder.end();
  if (pending) yield pending;
}

async function* fileChunks(path: string): AsyncGenerator<Buffer> {
  const handle = await open(path, "r");
  try {
    const size = (await handle.stat()).size;
    const buffer = Buffer.alloc(256 * 1024);
    let offset = 0;
    while (offset < size) {
      const { bytesRead: bytes } = await handle.read(buffer, 0, Math.min(buffer.length, size - offset), offset);
      if (!bytes) break;
      offset += bytes;
      yield buffer.subarray(0, bytes);
    }
  } finally {
    await handle.close();
  }
}

/** Codex compresses idle rollouts; a reader may stop after the first line. */
async function* expandedChunks(path: string): AsyncGenerator<Buffer> {
  const source = createReadStream(path);
  const expand = createZstdDecompress();
  source.on("error", (error) => expand.destroy(error));
  source.pipe(expand);
  try {
    for await (const chunk of expand) yield chunk as Buffer;
  } finally {
    source.destroy();
    expand.destroy();
  }
}
