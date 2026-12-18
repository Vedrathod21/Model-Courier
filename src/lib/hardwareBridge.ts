/**
 * CLOUD DYNASTY · MODEL COURIER
 * Pluggable Hardware Transport Bridge SDK & Registry
 *
 * Provides a standard, signed JSON webhook contract so future field bridges
 * (Android SMS Gateway, ESP32/Meshtastic LoRa, BLE Relay, Wi-Fi Direct daemon,
 * Satellite Ground Station) can connect cleanly without altering core protocol code.
 *
 * Note: Registering a bridge validates its URL safely and persists configuration.
 * No outbound network request is fired during registration.
 */

import crypto from "node:crypto";
import { loadSnapshotSection, saveSnapshotSection } from "./storage.ts";
import { senderIdentity, signManifest } from "./security.ts";

export type BridgeTransportType =
  | "sms-gateway"
  | "lora-meshtastic"
  | "ble-relay"
  | "wifi-direct"
  | "satellite-uplink"
  | "custom-webhook";

export interface TransportBridge {
  id: string;
  name: string;
  transport: BridgeTransportType;
  endpointUrl: string;
  maxFrameBytes: number;
  status: "registered" | "awaiting-hardware";
  createdAt: string;
  notes: string;
}

const VALID_TRANSPORTS: BridgeTransportType[] = [
  "sms-gateway",
  "lora-meshtastic",
  "ble-relay",
  "wifi-direct",
  "satellite-uplink",
  "custom-webhook",
];

const SECTION_KEY = "hardwareBridges";
const MAX_BRIDGES = 20;
const bridges = new Map<string, TransportBridge>();
let hydrated = false;

function hydrateBridges(): void {
  if (hydrated) return;
  hydrated = true;
  const saved = loadSnapshotSection<TransportBridge[]>(SECTION_KEY);
  if (Array.isArray(saved)) {
    for (const b of saved) {
      if (b && typeof b.id === "string" && typeof b.endpointUrl === "string") {
        bridges.set(b.id, b);
      }
    }
  }
}

function persistBridges(): void {
  saveSnapshotSection(SECTION_KEY, Array.from(bridges.values()));
}

/**
 * Validates bridge webhook URLs to prevent unsafe schemes, credential leaks,
 * and cloud metadata SSRF addresses.
 */
export function validateBridgeEndpointUrl(rawUrl: string): { ok: boolean; normalized?: string; reason?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { ok: false, reason: "Endpoint URL is required" };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "Invalid URL format" };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, reason: "Only https:// or http:// bridge endpoints are allowed" };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: "Embedded credentials in endpoint URL are forbidden" };
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "169.254.169.254" || host === "metadata.google.internal" || host === "0.0.0.0") {
    return { ok: false, reason: "Reserved metadata/wildcard host is not permitted" };
  }
  return { ok: true, normalized: parsed.toString() };
}

export function listBridges(): TransportBridge[] {
  hydrateBridges();
  return Array.from(bridges.values());
}

export function registerBridge(params: {
  name: string;
  transport: string;
  endpointUrl: string;
  maxFrameBytes?: number;
  notes?: string;
}): TransportBridge {
  hydrateBridges();
  if (bridges.size >= MAX_BRIDGES) {
    throw new Error(`Maximum of ${MAX_BRIDGES} registered bridges reached`);
  }
  const check = validateBridgeEndpointUrl(params.endpointUrl);
  if (!check.ok || !check.normalized) {
    throw new Error(check.reason || "Invalid bridge endpoint URL");
  }
  const transport: BridgeTransportType = VALID_TRANSPORTS.includes(params.transport as BridgeTransportType)
    ? (params.transport as BridgeTransportType)
    : "custom-webhook";

  const bridge: TransportBridge = {
    id: `brg_${Date.now().toString(36)}_${crypto.randomBytes(2).toString("hex")}`,
    name: params.name.trim().slice(0, 48) || `Bridge-${transport}`,
    transport,
    endpointUrl: check.normalized,
    maxFrameBytes: Math.max(64, Math.min(65536, Math.floor(Number(params.maxFrameBytes ?? 160)))),
    status: "awaiting-hardware",
    createdAt: new Date().toISOString(),
    notes: (params.notes || "").trim().slice(0, 160),
  };
  bridges.set(bridge.id, bridge);
  persistBridges();
  return bridge;
}

export function deleteBridge(id: string): boolean {
  hydrateBridges();
  const existed = bridges.delete(id);
  if (existed) persistBridges();
  return existed;
}

/**
 * Produces a standard Ed25519-signed dispatch envelope that any external
 * SMS/LoRa/BLE/Satellite bridge daemon can verify before transmitting packets.
 */
export function buildSignedBridgeEnvelope(params: {
  transport: BridgeTransportType;
  modelId: string;
  frames: string[];
  recipientDeviceId?: string;
}) {
  const safeFrames = params.frames.slice(0, 200).map((f) => String(f).slice(0, 256));
  const digest = crypto
    .createHash("sha256")
    .update(safeFrames.join("\n"), "utf-8")
    .digest("hex");

  const payload = {
    schema: "cdmc-bridge-dispatch/v1",
    dispatchId: `dsp_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`,
    transport: params.transport,
    modelId: params.modelId.slice(0, 64),
    recipientDeviceId: (params.recipientDeviceId || "broadcast").slice(0, 64),
    frameCount: safeFrames.length,
    framesSha256: digest,
    frames: safeFrames,
  };

  return signManifest(payload, senderIdentity);
}
