/**
 * CLOUD DYNASTY · MODEL COURIER
 * Multi-Transport Communication Engine & Smart Transfer Optimizer
 *
 * Every transport implements the exact same TransportAdapter interface and
 * transparently discloses whether it is active in this runtime, simulated,
 * requires unavailable radio/mobile hardware, or is experimental.
 */

import { computeAdaptivePayloadChars } from "./protocolV2.ts";

export type TransportStatus = "active" | "simulated" | "requires_hardware" | "experimental";

export interface TransportEstimate {
  transportId: string;
  name: string;
  status: TransportStatus;
  packetCount: number;
  payloadCharsPerPacket: number;
  estimatedSeconds: number;
  estimatedTimeLabel: string;
  estimatedCostUsd: number;
  recommendedErrorCorrection: "lt-fountain" | "v2-sack" | "xor-parity" | "none";
  estimateBasis: "theoretical" | "measured";
}

export interface TransportAdapter {
  readonly id: string;
  readonly name: string;
  readonly category: "cellular" | "local-radio" | "mesh" | "physical" | "space";
  readonly status: TransportStatus;
  readonly maxFrameChars: number;
  readonly effectiveThroughputBytesPerSec: number;
  readonly expectedLossRate: number;
  readonly costPerMbUsd: number;
  readonly supportsBidirectionalAck: boolean;
  readonly description: string;
  readonly integrationNote: string;
  estimate(payloadBytes: number, overrideLossRate?: number): TransportEstimate;
}

function formatDuration(seconds: number): string {
  if (seconds < 1) return `${Math.round(seconds * 1000)} ms`;
  if (seconds < 60) return `${seconds.toFixed(1)} sec`;
  if (seconds < 3600) return `${(seconds / 60).toFixed(1)} min`;
  return `${(seconds / 3600).toFixed(1)} hrs`;
}

function makeAdapter(config: Omit<TransportAdapter, "estimate">): TransportAdapter {
  return {
    ...config,
    estimate(payloadBytes: number, overrideLossRate?: number): TransportEstimate {
      const loss = overrideLossRate ?? config.expectedLossRate;
      const payloadChars = computeAdaptivePayloadChars(config.maxFrameChars);
      const b64Bytes = Math.ceil((payloadBytes * 4) / 3);
      const basePackets = Math.max(1, Math.ceil(b64Bytes / payloadChars));

      let ec: TransportEstimate["recommendedErrorCorrection"] = "v2-sack";
      let overheadFactor = 1.0;
      if (loss >= 0.12 || !config.supportsBidirectionalAck) {
        ec = "lt-fountain";
        overheadFactor = Math.min(1.85, 1.15 + loss * 1.4);
      } else if (loss >= 0.03) {
        ec = "v2-sack";
        overheadFactor = 1 + loss * 1.15;
      } else if (config.id === "file-bundle" || config.id === "usb-media") {
        ec = "none";
      } else {
        ec = "xor-parity";
        overheadFactor = 1.05;
      }

      const packetCount = Math.ceil(basePackets * overheadFactor);
      const effectiveBytes = payloadBytes * overheadFactor;
      const estimatedSeconds = Math.max(0.01, effectiveBytes / config.effectiveThroughputBytesPerSec);
      const estimatedCostUsd = Number(((effectiveBytes / (1024 * 1024)) * config.costPerMbUsd).toFixed(4));

      return {
        transportId: config.id,
        name: config.name,
        status: config.status,
        packetCount,
        payloadCharsPerPacket: payloadChars,
        estimatedSeconds: Number(estimatedSeconds.toFixed(2)),
        estimatedTimeLabel: formatDuration(estimatedSeconds),
        estimatedCostUsd,
        recommendedErrorCorrection: ec,
        estimateBasis: "theoretical",
      };
    },
  };
}

export const TRANSPORT_ADAPTERS: TransportAdapter[] = [
  makeAdapter({
    id: "sms",
    name: "SMS (GSM-7 / ASCII)",
    category: "cellular",
    status: "active",
    maxFrameChars: 160,
    effectiveThroughputBytesPerSec: 87, // ~1 SMS/s with CD2 header + HMAC
    expectedLossRate: 0.12,
    costPerMbUsd: 120,
    supportsBidirectionalAck: false,
    description: "Universal store-and-forward text transport (≤160 chars per packet).",
    integrationNote: "Protocol active in runtime; live carrier delivery requires SMPP/modem gateway.",
  }),
  makeAdapter({
    id: "file-bundle",
    name: "File / Store-and-Forward Bundle",
    category: "physical",
    status: "active",
    maxFrameChars: 65_536,
    effectiveThroughputBytesPerSec: 25_000_000,
    expectedLossRate: 0.0,
    costPerMbUsd: 0,
    supportsBidirectionalAck: true,
    description: "Export/import verified CD2 checkpoint files via SD card or sneakernet.",
    integrationNote: "Fully active via downloadable signed bundles.",
  }),
  makeAdapter({
    id: "lan-http",
    name: "Local LAN / HTTP Sync",
    category: "local-radio",
    status: "active",
    maxFrameChars: 16_384,
    effectiveThroughputBytesPerSec: 12_000_000,
    expectedLossRate: 0.005,
    costPerMbUsd: 0,
    supportsBidirectionalAck: true,
    description: "Direct HTTP/JSON synchronization across local routers or village intranets.",
    integrationNote: "Fully active via /api/v2/* endpoints.",
  }),
  makeAdapter({
    id: "usb-media",
    name: "USB / Offline Media Transfer",
    category: "physical",
    status: "active",
    maxFrameChars: 65_536,
    effectiveThroughputBytesPerSec: 30_000_000,
    expectedLossRate: 0.0,
    costPerMbUsd: 0,
    supportsBidirectionalAck: true,
    description: "Direct OTG flash drive or cable transfer with SHA-256 + Ed25519 verification.",
    integrationNote: "Supported via exported signed binary packages.",
  }),
  makeAdapter({
    id: "bluetooth",
    name: "Bluetooth Classic (RFCOMM)",
    category: "local-radio",
    status: "requires_hardware",
    maxFrameChars: 1_024,
    effectiveThroughputBytesPerSec: 180_000,
    expectedLossRate: 0.02,
    costPerMbUsd: 0,
    supportsBidirectionalAck: true,
    description: "Short-range phone-to-phone serial streaming without cellular coverage.",
    integrationNote: "Requires native mobile Bluetooth socket bridge.",
  }),
  makeAdapter({
    id: "ble-mesh",
    name: "Bluetooth Low Energy Mesh",
    category: "mesh",
    status: "requires_hardware",
    maxFrameChars: 512,
    effectiveThroughputBytesPerSec: 40_000,
    expectedLossRate: 0.06,
    costPerMbUsd: 0,
    supportsBidirectionalAck: true,
    description: "Battery-friendly multi-hop relay across nearby offline phones.",
    integrationNote: "Requires Android/iOS BLE advertising & GATT permissions.",
  }),
  makeAdapter({
    id: "wifi-direct",
    name: "Wi-Fi Direct (P2P)",
    category: "local-radio",
    status: "requires_hardware",
    maxFrameChars: 16_384,
    effectiveThroughputBytesPerSec: 5_000_000,
    expectedLossRate: 0.01,
    costPerMbUsd: 0,
    supportsBidirectionalAck: true,
    description: "High-speed serverless peer transfer ideal for 10 MB+ checkpoints.",
    integrationNote: "Requires native Wi-Fi Direct / MultipeerConnectivity API.",
  }),
  makeAdapter({
    id: "local-wifi",
    name: "Local Wi-Fi Hotspot (DTN)",
    category: "local-radio",
    status: "simulated",
    maxFrameChars: 16_384,
    effectiveThroughputBytesPerSec: 6_500_000,
    expectedLossRate: 0.01,
    costPerMbUsd: 0,
    supportsBidirectionalAck: true,
    description: "Village community hub hotspot distributing signed model packs.",
    integrationNote: "Modelled via local HTTP transfer semantics.",
  }),
  makeAdapter({
    id: "lora-mesh",
    name: "LoRa Sub-GHz Mesh (SF7)",
    category: "mesh",
    status: "requires_hardware",
    maxFrameChars: 222,
    effectiveThroughputBytesPerSec: 500,
    expectedLossRate: 0.15,
    costPerMbUsd: 0,
    supportsBidirectionalAck: false,
    description: "Long-range (2–10 km) zero-SIM community radio link.",
    integrationNote: "Requires SX1262 / Meshtastic serial or BLE radio bridge.",
  }),
  makeAdapter({
    id: "satellite",
    name: "Satellite Burst (LEO / Store-Forward)",
    category: "space",
    status: "experimental",
    maxFrameChars: 340,
    effectiveThroughputBytesPerSec: 250,
    expectedLossRate: 0.18,
    costPerMbUsd: 45,
    supportsBidirectionalAck: false,
    description: "Future narrowband satellite broadcast for remote regions.",
    integrationNote: "Experimental adapter stub for future NTN/Iridium SBD integration.",
  }),
];

export interface TransferRecommendation {
  inputBytes: number;
  estimatedLossRate: number;
  preferredTransport: TransportEstimate;
  smsFallback: TransportEstimate;
  recommendedCompressionProfile: "delta+int8+zlib9" | "int8+zlib9" | "zlib9";
  recommendedRedundancyRatio: number;
  rationale: string[];
  allEstimates: TransportEstimate[];
}

export function recommendTransferPlan(params: {
  payloadBytes: number;
  expectedLossRate?: number;
  hasBaseCheckpointOnReceiver?: boolean;
  offlineOnly?: boolean;
  maxBudgetUsd?: number;
}): TransferRecommendation {
  const bytes = Math.max(1, params.payloadBytes);
  const loss = Math.max(0, Math.min(0.6, params.expectedLossRate ?? 0.12));
  const allEstimates = TRANSPORT_ADAPTERS.map((t) => t.estimate(bytes, loss));

  const recommendedCompressionProfile: TransferRecommendation["recommendedCompressionProfile"] =
    params.hasBaseCheckpointOnReceiver
      ? "delta+int8+zlib9"
      : bytes > 64 * 1024
        ? "int8+zlib9"
        : "zlib9";

  const recommendedRedundancyRatio =
    loss >= 0.2 ? 1.65 : loss >= 0.1 ? 1.35 : loss >= 0.03 ? 1.15 : 1.05;

  // Prefer active/fast zero-cost transport for large payloads, SMS only when tiny or explicitly constrained
  const candidates = allEstimates.filter((e) => {
    if (params.maxBudgetUsd !== undefined && e.estimatedCostUsd > params.maxBudgetUsd) return false;
    return true;
  });

  let preferred =
    candidates.find((e) => e.transportId === (params.offlineOnly ? "wifi-direct" : "lan-http")) ||
    candidates[0] ||
    allEstimates[0];

  if (bytes <= 4096) {
    preferred = allEstimates.find((e) => e.transportId === "sms") || preferred;
  }

  const smsFallback = allEstimates.find((e) => e.transportId === "sms")!;

  const rationale: string[] = [];
  if (params.hasBaseCheckpointOnReceiver) {
    rationale.push(
      "Receiver has base weights — delta compression cuts sparse update payloads by up to ~90%+."
    );
  }
  if (bytes > 500_000) {
    rationale.push(
      `At ${(bytes / (1024 * 1024)).toFixed(2)} MB, pure SMS requires ~${smsFallback.packetCount.toLocaleString()} packets; prefer Wi-Fi Direct, LAN, or USB for initial base checkpoint and reserve SMS for LoRA/delta updates.`
    );
  } else {
    rationale.push(
      `Compact payload (${bytes.toLocaleString()} B) fits cleanly over SMS (${smsFallback.packetCount.toLocaleString()} packets) or LoRa Mesh.`
    );
  }
  if (loss >= 0.1) {
    rationale.push(
      `Expected ${Math.round(loss * 100)}% loss favors LT Fountain coding (${recommendedRedundancyRatio.toFixed(2)}× redundancy) to eliminate ARQ stalls.`
    );
  }
  rationale.push("All throughput/cost figures are transparent theoretical estimates.");

  return {
    inputBytes: bytes,
    estimatedLossRate: loss,
    preferredTransport: preferred,
    smsFallback,
    recommendedCompressionProfile,
    recommendedRedundancyRatio,
    rationale,
    allEstimates,
  };
}
