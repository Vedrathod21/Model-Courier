/**
 * CLOUD DYNASTY · MODEL COURIER
 * Model-over-SMS Protocol Core (TypeScript / Node.js port of src/protocol.py)
 *
 * Beyond Boundaries, Beyond Time.
 * Protocol for distributing compressed AI model weights over SMS (160-char) or offline mesh networks.
 */

import crypto from "node:crypto";
import zlib from "node:zlib";

export const SMS_MAX_CHARS = 160;
export const MAX_HEADER_LEN = 32;
export const MAX_PAYLOAD_CHARS = SMS_MAX_CHARS - MAX_HEADER_LEN; // 128

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

/**
 * IEEE 802.3 CRC-32 matching Python's `zlib.crc32(data) & 0xFFFFFFFF`.
 */
export function computeCrc(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function formatCrcHex(crc: number): string {
  return (crc >>> 0).toString(16).toUpperCase().padStart(8, "0");
}

export interface ChunkData {
  seq: number;
  total: number;
  crc: number;
  payload: string;
  rawSms: string;
}

export class Chunk implements ChunkData {
  seq: number;
  total: number;
  crc: number;
  payload: string;
  rawSms: string;

  constructor(seq: number, total: number, crc: number, payload: string, rawSms = "") {
    this.seq = seq;
    this.total = total;
    this.crc = crc >>> 0;
    this.payload = payload;
    this.rawSms = rawSms;
  }

  toSms(): string {
    const seqStr = String(this.seq).padStart(5, "0");
    const totalStr = String(this.total).padStart(5, "0");
    const crcHex = formatCrcHex(this.crc);
    const header = `CD|${seqStr}/${totalStr}|${crcHex}|`;
    this.rawSms = header + this.payload;
    if (this.rawSms.length > SMS_MAX_CHARS) {
      throw new Error(`SMS too long: ${this.rawSms.length}`);
    }
    return this.rawSms;
  }

  toJSON(): ChunkData {
    return {
      seq: this.seq,
      total: this.total,
      crc: this.crc,
      payload: this.payload,
      rawSms: this.rawSms || this.toSms(),
    };
  }

  static fromSms(sms: string): Chunk | null {
    const trimmed = sms.trim();
    if (!trimmed.startsWith("CD|")) {
      return null;
    }
    try {
      const parts = trimmed.split("|");
      if (parts.length < 4) {
        return null;
      }
      const seqTotal = parts[1].split("/");
      if (seqTotal.length !== 2) {
        return null;
      }
      const seq = Number.parseInt(seqTotal[0], 10);
      const total = Number.parseInt(seqTotal[1], 10);
      const crc = Number.parseInt(parts[2], 16);
      if (!Number.isFinite(seq) || !Number.isFinite(total) || !Number.isFinite(crc)) {
        return null;
      }
      const payload = parts.slice(3).join("|");
      return new Chunk(seq, total, crc >>> 0, payload, trimmed);
    } catch {
      return null;
    }
  }
}

export interface TransferManifest {
  modelId: string;
  originalSize: number;
  compressedSize: number;
  sha256: string;
  totalChunks: number;
  compression: string;
  encoding: string;
  version: string;
  brand: string;
}

export interface ReassembleStats {
  receivedChunks: number;
  totalChunks: number;
  originalSize: number;
  sha256: string;
}

export interface SmsEstimate {
  originalBytes: number;
  estCompressed: number;
  estB64: number;
  smsCount: number;
  estTimeHoursAt1SmsPerSec: number;
  note: string;
}

export class ModelCourier {
  maxPayloadChars: number;

  constructor(maxPayloadChars: number = MAX_PAYLOAD_CHARS) {
    this.maxPayloadChars = maxPayloadChars;
  }

  compress(data: Buffer, level = 9): Buffer {
    return zlib.deflateSync(data, { level });
  }

  decompress(data: Buffer): Buffer {
    return zlib.inflateSync(data);
  }

  computeSha256(data: Uint8Array): string {
    return crypto.createHash("sha256").update(data).digest("hex");
  }

  encodePayload(data: Buffer): string {
    return data.toString("base64");
  }

  decodePayload(text: string): Buffer {
    return Buffer.from(text, "base64");
  }

  chunkData(data: Buffer, modelId = "anonymous"): { manifest: TransferManifest; chunks: Chunk[] } {
    const originalSize = data.length;
    const compressed = this.compress(data, 9);
    const compressedSize = compressed.length;
    const sha256 = this.computeSha256(data);

    const b64 = this.encodePayload(compressed);
    const payloads: string[] = [];
    for (let i = 0; i < b64.length; i += this.maxPayloadChars) {
      payloads.push(b64.slice(i, i + this.maxPayloadChars));
    }
    const total = payloads.length;

    const chunks: Chunk[] = [];
    for (let i = 0; i < payloads.length; i++) {
      const payload = payloads[i];
      const crc = computeCrc(Buffer.from(payload, "ascii"));
      const chunk = new Chunk(i + 1, total, crc, payload);
      chunk.toSms();
      chunks.push(chunk);
    }

    const manifest: TransferManifest = {
      modelId,
      originalSize,
      compressedSize,
      sha256,
      totalChunks: total,
      compression: "zlib",
      encoding: "base64",
      version: "1.0",
      brand: "CLOUD DYNASTY MODEL COURIER",
    };

    return { manifest, chunks };
  }

  reassemble(chunks: Chunk[]): { data: Buffer; stats: ReassembleStats } {
    if (!chunks.length) {
      throw new Error("No chunks received");
    }

    const bySeq = new Map<number, Chunk>();
    for (const c of chunks) {
      const expectedCrc = computeCrc(Buffer.from(c.payload, "ascii"));
      if (expectedCrc !== c.crc >>> 0) {
        throw new Error(
          `CRC mismatch on chunk ${c.seq} (expected ${formatCrcHex(expectedCrc)}, got ${formatCrcHex(c.crc)})`
        );
      }
      bySeq.set(c.seq, c);
    }

    const total = chunks[0].total;
    const missing: number[] = [];
    for (let i = 1; i <= total; i++) {
      if (!bySeq.has(i)) {
        missing.push(i);
      }
    }
    if (missing.length > 0) {
      const preview = missing.slice(0, 10).join(", ");
      throw new Error(
        `Missing chunks: [${preview}${missing.length > 10 ? ", ..." : ""}] (${missing.length} of ${total} missing)`
      );
    }

    const parts: string[] = [];
    for (let i = 1; i <= total; i++) {
      parts.push(bySeq.get(i)!.payload);
    }
    const b64 = parts.join("");
    const compressed = this.decodePayload(b64);
    const original = this.decompress(compressed);

    const stats: ReassembleStats = {
      receivedChunks: bySeq.size,
      totalChunks: total,
      originalSize: original.length,
      sha256: this.computeSha256(original),
    };

    return { data: original, stats };
  }

  generateParityChunks(chunks: Chunk[], parityRatio = 0.1): Chunk[] {
    if (!chunks.length) {
      return [];
    }
    const nParity = Math.max(1, Math.floor(chunks.length * parityRatio));
    const parityChunks: Chunk[] = [];
    const groupSize = Math.max(2, Math.floor(chunks.length / nParity));

    for (let g = 0; g < nParity; g++) {
      const start = g * groupSize;
      const group = chunks.slice(start, start + groupSize);
      if (!group.length) {
        continue;
      }
      const xorBytes = Buffer.from(this.decodePayload(group[0].payload));
      for (let gi = 1; gi < group.length; gi++) {
        const pdata = this.decodePayload(group[gi].payload);
        const len = Math.min(xorBytes.length, pdata.length);
        for (let i = 0; i < len; i++) {
          xorBytes[i] ^= pdata[i];
        }
      }
      const pPayload = this.encodePayload(xorBytes).slice(0, this.maxPayloadChars);
      const pCrc = computeCrc(Buffer.from(pPayload, "ascii"));
      const pChunk = new Chunk(100000 + g + 1, chunks[0].total, pCrc, pPayload);
      pChunk.toSms();
      parityChunks.push(pChunk);
    }
    return parityChunks;
  }
}

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function simulateSmsLoss(chunks: Chunk[], lossRate = 0.05, seed = 42): Chunk[] {
  const rand = createSeededRandom(seed);
  return chunks.filter(() => rand() > lossRate);
}

export function estimateSmsCount(fileSizeBytes: number, compressionRatio = 0.6): SmsEstimate {
  const compressed = Math.floor(fileSizeBytes * compressionRatio);
  const b64Size = Math.floor((compressed * 4) / 3);
  const nSms = Math.ceil(b64Size / MAX_PAYLOAD_CHARS);
  return {
    originalBytes: fileSizeBytes,
    estCompressed: compressed,
    estB64: b64Size,
    smsCount: nSms,
    estTimeHoursAt1SmsPerSec: nSms / 3600,
    note: "Theoretical; real carriers rate-limit and charge per SMS",
  };
}
