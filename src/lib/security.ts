/**
 * CLOUD DYNASTY · MODEL COURIER
 * Security, Cryptography, Safe Payload Inspection & Audit Log Engine
 *
 * Uses exclusively Node.js built-in standard cryptographic primitives:
 *  - Ed25519 for manifest digital signatures
 *  - X25519 ECDH + HKDF-SHA256 + AES-256-GCM for E2E authenticated encryption
 *  - HMAC-SHA256 (verified via timingSafeEqual) for packet authentication
 *  - SHA-256 for full payload integrity verification
 *  - ReplayWindow for nonce/sequence replay rejection
 *  - Bounded zlib inflation & executable-header screening
 *
 * Never treats CRC-32 as cryptographic authentication.
 */

import crypto from "node:crypto";
import zlib from "node:zlib";
import { loadSnapshotSection, saveSnapshotSection } from "./storage.ts";
import { loadOrCreatePersistentIdentity } from "./keystore.ts";
import type { KeystoreMode } from "./keystore.ts";

export const MAX_DECOMPRESSED_BYTES = 16 * 1024 * 1024; // 16 MiB zip-bomb guard

export interface DeviceIdentity {
  deviceId: string;
  signingPublicKeyPem: string;
  signingPrivateKeyPem: string;
  signingFingerprint: string;
  kxPublicKeyPem: string;
  kxPrivateKeyPem: string;
  kxFingerprint: string;
  createdAt: string;
}

export interface SignedManifestEnvelope<T> {
  manifest: T;
  signerDeviceId: string;
  signerFingerprint: string;
  signingPublicKeyPem: string;
  algorithm: "Ed25519";
  signatureBase64: string;
  signedAt: string;
}

export interface EncryptedPayloadBundle {
  algorithm: "X25519-HKDF-SHA256-AES-256-GCM";
  senderEphemeralPublicKeyPem: string;
  saltBase64: string;
  ivBase64: string;
  authTagBase64: string;
  ciphertextBase64: string;
}

export interface PayloadSafetyReport {
  safe: boolean;
  detectedFormat: "CDMC" | "CDQ8" | "DELTA" | "RAW" | "REJECTED";
  reasons: string[];
  byteLength: number;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  category: "security" | "transfer" | "registry" | "system";
  severity: "info" | "warn" | "error";
  action: string;
  detail: string;
}

const MAX_AUDIT_ENTRIES = 200;
const AUDIT_SECTION = "auditLogs";
const hydratedAudit = loadSnapshotSection<AuditLogEntry[]>(AUDIT_SECTION);
const auditLogs: AuditLogEntry[] = Array.isArray(hydratedAudit) ? hydratedAudit.slice(0, MAX_AUDIT_ENTRIES) : [];

export function recordAuditEvent(
  category: AuditLogEntry["category"],
  severity: AuditLogEntry["severity"],
  action: string,
  detail: string
): AuditLogEntry {
  const entry: AuditLogEntry = {
    id: `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`,
    timestamp: new Date().toISOString(),
    category,
    severity,
    action,
    detail,
  };
  auditLogs.unshift(entry);
  if (auditLogs.length > MAX_AUDIT_ENTRIES) {
    auditLogs.length = MAX_AUDIT_ENTRIES;
  }
  saveSnapshotSection(AUDIT_SECTION, auditLogs);
  return entry;
}

export function getAuditLogs(limit = 50): AuditLogEntry[] {
  return auditLogs.slice(0, Math.max(1, Math.min(MAX_AUDIT_ENTRIES, limit)));
}

export function exportAuditLogsCsv(): string {
  const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const rows = ["id,timestamp,category,severity,action,detail"];
  for (const e of auditLogs) {
    rows.push(
      [
        escape(e.id),
        escape(e.timestamp),
        escape(e.category),
        escape(e.severity),
        escape(e.action),
        escape(e.detail),
      ].join(",")
    );
  }
  return rows.join("\n");
}

function fingerprintPem(pem: string): string {
  return crypto.createHash("sha256").update(pem).digest("hex").slice(0, 16).toUpperCase();
}

export function generateDeviceIdentity(label = "node"): DeviceIdentity {
  const signKeys = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const kxKeys = crypto.generateKeyPairSync("x25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const signingFingerprint = fingerprintPem(signKeys.publicKey);
  const kxFingerprint = fingerprintPem(kxKeys.publicKey);

  return {
    deviceId: `${label}-${signingFingerprint.slice(0, 8).toLowerCase()}`,
    signingPublicKeyPem: signKeys.publicKey,
    signingPrivateKeyPem: signKeys.privateKey,
    signingFingerprint,
    kxPublicKeyPem: kxKeys.publicKey,
    kxPrivateKeyPem: kxKeys.privateKey,
    kxFingerprint,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Deterministic canonical JSON serialization for signing & verifying manifests.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`).join(",")}}`;
}

export function signManifest<T>(manifest: T, identity: DeviceIdentity): SignedManifestEnvelope<T> {
  const signedAt = new Date().toISOString();
  const payload = Buffer.from(canonicalJson({ manifest, signedAt, signerDeviceId: identity.deviceId }), "utf-8");
  const signature = crypto.sign(null, payload, identity.signingPrivateKeyPem);
  return {
    manifest,
    signerDeviceId: identity.deviceId,
    signerFingerprint: identity.signingFingerprint,
    signingPublicKeyPem: identity.signingPublicKeyPem,
    algorithm: "Ed25519",
    signatureBase64: signature.toString("base64"),
    signedAt,
  };
}

export function verifyManifestSignature<T>(envelope: SignedManifestEnvelope<T>): boolean {
  try {
    const payload = Buffer.from(
      canonicalJson({
        manifest: envelope.manifest,
        signedAt: envelope.signedAt,
        signerDeviceId: envelope.signerDeviceId,
      }),
      "utf-8"
    );
    const sig = Buffer.from(envelope.signatureBase64, "base64");
    return crypto.verify(null, payload, envelope.signingPublicKeyPem, sig);
  } catch {
    return false;
  }
}

/**
 * E2E authenticated encryption using ephemeral X25519 ECDH + HKDF-SHA256 + AES-256-GCM.
 */
export function encryptPayloadForRecipient(
  plaintext: Buffer,
  recipientKxPublicKeyPem: string
): EncryptedPayloadBundle {
  const eph = crypto.generateKeyPairSync("x25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const sharedSecret = crypto.diffieHellman({
    privateKey: crypto.createPrivateKey(eph.privateKey),
    publicKey: crypto.createPublicKey(recipientKxPublicKeyPem),
  });
  const salt = crypto.randomBytes(16);
  const derivedKey = Buffer.from(
    crypto.hkdfSync("sha256", sharedSecret, salt, Buffer.from("cdmc-v2-aes-gcm", "ascii"), 32)
  );
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", derivedKey, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    algorithm: "X25519-HKDF-SHA256-AES-256-GCM",
    senderEphemeralPublicKeyPem: eph.publicKey,
    saltBase64: salt.toString("base64"),
    ivBase64: iv.toString("base64"),
    authTagBase64: authTag.toString("base64"),
    ciphertextBase64: ciphertext.toString("base64"),
  };
}

export function decryptPayloadFromSender(
  bundle: EncryptedPayloadBundle,
  recipientKxPrivateKeyPem: string
): Buffer {
  const sharedSecret = crypto.diffieHellman({
    privateKey: crypto.createPrivateKey(recipientKxPrivateKeyPem),
    publicKey: crypto.createPublicKey(bundle.senderEphemeralPublicKeyPem),
  });
  const salt = Buffer.from(bundle.saltBase64, "base64");
  const derivedKey = Buffer.from(
    crypto.hkdfSync("sha256", sharedSecret, salt, Buffer.from("cdmc-v2-aes-gcm", "ascii"), 32)
  );
  const iv = Buffer.from(bundle.ivBase64, "base64");
  const authTag = Buffer.from(bundle.authTagBase64, "base64");
  const ciphertext = Buffer.from(bundle.ciphertextBase64, "base64");

  const decipher = crypto.createDecipheriv("aes-256-gcm", derivedKey, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function deriveSessionMacKey(secretSeed?: Buffer): Buffer {
  if (secretSeed && secretSeed.length >= 16) {
    return crypto.createHash("sha256").update(secretSeed).digest();
  }
  return crypto.randomBytes(32);
}

/**
 * Computes a truncated 48-bit (12 hex chars) HMAC-SHA256 tag for constrained SMS frames.
 * Full-payload integrity is always additionally protected by SHA-256 + Ed25519 + AES-GCM tag.
 */
export function computePacketMac(macKey: Buffer, signingText: string): string {
  return crypto
    .createHmac("sha256", macKey)
    .update(signingText, "ascii")
    .digest("hex")
    .slice(0, 12)
    .toUpperCase();
}

export function verifyPacketMac(macKey: Buffer, signingText: string, providedHex: string): boolean {
  const expected = Buffer.from(computePacketMac(macKey, signingText), "ascii");
  const actual = Buffer.from(providedHex.toUpperCase(), "ascii");
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export class ReplayWindow {
  private seen: Set<string> = new Set();
  private maxEntries: number;

  constructor(maxEntries = 100_000) {
    this.maxEntries = maxEntries;
  }

  checkAndMark(transferId: string, seq: number, nonceHex: string): { ok: boolean; reason?: string } {
    const key = `${transferId}:${seq}:${nonceHex.toUpperCase()}`;
    if (this.seen.has(key)) {
      return { ok: false, reason: `Replay detected for transfer=${transferId} seq=${seq}` };
    }
    if (this.seen.size >= this.maxEntries) {
      const oldest = this.seen.values().next().value;
      if (oldest) this.seen.delete(oldest);
    }
    this.seen.add(key);
    return { ok: true };
  }

  size(): number {
    return this.seen.size;
  }
}

export function safeInflate(
  compressed: Buffer,
  maxOutputLength: number = MAX_DECOMPRESSED_BYTES
): Buffer {
  return zlib.inflateSync(compressed, { maxOutputLength });
}

/**
 * Screens untrusted recovered buffers for executable signatures and malformed headers.
 */
export function inspectPayloadSafety(data: Buffer): PayloadSafetyReport {
  const reasons: string[] = [];

  if (data.length >= 4) {
    // Reject ELF executables
    if (data[0] === 0x7f && data[1] === 0x45 && data[2] === 0x4c && data[3] === 0x46) {
      reasons.push("Rejected ELF executable binary header");
      return { safe: false, detectedFormat: "REJECTED", reasons, byteLength: data.length };
    }
    // Reject PE/MZ executables
    if (data[0] === 0x4d && data[1] === 0x5a) {
      reasons.push("Rejected Windows PE/MZ executable header");
      return { safe: false, detectedFormat: "REJECTED", reasons, byteLength: data.length };
    }
    // Reject Mach-O binaries
    const m32 = data.readUInt32BE(0);
    if (m32 === 0xfeedface || m32 === 0xfeedfacf || m32 === 0xcafebabe) {
      reasons.push("Rejected Mach-O / Java class binary header");
      return { safe: false, detectedFormat: "REJECTED", reasons, byteLength: data.length };
    }
    // Reject shell scripts
    if (data[0] === 0x23 && data[1] === 0x21) {
      reasons.push("Rejected executable shebang script header");
      return { safe: false, detectedFormat: "REJECTED", reasons, byteLength: data.length };
    }

    const magic = data.subarray(0, 4).toString("ascii");
    if (magic === "CDMC" || magic === "CDQ8") {
      if (data.length < 20) {
        reasons.push(`Truncated ${magic} model header`);
        return { safe: false, detectedFormat: "REJECTED", reasons, byteLength: data.length };
      }
      const latent = data.readUInt32LE(8);
      const hidden = data.readUInt32LE(12);
      const imgSize = data.readUInt32LE(16);
      if (latent > 4096 || hidden > 8192 || (imgSize !== 32 && imgSize !== 64 && imgSize !== 128)) {
        reasons.push(`Suspicious tensor dimensions (${latent}, ${hidden}, ${imgSize})`);
        return { safe: false, detectedFormat: "REJECTED", reasons, byteLength: data.length };
      }
      return { safe: true, detectedFormat: magic, reasons: [], byteLength: data.length };
    }
  }

  return { safe: true, detectedFormat: "RAW", reasons: [], byteLength: data.length };
}

export function timingSafeSha256Match(expectedHex: string, actualHex: string): boolean {
  const a = Buffer.from(expectedHex.trim().toLowerCase(), "ascii");
  const b = Buffer.from(actualHex.trim().toLowerCase(), "ascii");
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

// Persistent device identities (env PEM override -> 0600 file keystore -> ephemeral memory fallback)
const _senderStored = loadOrCreatePersistentIdentity("sender", "dynasty-sender", {
  signEnvName: "COURIER_SIGNING_PRIVATE_KEY_PEM",
  kxEnvName: "COURIER_KX_PRIVATE_KEY_PEM",
});
const _receiverStored = loadOrCreatePersistentIdentity("receiver", "dynasty-receiver");

export const senderIdentity: DeviceIdentity = {
  deviceId: _senderStored.deviceId,
  signingPublicKeyPem: _senderStored.signingPublicKeyPem,
  signingPrivateKeyPem: _senderStored.signingPrivateKeyPem,
  signingFingerprint: _senderStored.signingFingerprint,
  kxPublicKeyPem: _senderStored.kxPublicKeyPem,
  kxPrivateKeyPem: _senderStored.kxPrivateKeyPem,
  kxFingerprint: _senderStored.kxFingerprint,
  createdAt: _senderStored.createdAt,
};

export const receiverIdentity: DeviceIdentity = {
  deviceId: _receiverStored.deviceId,
  signingPublicKeyPem: _receiverStored.signingPublicKeyPem,
  signingPrivateKeyPem: _receiverStored.signingPrivateKeyPem,
  signingFingerprint: _receiverStored.signingFingerprint,
  kxPublicKeyPem: _receiverStored.kxPublicKeyPem,
  kxPrivateKeyPem: _receiverStored.kxPrivateKeyPem,
  kxFingerprint: _receiverStored.kxFingerprint,
  createdAt: _receiverStored.createdAt,
};

export function getKeystoreStatus(): {
  senderSource: KeystoreMode;
  receiverSource: KeystoreMode;
  senderFingerprint: string;
  receiverFingerprint: string;
} {
  return {
    senderSource: _senderStored.source,
    receiverSource: _receiverStored.source,
    senderFingerprint: senderIdentity.signingFingerprint,
    receiverFingerprint: receiverIdentity.signingFingerprint,
  };
}
