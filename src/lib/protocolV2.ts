/**
 * CLOUD DYNASTY · MODEL COURIER
 * Protocol v2 Core Engine — Backward Compatible with v1 (`CD|`) & Fountain (`CF|`)
 *
 * Frame format (<= 160 chars for SMS mode, adaptive for higher-MTU transports):
 *   CD2|<transferId:6hex>|<seq>/<total>|<flags:2hex>|<nonce:6hex>|<base64-payload>|<mac12>
 *
 * Capabilities:
 *  - Protocol versioning & transfer ID scoping
 *  - Dynamic packet flags (ENC, AUTH, DELTA, INT8, PRIORITY, PARITY)
 *  - Adaptive payload sizing per transport MTU
 *  - Out-of-order reassembly & duplicate detection
 *  - HMAC-SHA256 packet authentication + replay nonce protection
 *  - Selective ACK (SACK) bitmaps & missing-range calculation
 *  - Resumable transfer checkpoints (serialize/deserialize JSON state)
 *  - Bounded zlib decompression
 */

import crypto from "node:crypto";
import zlib from "node:zlib";
import { SMS_MAX_CHARS } from "./protocol.ts";
import {
  ReplayWindow,
  computePacketMac,
  safeInflate,
  verifyPacketMac,
} from "./security.ts";

export const FLAG_ENCRYPTED = 0x01;
export const FLAG_AUTHENTICATED = 0x02;
export const FLAG_DELTA = 0x04;
export const FLAG_INT8 = 0x08;
export const FLAG_PRIORITY = 0x10;
export const FLAG_PARITY = 0x20;

export interface PacketV2 {
  version: "CD2";
  transferId: string;
  seq: number;
  total: number;
  flags: number;
  nonceHex: string;
  payload: string;
  macHex: string;
  rawFrame: string;
}

export interface RetryPolicy {
  maxRetries: number;
  baseBackoffMs: number;
  timeoutMs: number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxRetries: 5,
  baseBackoffMs: 1200,
  timeoutMs: 30_000,
};

export interface TransferCheckpointV2 {
  version: "CD2";
  transferId: string;
  modelId: string;
  total: number;
  flags: number;
  sha256: string;
  receivedPackets: Array<{ seq: number; nonceHex: string; payload: string; macHex: string }>;
  duplicatesIgnored: number;
  authFailures: number;
  replayRejected: number;
  savedAt: string;
}

export function detectProtocolVersion(line: string): "v1" | "fountain" | "v2" | "unknown" {
  const t = line.trim();
  if (t.startsWith("CD2|")) return "v2";
  if (t.startsWith("CF|")) return "fountain";
  if (t.startsWith("CD|")) return "v1";
  return "unknown";
}

function buildSigningString(
  transferId: string,
  seq: number,
  total: number,
  flagsHex: string,
  nonceHex: string,
  payload: string
): string {
  return `CD2|${transferId}|${seq}/${total}|${flagsHex}|${nonceHex}|${payload}`;
}

export function formatPacketV2(packet: Omit<PacketV2, "version" | "rawFrame">): string {
  const flagsHex = (packet.flags & 0xff).toString(16).toUpperCase().padStart(2, "0");
  const core = buildSigningString(
    packet.transferId,
    packet.seq,
    packet.total,
    flagsHex,
    packet.nonceHex.toUpperCase(),
    packet.payload
  );
  return `${core}|${packet.macHex.toUpperCase()}`;
}

export function parsePacketV2(rawFrame: string): PacketV2 | null {
  const trimmed = rawFrame.trim();
  if (!trimmed.startsWith("CD2|")) return null;
  const parts = trimmed.split("|");
  if (parts.length !== 7) return null;
  const transferId = parts[1];
  const [seqStr, totalStr] = parts[2].split("/");
  const seq = Number.parseInt(seqStr, 10);
  const total = Number.parseInt(totalStr, 10);
  const flags = Number.parseInt(parts[3], 16);
  const nonceHex = parts[4];
  const payload = parts[5];
  const macHex = parts[6];

  if (
    !transferId ||
    !Number.isFinite(seq) ||
    !Number.isFinite(total) ||
    seq < 1 ||
    total < 1 ||
    seq > total ||
    !Number.isFinite(flags) ||
    !nonceHex ||
    !macHex
  ) {
    return null;
  }

  return {
    version: "CD2",
    transferId,
    seq,
    total,
    flags,
    nonceHex: nonceHex.toUpperCase(),
    payload,
    macHex: macHex.toUpperCase(),
    rawFrame: trimmed,
  };
}

/**
 * Computes optimal Base64 payload chars for a given transport MTU.
 * For 160-char SMS: header+mac is ~44 chars -> 116 chars base64 (~87 raw bytes/SMS).
 */
export function computeAdaptivePayloadChars(maxFrameChars: number = SMS_MAX_CHARS): number {
  const overhead = 44; // CD2|123456|9999/9999|0B|ABCDEF|...|0123456789AB
  return Math.max(16, maxFrameChars - overhead);
}

export function encodeTransferV2(
  data: Buffer,
  options: {
    modelId: string;
    macKey: Buffer;
    flags?: number;
    maxFrameChars?: number;
    transferId?: string;
    skipCompression?: boolean;
  }
): {
  transferId: string;
  sha256: string;
  compressedSize: number;
  packets: PacketV2[];
  maxPayloadChars: number;
} {
  const transferId = options.transferId || crypto.randomBytes(3).toString("hex").toUpperCase();
  const flags = (options.flags ?? 0) | FLAG_AUTHENTICATED;
  const maxPayloadChars = computeAdaptivePayloadChars(options.maxFrameChars ?? SMS_MAX_CHARS);
  const blob = options.skipCompression ? data : zlib.deflateSync(data, { level: 9 });
  const b64 = blob.toString("base64");
  const sha256 = crypto.createHash("sha256").update(data).digest("hex");

  const payloads: string[] = [];
  for (let i = 0; i < b64.length; i += maxPayloadChars) {
    payloads.push(b64.slice(i, i + maxPayloadChars));
  }
  if (payloads.length === 0) payloads.push("");

  const total = payloads.length;
  const flagsHex = (flags & 0xff).toString(16).toUpperCase().padStart(2, "0");

  const packets: PacketV2[] = payloads.map((payload, idx) => {
    const seq = idx + 1;
    const nonceHex = crypto.randomBytes(3).toString("hex").toUpperCase();
    const signingText = buildSigningString(transferId, seq, total, flagsHex, nonceHex, payload);
    const macHex = computePacketMac(options.macKey, signingText);
    const rawFrame = `${signingText}|${macHex}`;
    return {
      version: "CD2",
      transferId,
      seq,
      total,
      flags,
      nonceHex,
      payload,
      macHex,
      rawFrame,
    };
  });

  return {
    transferId,
    sha256,
    compressedSize: blob.length,
    packets,
    maxPayloadChars,
  };
}

export interface IngestPacketResult {
  accepted: boolean;
  status: "accepted" | "duplicate" | "auth_failed" | "replay_rejected" | "invalid_transfer" | "malformed";
  reason?: string;
}

export interface SelectiveAckReport {
  transferId: string;
  receivedCount: number;
  total: number;
  complete: boolean;
  missingRanges: Array<[number, number]>;
  missingCount: number;
  bitmapBase64: string;
  duplicatesIgnored: number;
  authFailures: number;
  replayRejected: number;
}

export class TransferSessionV2 {
  readonly transferId: string;
  readonly modelId: string;
  readonly total: number;
  readonly flags: number;
  readonly expectedSha256: string;
  private macKey: Buffer;
  private received: Map<number, PacketV2> = new Map();
  private replayWindow = new ReplayWindow();
  private duplicatesIgnored = 0;
  private authFailures = 0;
  private replayRejected = 0;

  constructor(params: {
    transferId: string;
    modelId: string;
    total: number;
    flags: number;
    expectedSha256: string;
    macKey: Buffer;
  }) {
    this.transferId = params.transferId;
    this.modelId = params.modelId;
    this.total = params.total;
    this.flags = params.flags;
    this.expectedSha256 = params.expectedSha256;
    this.macKey = params.macKey;
  }

  ingest(rawOrPacket: string | PacketV2): IngestPacketResult {
    const pkt = typeof rawOrPacket === "string" ? parsePacketV2(rawOrPacket) : rawOrPacket;
    if (!pkt) {
      return { accepted: false, status: "malformed", reason: "Invalid CD2 frame syntax" };
    }
    if (pkt.transferId !== this.transferId || pkt.total !== this.total) {
      return {
        accepted: false,
        status: "invalid_transfer",
        reason: `Expected transfer ${this.transferId} (${this.total}), got ${pkt.transferId} (${pkt.total})`,
      };
    }

    const flagsHex = (pkt.flags & 0xff).toString(16).toUpperCase().padStart(2, "0");
    const signingText = buildSigningString(
      pkt.transferId,
      pkt.seq,
      pkt.total,
      flagsHex,
      pkt.nonceHex,
      pkt.payload
    );

    if (!verifyPacketMac(this.macKey, signingText, pkt.macHex)) {
      this.authFailures++;
      return {
        accepted: false,
        status: "auth_failed",
        reason: `HMAC-SHA256 verification failed on seq ${pkt.seq}`,
      };
    }

    const replay = this.replayWindow.checkAndMark(pkt.transferId, pkt.seq, pkt.nonceHex);
    if (!replay.ok) {
      this.replayRejected++;
      return { accepted: false, status: "replay_rejected", reason: replay.reason };
    }

    if (this.received.has(pkt.seq)) {
      this.duplicatesIgnored++;
      return { accepted: false, status: "duplicate", reason: `Duplicate packet seq ${pkt.seq}` };
    }

    this.received.set(pkt.seq, pkt);
    return { accepted: true, status: "accepted" };
  }

  getSelectiveAck(): SelectiveAckReport {
    const missingRanges: Array<[number, number]> = [];
    let rangeStart: number | null = null;
    const bitBytes = Buffer.alloc(Math.ceil(this.total / 8));

    for (let i = 1; i <= this.total; i++) {
      if (this.received.has(i)) {
        const byteIdx = Math.floor((i - 1) / 8);
        const bitIdx = (i - 1) % 8;
        bitBytes[byteIdx] |= 1 << bitIdx;
        if (rangeStart !== null) {
          missingRanges.push([rangeStart, i - 1]);
          rangeStart = null;
        }
      } else if (rangeStart === null) {
        rangeStart = i;
      }
    }
    if (rangeStart !== null) {
      missingRanges.push([rangeStart, this.total]);
    }

    return {
      transferId: this.transferId,
      receivedCount: this.received.size,
      total: this.total,
      complete: this.received.size === this.total,
      missingRanges,
      missingCount: this.total - this.received.size,
      bitmapBase64: bitBytes.toString("base64"),
      duplicatesIgnored: this.duplicatesIgnored,
      authFailures: this.authFailures,
      replayRejected: this.replayRejected,
    };
  }

  assemble(decompress = true): { data: Buffer; sha256: string; integrityOk: boolean } {
    if (this.received.size !== this.total) {
      const sack = this.getSelectiveAck();
      throw new Error(`Incomplete transfer: ${sack.missingCount} packet(s) missing`);
    }
    const parts: string[] = [];
    for (let i = 1; i <= this.total; i++) {
      parts.push(this.received.get(i)!.payload);
    }
    const rawBlob = Buffer.from(parts.join(""), "base64");
    const data = decompress ? safeInflate(rawBlob) : rawBlob;
    const sha256 = crypto.createHash("sha256").update(data).digest("hex");
    return {
      data,
      sha256,
      integrityOk: this.expectedSha256 ? sha256 === this.expectedSha256 : true,
    };
  }

  exportCheckpoint(): TransferCheckpointV2 {
    return {
      version: "CD2",
      transferId: this.transferId,
      modelId: this.modelId,
      total: this.total,
      flags: this.flags,
      sha256: this.expectedSha256,
      receivedPackets: Array.from(this.received.values())
        .sort((a, b) => a.seq - b.seq)
        .map((p) => ({
          seq: p.seq,
          nonceHex: p.nonceHex,
          payload: p.payload,
          macHex: p.macHex,
        })),
      duplicatesIgnored: this.duplicatesIgnored,
      authFailures: this.authFailures,
      replayRejected: this.replayRejected,
      savedAt: new Date().toISOString(),
    };
  }

  static fromCheckpoint(checkpoint: TransferCheckpointV2, macKey: Buffer): TransferSessionV2 {
    const session = new TransferSessionV2({
      transferId: checkpoint.transferId,
      modelId: checkpoint.modelId,
      total: checkpoint.total,
      flags: checkpoint.flags,
      expectedSha256: checkpoint.sha256,
      macKey,
    });
    const flagsHex = (checkpoint.flags & 0xff).toString(16).toUpperCase().padStart(2, "0");
    for (const rp of checkpoint.receivedPackets) {
      const signingText = buildSigningString(
        checkpoint.transferId,
        rp.seq,
        checkpoint.total,
        flagsHex,
        rp.nonceHex,
        rp.payload
      );
      session.ingest({
        version: "CD2",
        transferId: checkpoint.transferId,
        seq: rp.seq,
        total: checkpoint.total,
        flags: checkpoint.flags,
        nonceHex: rp.nonceHex,
        payload: rp.payload,
        macHex: rp.macHex,
        rawFrame: `${signingText}|${rp.macHex}`,
      });
    }
    return session;
  }
}
