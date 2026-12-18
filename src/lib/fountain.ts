/**
 * CLOUD DYNASTY · MODEL COURIER
 * LT Fountain Codes (Luby Transform Erasure Coding), Delta Compression & Int8 Quantization
 *
 * Enables reliable Model-over-SMS / offline mesh delivery under heavy packet loss
 * without requiring per-packet ARQ retransmissions.
 *
 * Fountain SMS wire format (<= 160 chars, GSM-safe ASCII):
 *   CF|<dropletId:05d>/<k:05d>|<deg:02d>|<CRC32:08X>|<base64-payload>
 *   Example: CF|00042/00120|03|A1B2C3D4|... (27-char header + 128-char b64 = 155 chars)
 */

import crypto from "node:crypto";
import zlib from "node:zlib";
import { SMS_MAX_CHARS, computeCrc, formatCrcHex } from "./protocol.ts";

export const FOUNTAIN_BLOCK_BYTES = 96; // 96 bytes -> 128 base64 chars -> 27 + 128 = 155 <= 160 chars
export const FOUNTAIN_HEADER_LEN = 27;

export interface FountainDroplet {
  dropletId: number;
  k: number;
  degree: number;
  crc: number;
  payload: string; // base64 of XORed 96-byte block
  rawSms: string;
}

export interface FountainManifest {
  k: number;
  blockSize: number;
  originalByteLength: number;
  compressedByteLength: number;
  sha256: string;
  encoding: "lt-fountain+zlib9+base64";
  headerBytes: number;
}

function createPrng(seed: number): () => number {
  let state = (seed ^ 0x9e3779b9) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic source-block index selection from dropletId alone.
 * Because receiver derives the exact same indices from dropletId + k,
 * zero index bytes need to be transmitted inside the 160-char SMS!
 */
export function selectDropletIndices(dropletId: number, k: number): number[] {
  if (k <= 1) return [0];
  const rand = createPrng(dropletId * 2654435761 + 1013904223);

  // Practical soliton-like degree distribution with guaranteed degree-1 seeds
  let degree: number;
  const r = rand();
  if (dropletId <= Math.max(2, Math.ceil(k * 0.08)) || r < 0.14) {
    degree = 1;
  } else if (r < 0.44) {
    degree = 2;
  } else if (r < 0.66) {
    degree = 3;
  } else if (r < 0.80) {
    degree = 4;
  } else if (r < 0.90) {
    degree = Math.min(k, 5 + Math.floor(rand() * 4));
  } else {
    degree = Math.min(k, 9 + Math.floor(rand() * Math.max(1, Math.min(12, Math.floor(k / 3)))));
  }
  degree = Math.max(1, Math.min(k, degree));

  const picked = new Set<number>();
  while (picked.size < degree) {
    picked.add(Math.floor(rand() * k));
  }
  return Array.from(picked).sort((a, b) => a - b);
}

export function formatDropletSms(droplet: Omit<FountainDroplet, "rawSms">): string {
  const idStr = String(droplet.dropletId).padStart(5, "0");
  const kStr = String(droplet.k).padStart(5, "0");
  const degStr = String(droplet.degree).padStart(2, "0");
  const crcHex = formatCrcHex(droplet.crc);
  const raw = `CF|${idStr}/${kStr}|${degStr}|${crcHex}|${droplet.payload}`;
  if (raw.length > SMS_MAX_CHARS) {
    throw new Error(`Fountain SMS exceeds ${SMS_MAX_CHARS} chars: ${raw.length}`);
  }
  return raw;
}

export function parseDropletSms(sms: string): FountainDroplet | null {
  const trimmed = sms.trim();
  if (!trimmed.startsWith("CF|")) return null;
  const parts = trimmed.split("|");
  if (parts.length !== 5) return null;
  const [idStr, kStr] = parts[1].split("/");
  const dropletId = Number.parseInt(idStr, 10);
  const k = Number.parseInt(kStr, 10);
  const degree = Number.parseInt(parts[2], 10);
  const crc = Number.parseInt(parts[3], 16);
  const payload = parts[4];
  if (
    !Number.isFinite(dropletId) ||
    !Number.isFinite(k) ||
    !Number.isFinite(degree) ||
    !Number.isFinite(crc)
  ) {
    return null;
  }
  return { dropletId, k, degree, crc: crc >>> 0, payload, rawSms: trimmed };
}

export function splitIntoBlocks(data: Buffer, blockSize = FOUNTAIN_BLOCK_BYTES): Buffer[] {
  const blocks: Buffer[] = [];
  if (data.length === 0) {
    blocks.push(Buffer.alloc(blockSize));
    return blocks;
  }
  for (let offset = 0; offset < data.length; offset += blockSize) {
    const block = Buffer.alloc(blockSize);
    data.copy(block, 0, offset, Math.min(data.length, offset + blockSize));
    blocks.push(block);
  }
  return blocks;
}

/**
 * Generates a single LT fountain droplet for the given source blocks and dropletId.
 */
export function encodeSingleDroplet(
  blocks: Buffer[],
  dropletId: number,
  blockSize = FOUNTAIN_BLOCK_BYTES
): FountainDroplet {
  const k = blocks.length;
  const indices = selectDropletIndices(dropletId, k);
  const xorBuf = Buffer.alloc(blockSize);
  for (const idx of indices) {
    const src = blocks[idx];
    for (let i = 0; i < blockSize; i++) {
      xorBuf[i] ^= src[i];
    }
  }
  const payload = xorBuf.toString("base64");
  const crc = computeCrc(Buffer.from(payload, "ascii"));
  const rawSms = formatDropletSms({ dropletId, k, degree: indices.length, crc, payload });
  return { dropletId, k, degree: indices.length, crc, payload, rawSms };
}

/**
 * Compresses payload with zlib level 9 and encodes `numDroplets` LT fountain SMS packets.
 * By default produces ~1.45x redundancy so peeling succeeds even under 20-25% packet loss.
 */
export function encodeFountainData(
  originalData: Buffer,
  redundancyRatio = 1.5,
  blockSize = FOUNTAIN_BLOCK_BYTES
): { manifest: FountainManifest; droplets: FountainDroplet[]; compressed: Buffer } {
  const compressed = zlib.deflateSync(originalData, { level: 9 });
  const blocks = splitIntoBlocks(compressed, blockSize);
  const k = blocks.length;
  const totalDroplets = Math.max(k + 8, Math.ceil(k * redundancyRatio));
  const droplets: FountainDroplet[] = [];
  for (let id = 1; id <= totalDroplets; id++) {
    droplets.push(encodeSingleDroplet(blocks, id, blockSize));
  }
  const manifest: FountainManifest = {
    k,
    blockSize,
    originalByteLength: originalData.length,
    compressedByteLength: compressed.length,
    sha256: crypto.createHash("sha256").update(originalData).digest("hex"),
    encoding: "lt-fountain+zlib9+base64",
    headerBytes: FOUNTAIN_HEADER_LEN,
  };
  return { manifest, droplets, compressed };
}

export interface DecoderResult {
  decodedBlocks: number;
  totalBlocks: number;
  complete: boolean;
  crcRejected: number;
  duplicatesIgnored: number;
  acceptedDroplets: number;
  activeEdges: number;
  recoveredData: Buffer | null;
  sha256: string | null;
  peeledEvents: Array<{ dropletId: number; blockIndex: number }>;
}

/**
 * Belief-propagation (peeling) LT Fountain decoder.
 * Recovers original compressed bytes from ANY sufficient subset of valid droplets.
 */
export class FountainDecoder {
  readonly k: number;
  readonly blockSize: number;
  readonly compressedLength: number;

  private solved: Map<number, Buffer> = new Map();
  private seenIds: Set<number> = new Set();
  private equations: Array<{ dropletId: number; indices: Set<number>; data: Buffer }> = [];
  private crcRejected = 0;
  private duplicatesIgnored = 0;
  private acceptedDroplets = 0;

  constructor(k: number, compressedLength: number, blockSize = FOUNTAIN_BLOCK_BYTES) {
    this.k = k;
    this.compressedLength = compressedLength;
    this.blockSize = blockSize;
  }

  private xorInPlace(target: Buffer, source: Buffer): void {
    const len = Math.min(target.length, source.length);
    for (let i = 0; i < len; i++) {
      target[i] ^= source[i];
    }
  }

  ingestDroplet(droplet: FountainDroplet): Array<{ dropletId: number; blockIndex: number }> {
    const peeled: Array<{ dropletId: number; blockIndex: number }> = [];
    if (this.seenIds.has(droplet.dropletId)) {
      this.duplicatesIgnored++;
      return peeled;
    }

    const expectedCrc = computeCrc(Buffer.from(droplet.payload, "ascii"));
    if (expectedCrc !== droplet.crc >>> 0) {
      this.crcRejected++;
      return peeled;
    }

    this.seenIds.add(droplet.dropletId);
    this.acceptedDroplets++;

    const data = Buffer.from(droplet.payload, "base64");
    const indices = new Set(selectDropletIndices(droplet.dropletId, this.k));

    // Substitute already-solved blocks immediately
    for (const idx of Array.from(indices)) {
      const known = this.solved.get(idx);
      if (known) {
        this.xorInPlace(data, known);
        indices.delete(idx);
      }
    }

    if (indices.size === 0) return peeled;

    this.equations.push({ dropletId: droplet.dropletId, indices, data });
    this.propagate(peeled);
    return peeled;
  }

  private propagate(peeled: Array<{ dropletId: number; blockIndex: number }>): void {
    const queue: number[] = [];
    for (const eq of this.equations) {
      if (eq.indices.size === 1) {
        const idx = eq.indices.values().next().value as number;
        if (!this.solved.has(idx)) {
          this.solved.set(idx, Buffer.from(eq.data));
          queue.push(idx);
          peeled.push({ dropletId: eq.dropletId, blockIndex: idx });
        }
        eq.indices.clear();
      }
    }

    while (queue.length > 0) {
      const solvedIdx = queue.shift()!;
      const solvedData = this.solved.get(solvedIdx)!;

      for (const eq of this.equations) {
        if (eq.indices.has(solvedIdx)) {
          this.xorInPlace(eq.data, solvedData);
          eq.indices.delete(solvedIdx);
          if (eq.indices.size === 1) {
            const nextIdx = eq.indices.values().next().value as number;
            if (!this.solved.has(nextIdx)) {
              this.solved.set(nextIdx, Buffer.from(eq.data));
              queue.push(nextIdx);
              peeled.push({ dropletId: eq.dropletId, blockIndex: nextIdx });
            }
            eq.indices.clear();
          }
        }
      }
    }

    // Prune resolved equations to keep memory small
    this.equations = this.equations.filter((eq) => eq.indices.size > 0);
  }

  getStatus(peeledEvents: Array<{ dropletId: number; blockIndex: number }> = []): DecoderResult {
    const complete = this.solved.size === this.k;
    let recoveredData: Buffer | null = null;
    let sha256: string | null = null;

    if (complete) {
      const assembled = Buffer.alloc(this.k * this.blockSize);
      for (let i = 0; i < this.k; i++) {
        this.solved.get(i)!.copy(assembled, i * this.blockSize);
      }
      const compressed = assembled.subarray(0, this.compressedLength);
      recoveredData = zlib.inflateSync(compressed);
      sha256 = crypto.createHash("sha256").update(recoveredData).digest("hex");
    }

    return {
      decodedBlocks: this.solved.size,
      totalBlocks: this.k,
      complete,
      crcRejected: this.crcRejected,
      duplicatesIgnored: this.duplicatesIgnored,
      acceptedDroplets: this.acceptedDroplets,
      activeEdges: this.equations.length,
      recoveredData,
      sha256,
      peeledEvents,
    };
  }
}

export function decodeFountainDroplets(
  droplets: FountainDroplet[],
  manifest: FountainManifest
): DecoderResult {
  const decoder = new FountainDecoder(
    manifest.k,
    manifest.compressedByteLength,
    manifest.blockSize
  );
  const allPeeled: Array<{ dropletId: number; blockIndex: number }> = [];
  for (const d of droplets) {
    const events = decoder.ingestDroplet(d);
    allPeeled.push(...events);
    if (decoder.getStatus().complete) break;
  }
  return decoder.getStatus(allPeeled);
}

/**
 * Byte-wise XOR delta compression relative to a shared base checkpoint.
 * Identical bytes become 0x00, which zlib level-9 compresses near-perfectly!
 */
export function computeDelta(base: Buffer, target: Buffer): Buffer {
  const len = Math.max(base.length, target.length);
  const delta = Buffer.alloc(4 + len);
  delta.writeUInt32LE(target.length, 0);
  for (let i = 0; i < target.length; i++) {
    const baseByte = i < base.length ? base[i] : 0;
    delta[4 + i] = target[i] ^ baseByte;
  }
  return delta;
}

export function applyDelta(base: Buffer, delta: Buffer): Buffer {
  if (delta.length < 4) {
    throw new Error("Invalid delta buffer (too short)");
  }
  const targetLen = delta.readUInt32LE(0);
  const out = Buffer.alloc(targetLen);
  for (let i = 0; i < targetLen; i++) {
    const baseByte = i < base.length ? base[i] : 0;
    const diffByte = 4 + i < delta.length ? delta[4 + i] : 0;
    out[i] = baseByte ^ diffByte;
  }
  return out;
}

/**
 * Symmetric Int8 quantization of a Float32 weight tensor (4x raw size reduction).
 * Header: 4 bytes scale (float32) + 4 bytes count (uint32) + count * 1 byte int8.
 */
export function quantizeWeightsInt8(
  weights: Float32Array,
  fixedScale?: number
): { quantized: Buffer; scale: number } {
  let scale = fixedScale && fixedScale > 0 ? fixedScale : 0;
  if (scale === 0) {
    let maxAbs = 0;
    for (let i = 0; i < weights.length; i++) {
      const v = Math.abs(weights[i]);
      if (v > maxAbs) maxAbs = v;
    }
    scale = maxAbs > 0 ? maxAbs / 127 : 1;
  }
  const buf = Buffer.alloc(8 + weights.length);
  buf.writeFloatLE(scale, 0);
  buf.writeUInt32LE(weights.length, 4);
  for (let i = 0; i < weights.length; i++) {
    const q = Math.max(-127, Math.min(127, Math.round(weights[i] / scale)));
    buf.writeInt8(q, 8 + i);
  }
  return { quantized: buf, scale };
}

export function dequantizeWeightsInt8(quantized: Buffer): Float32Array {
  const scale = quantized.readFloatLE(0);
  const count = quantized.readUInt32LE(4);
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = quantized.readInt8(8 + i) * scale;
  }
  return out;
}

export interface TransportComparison {
  channel: string;
  effectiveThroughput: string;
  smsEquivalentPerSec: string;
  transferTimeLabel: string;
  costOrNote: string;
}

export function buildTransportComparison(compressedBytes: number): TransportComparison[] {
  const b64Chars = Math.ceil((compressedBytes * 4) / 3);
  const smsPackets = Math.ceil(b64Chars / 128);
  const formatDur = (seconds: number) => {
    if (seconds < 60) return `${seconds.toFixed(1)} sec`;
    if (seconds < 3600) return `${(seconds / 60).toFixed(1)} min`;
    return `${(seconds / 3600).toFixed(1)} hrs`;
  };
  return [
    {
      channel: "Standard SMS (1 msg/s)",
      effectiveThroughput: "~96 B/s",
      smsEquivalentPerSec: "1 SMS/s",
      transferTimeLabel: formatDur(smsPackets / 1),
      costOrNote: "Universal reach; best for LoRA / delta updates",
    },
    {
      channel: "SMS Burst Gateway (5 msg/s)",
      effectiveThroughput: "~480 B/s",
      smsEquivalentPerSec: "5 SMS/s",
      transferTimeLabel: formatDur(smsPackets / 5),
      costOrNote: "Multi-sender relay pool / carrier bulk",
    },
    {
      channel: "LoRa Mesh (SF7, 5 kbps)",
      effectiveThroughput: "~500 B/s",
      smsEquivalentPerSec: "~5.2 pkt/s",
      transferTimeLabel: formatDur(compressedBytes / 500),
      costOrNote: "Zero-SIM community radio (2–10 km range)",
    },
    {
      channel: "Bluetooth LE Mesh",
      effectiveThroughput: "~40 KB/s",
      smsEquivalentPerSec: "~416 pkt/s",
      transferTimeLabel: formatDur(compressedBytes / 40_000),
      costOrNote: "Phone-to-phone store-and-forward hopping",
    },
    {
      channel: "Wi-Fi Direct (offline)",
      effectiveThroughput: "~5 MB/s",
      smsEquivalentPerSec: "~52,000 pkt/s",
      transferTimeLabel: formatDur(compressedBytes / 5_000_000),
      costOrNote: "Local village hub distribution",
    },
  ];
}
