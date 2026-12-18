/**
 * CLOUD DYNASTY · MODEL COURIER
 * Persistent Keystore Provider (Ed25519 + X25519)
 *
 * Resolution order:
 *  1. Environment-provided PEMs (e.g. from Secrets Manager / Vault / K8s Secret)
 *  2. File-backed keystore (`<dataDir>/keys/<role>.json`, mode 0600 inside 0700 dir)
 *  3. Ephemeral in-memory fallback (when `COURIER_STORAGE=memory`)
 *
 * Zero hardcoded private keys or secrets.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getDataDir } from "./storage.ts";

export type KeystoreMode = "env" | "file-keystore" | "ephemeral-memory";

export interface StoredKeyMaterial {
  deviceId: string;
  signingPublicKeyPem: string;
  signingPrivateKeyPem: string;
  signingFingerprint: string;
  kxPublicKeyPem: string;
  kxPrivateKeyPem: string;
  kxFingerprint: string;
  createdAt: string;
  source: KeystoreMode;
}

function fingerprintPem(pem: string): string {
  return crypto.createHash("sha256").update(pem).digest("hex").slice(0, 16).toUpperCase();
}

function derivePublicFromPrivatePem(privatePem: string): string {
  const pub = crypto.createPublicKey(privatePem);
  return pub.export({ type: "spki", format: "pem" }).toString();
}

export function generateFreshKeyMaterial(
  label: string,
  source: KeystoreMode
): StoredKeyMaterial {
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
    source,
  };
}

function loadFromEnv(
  label: string,
  signEnvName: string,
  kxEnvName: string
): StoredKeyMaterial | null {
  const rawSign = process.env[signEnvName];
  const rawKx = process.env[kxEnvName];
  if (!rawSign || !rawKx) return null;
  try {
    const signingPrivateKeyPem = rawSign.replace(/\\n/g, "\n");
    const kxPrivateKeyPem = rawKx.replace(/\\n/g, "\n");
    const signingPublicKeyPem = derivePublicFromPrivatePem(signingPrivateKeyPem);
    const kxPublicKeyPem = derivePublicFromPrivatePem(kxPrivateKeyPem);
    const signingFingerprint = fingerprintPem(signingPublicKeyPem);
    const kxFingerprint = fingerprintPem(kxPublicKeyPem);
    return {
      deviceId: `${label}-${signingFingerprint.slice(0, 8).toLowerCase()}`,
      signingPublicKeyPem,
      signingPrivateKeyPem,
      signingFingerprint,
      kxPublicKeyPem,
      kxPrivateKeyPem,
      kxFingerprint,
      createdAt: new Date().toISOString(),
      source: "env",
    };
  } catch {
    return null;
  }
}

export function loadOrCreatePersistentIdentity(
  roleKey: string,
  label: string,
  options: {
    keysDir?: string;
    signEnvName?: string;
    kxEnvName?: string;
  } = {}
): StoredKeyMaterial {
  if (options.signEnvName && options.kxEnvName) {
    const envIdentity = loadFromEnv(label, options.signEnvName, options.kxEnvName);
    if (envIdentity) return envIdentity;
  }

  const useMemoryOnly = (process.env.COURIER_STORAGE || "file").toLowerCase() === "memory" && !options.keysDir;
  if (useMemoryOnly) {
    return generateFreshKeyMaterial(label, "ephemeral-memory");
  }

  const dir = path.resolve(options.keysDir || path.join(getDataDir(), "keys"));
  const safeRole = roleKey.replace(/[^a-zA-Z0-9_-]/g, "");
  const filePath = path.join(dir, `${safeRole}.json`);

  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8")) as Partial<StoredKeyMaterial>;
      if (
        parsed.signingPublicKeyPem &&
        parsed.signingPrivateKeyPem &&
        parsed.kxPublicKeyPem &&
        parsed.kxPrivateKeyPem
      ) {
        return {
          deviceId: parsed.deviceId || `${label}-${fingerprintPem(parsed.signingPublicKeyPem).slice(0, 8).toLowerCase()}`,
          signingPublicKeyPem: parsed.signingPublicKeyPem,
          signingPrivateKeyPem: parsed.signingPrivateKeyPem,
          signingFingerprint: fingerprintPem(parsed.signingPublicKeyPem),
          kxPublicKeyPem: parsed.kxPublicKeyPem,
          kxPrivateKeyPem: parsed.kxPrivateKeyPem,
          kxFingerprint: fingerprintPem(parsed.kxPublicKeyPem),
          createdAt: parsed.createdAt || new Date().toISOString(),
          source: "file-keystore",
        };
      }
    }

    const fresh = generateFreshKeyMaterial(label, "file-keystore");
    const tmpPath = path.join(dir, `.${safeRole}.json.tmp`);
    fs.writeFileSync(tmpPath, JSON.stringify(fresh, null, 2), { encoding: "utf-8", mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
    return fresh;
  } catch {
    return generateFreshKeyMaterial(label, "ephemeral-memory");
  }
}
