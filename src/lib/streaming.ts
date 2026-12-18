/**
 * CLOUD DYNASTY · MODEL COURIER
 * Bounded-Memory Streaming Compression & SMS Chunk Encoder
 *
 * Uses Node.js Transform streams (`zlib.createDeflate`) so arbitrarily large
 * model files can be compressed and packetized incrementally without loading
 * the entire checkpoint into RAM at once.
 */

import crypto from "node:crypto";
import { Readable } from "node:stream";
import zlib from "node:zlib";
import { MAX_PAYLOAD_CHARS, computeCrc, formatCrcHex } from "./protocol.ts";

export interface StreamEncodeResult {
  originalBytes: number;
  compressedBytes: number;
  sha256: string;
  chunkCount: number;
  maxChunkChars: number;
  sampleFrames: string[];
  peakPendingChars: number;
}

/**
 * Streams a Readable source through zlib level-9 compression and Base64 framing,
 * emitting each <=160-character SMS packet to `onPacket` with bounded memory.
 */
export async function streamEncodeToSms(
  source: Readable,
  options: {
    maxPayloadChars?: number;
    onPacket?: (packet: { seq: number; crcHex: string; payload: string; rawSms: string }) => void;
    sampleLimit?: number;
  } = {}
): Promise<StreamEncodeResult> {
  const maxPayload = options.maxPayloadChars ?? MAX_PAYLOAD_CHARS;
  const sampleLimit = options.sampleLimit ?? 5;
  const hash = crypto.createHash("sha256");

  let originalBytes = 0;
  let compressedBytes = 0;
  let seq = 0;
  let maxChunkChars = 0;
  let peakPendingChars = 0;
  const sampleFrames: string[] = [];

  // Carry-over byte buffer (0..2 bytes) to keep Base64 emission aligned to 3-byte triplets
  let byteRemainder = Buffer.alloc(0);
  let pendingB64 = "";

  const emitPayload = (payload: string) => {
    seq++;
    const crc = computeCrc(Buffer.from(payload, "ascii"));
    const crcHex = formatCrcHex(crc);
    const seqStr = String(seq).padStart(5, "0");
    // Total is unknown in a true single-pass stream; uses `00000` sentinel until manifest arrives
    const rawSms = `CD|${seqStr}/00000|${crcHex}|${payload}`;
    if (rawSms.length > maxChunkChars) maxChunkChars = rawSms.length;
    if (sampleFrames.length < sampleLimit) sampleFrames.push(rawSms);
    options.onPacket?.({ seq, crcHex, payload, rawSms });
  };

  const deflate = zlib.createDeflate({ level: 9 });

  await new Promise<void>((resolve, reject) => {
    source.on("data", (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      originalBytes += buf.length;
      hash.update(buf);
    });
    source.on("error", reject);
    deflate.on("error", reject);

    deflate.on("data", (compChunk: Buffer) => {
      compressedBytes += compChunk.length;
      const combined = byteRemainder.length > 0 ? Buffer.concat([byteRemainder, compChunk]) : compChunk;
      const alignedLen = Math.floor(combined.length / 3) * 3;
      if (alignedLen > 0) {
        pendingB64 += combined.subarray(0, alignedLen).toString("base64");
        if (pendingB64.length > peakPendingChars) peakPendingChars = pendingB64.length;
        while (pendingB64.length >= maxPayload) {
          emitPayload(pendingB64.slice(0, maxPayload));
          pendingB64 = pendingB64.slice(maxPayload);
        }
      }
      byteRemainder = Buffer.from(combined.subarray(alignedLen));
    });

    deflate.on("end", () => {
      if (byteRemainder.length > 0) {
        pendingB64 += byteRemainder.toString("base64");
      }
      while (pendingB64.length > 0) {
        emitPayload(pendingB64.slice(0, maxPayload));
        pendingB64 = pendingB64.slice(maxPayload);
      }
      resolve();
    });

    source.pipe(deflate);
  });

  return {
    originalBytes,
    compressedBytes,
    sha256: hash.digest("hex"),
    chunkCount: seq,
    maxChunkChars,
    sampleFrames,
    peakPendingChars,
  };
}
