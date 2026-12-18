/**
 * CLOUD DYNASTY · MODEL COURIER
 * Extensible Model Registry, Adapters, Versioning & Transfer Analytics Store
 */

import crypto from "node:crypto";
import zlib from "node:zlib";
import { computeDelta } from "./fountain.ts";
import {
  TinyImageGen,
  getModelInt8Scales,
  isModelBuffer,
  loadModelFromBytes,
  serializeModelInt8,
} from "./tinyModel.ts";
import { inspectPayloadSafety, recordAuditEvent } from "./security.ts";
import {
  deleteArtifactBytes,
  loadArtifactBytes,
  loadSnapshotSection,
  saveArtifactBytes,
  saveSnapshotSection,
} from "./storage.ts";

export type CompressionProfile = "fp32+zlib9" | "int8+zlib9" | "delta+int8+zlib9";

export interface ModelAdapterInfo {
  id: string;
  name: string;
  formats: string[];
  supportsLocalInference: boolean;
  description: string;
}

export const MODEL_ADAPTERS: ModelAdapterInfo[] = [
  {
    id: "tiny-image-gen",
    name: "TinyImageGen MLP",
    formats: ["CDMC", "CDQ8"],
    supportsLocalInference: true,
    description: "Pure-TypeScript generative MLP producing 32×32 or 64×64 RGB PNGs offline.",
  },
  {
    id: "delta-lora-patch",
    name: "Quantized XOR Delta / LoRA Patch",
    formats: ["CDLT"],
    supportsLocalInference: false,
    description: "Sparse weight update applied onto a matching base checkpoint on the receiver.",
  },
  {
    id: "generic-binary",
    name: "Generic Model Artifact",
    formats: ["RAW"],
    supportsLocalInference: false,
    description: "Safe store-and-forward packaging for external ONNX, GGUF, or adapter binaries.",
  },
];

export interface RegisteredModel {
  id: string;
  name: string;
  version: string;
  adapterId: string;
  format: "CDMC" | "CDQ8" | "CDLT" | "RAW";
  parentId: string | null;
  compressionProfile: CompressionProfile;
  architecture: string;
  params: number;
  rawBytes: number;
  compressedBytes: number;
  sha256: string;
  estimatedRamMb: number;
  estimatedSmsPackets: number;
  createdAt: string;
  locked?: boolean;
  data: Buffer;
}

export interface TransferRecord {
  id: string;
  timestamp: string;
  modelId: string;
  protocol: "v1" | "fountain" | "v2";
  transport: string;
  bytesOriginal: number;
  bytesTransferred: number;
  packetsTotal: number;
  packetsLost: number;
  crcOrAuthFailures: number;
  recovered: boolean;
  durationMs: number;
  estimatedCostUsd: number;
}

const CUSTOM_MODELS_SECTION = "customModels";
const HISTORY_SECTION = "transferHistory";

type PersistedModelMeta = Omit<RegisteredModel, "data">;

const modelStore = new Map<string, RegisteredModel>();
const hydratedHistory = loadSnapshotSection<TransferRecord[]>(HISTORY_SECTION);
const transferHistory: TransferRecord[] = Array.isArray(hydratedHistory) ? hydratedHistory.slice(0, 100) : [];
const MAX_MODELS = 24;
const MAX_HISTORY = 100;

function persistCustomModels(): void {
  const custom: PersistedModelMeta[] = [];
  for (const m of modelStore.values()) {
    if (!m.locked) {
      const { data: _omit, ...meta } = m;
      custom.push(meta);
    }
  }
  saveSnapshotSection(CUSTOM_MODELS_SECTION, custom);
}

function estimateSmsPackets(compressedBytes: number): number {
  return Math.max(1, Math.ceil(Math.ceil((compressedBytes * 4) / 3) / 116));
}

function registerInternal(entry: RegisteredModel): RegisteredModel {
  if (modelStore.size >= MAX_MODELS) {
    const removable = Array.from(modelStore.values()).find((m) => !m.locked);
    if (removable) modelStore.delete(removable.id);
  }
  modelStore.set(entry.id, entry);
  return entry;
}

function seedRegistry(): void {
  if (modelStore.size > 0) return;

  // 1. Base FP32 TinyImageGen
  const baseModel = new TinyImageGen(4, 8, 32);
  const fp32Buf = baseModel.serialize();
  const fp32Comp = zlib.deflateSync(fp32Buf, { level: 9 });
  const baseId = "mdl_tiny_base_v1";
  registerInternal({
    id: baseId,
    name: "TinyImageGen-Base",
    version: "1.0.0",
    adapterId: "tiny-image-gen",
    format: "CDMC",
    parentId: null,
    compressionProfile: "fp32+zlib9",
    architecture: "4→8→8→32×32×3",
    params: baseModel.paramCount,
    rawBytes: fp32Buf.length,
    compressedBytes: fp32Comp.length,
    sha256: crypto.createHash("sha256").update(fp32Buf).digest("hex"),
    estimatedRamMb: Number(((fp32Buf.length * 2.5) / (1024 * 1024)).toFixed(2)),
    estimatedSmsPackets: estimateSmsPackets(fp32Comp.length),
    createdAt: new Date().toISOString(),
    locked: true,
    data: fp32Buf,
  });

  // 2. Quantized Int8 derivative
  const int8Buf = serializeModelInt8(baseModel);
  const int8Comp = zlib.deflateSync(int8Buf, { level: 9 });
  const int8Id = "mdl_tiny_int8_v1_1";
  registerInternal({
    id: int8Id,
    name: "TinyImageGen-Int8",
    version: "1.1.0",
    adapterId: "tiny-image-gen",
    format: "CDQ8",
    parentId: baseId,
    compressionProfile: "int8+zlib9",
    architecture: "4→8→8→32×32×3 (Int8)",
    params: baseModel.paramCount,
    rawBytes: int8Buf.length,
    compressedBytes: int8Comp.length,
    sha256: crypto.createHash("sha256").update(int8Buf).digest("hex"),
    estimatedRamMb: Number(((int8Buf.length * 2.5) / (1024 * 1024)).toFixed(2)),
    estimatedSmsPackets: estimateSmsPackets(int8Comp.length),
    createdAt: new Date().toISOString(),
    locked: true,
    data: int8Buf,
  });

  // 3. LoRA-style Delta patch (2% sparse update over Int8 base)
  const updated = new TinyImageGen(4, 8, 32);
  for (let i = 0; i < updated.w4.length; i += 45) {
    updated.w4[i] += (i % 2 === 0 ? 1 : -1) * 0.14;
  }
  const baseScales = getModelInt8Scales(int8Buf);
  const updatedInt8 = serializeModelInt8(updated, baseScales);
  const deltaBuf = computeDelta(int8Buf, updatedInt8);
  const deltaComp = zlib.deflateSync(deltaBuf, { level: 9 });
  registerInternal({
    id: "mdl_tiny_lora_v1_2",
    name: "TinyImageGen-LoRA-Delta",
    version: "1.2.0",
    adapterId: "delta-lora-patch",
    format: "CDLT",
    parentId: int8Id,
    compressionProfile: "delta+int8+zlib9",
    architecture: "2% sparse XOR delta over Int8",
    params: updated.paramCount,
    rawBytes: deltaBuf.length,
    compressedBytes: deltaComp.length,
    sha256: crypto.createHash("sha256").update(deltaBuf).digest("hex"),
    estimatedRamMb: Number(((int8Buf.length * 2.5) / (1024 * 1024)).toFixed(2)),
    estimatedSmsPackets: estimateSmsPackets(deltaComp.length),
    createdAt: new Date().toISOString(),
    locked: true,
    data: deltaBuf,
  });

  const savedCustom = loadSnapshotSection<PersistedModelMeta[]>(CUSTOM_MODELS_SECTION);
  if (Array.isArray(savedCustom)) {
    for (const meta of savedCustom) {
      const bytes = loadArtifactBytes(meta.id);
      if (bytes) {
        registerInternal({ ...meta, data: bytes });
      }
    }
  }

  recordAuditEvent(
    "registry",
    "info",
    "registry_seeded",
    "Initialized model catalog with 3 real TinyImageGen artifacts (FP32, Int8, LoRA delta)."
  );
}

seedRegistry();

export function listRegisteredModels() {
  seedRegistry();
  return Array.from(modelStore.values()).map(({ data: _omit, ...meta }) => meta);
}

export function getRegisteredModel(id: string): RegisteredModel | null {
  seedRegistry();
  return modelStore.get(id) ?? null;
}

export function createRegistryModel(params: {
  name: string;
  version: string;
  latentDim: number;
  hidden: number;
  imgSize: 32 | 64;
  quantizeInt8: boolean;
}) {
  const safeLatent = Math.max(2, Math.min(32, Math.floor(params.latentDim)));
  const safeHidden = Math.max(4, Math.min(64, Math.floor(params.hidden)));
  const safeImg: 32 | 64 = params.imgSize === 64 ? 64 : 32;

  const model = new TinyImageGen(safeLatent, safeHidden, safeImg);
  const raw = params.quantizeInt8 ? serializeModelInt8(model) : model.serialize();
  const comp = zlib.deflateSync(raw, { level: 9 });
  const id = `mdl_${Date.now().toString(36)}_${crypto.randomBytes(2).toString("hex")}`;

  const entry: RegisteredModel = {
    id,
    name: params.name.trim().slice(0, 48) || `TinyImageGen-${safeLatent}x${safeHidden}`,
    version: params.version.trim().slice(0, 16) || "1.0.0",
    adapterId: "tiny-image-gen",
    format: params.quantizeInt8 ? "CDQ8" : "CDMC",
    parentId: null,
    compressionProfile: params.quantizeInt8 ? "int8+zlib9" : "fp32+zlib9",
    architecture: `${safeLatent}→${safeHidden}→${safeHidden}→${safeImg}×${safeImg}×3${params.quantizeInt8 ? " (Int8)" : ""}`,
    params: model.paramCount,
    rawBytes: raw.length,
    compressedBytes: comp.length,
    sha256: crypto.createHash("sha256").update(raw).digest("hex"),
    estimatedRamMb: Number(((raw.length * 2.5) / (1024 * 1024)).toFixed(2)),
    estimatedSmsPackets: estimateSmsPackets(comp.length),
    createdAt: new Date().toISOString(),
    data: raw,
  };

  registerInternal(entry);
  saveArtifactBytes(entry.id, raw);
  persistCustomModels();
  recordAuditEvent(
    "registry",
    "info",
    "model_created",
    `Registered ${entry.name} v${entry.version} (${entry.format}, ${entry.compressedBytes} B compressed).`
  );
  const { data: _omit, ...meta } = entry;
  return meta;
}

export function uploadRegistryArtifact(params: {
  name: string;
  version: string;
  data: Buffer;
}) {
  if (params.data.length === 0) {
    throw new Error("Uploaded file is empty");
  }
  if (params.data.length > 4 * 1024 * 1024) {
    throw new Error("Uploaded artifact exceeds 4 MB interactive limit");
  }
  const safety = inspectPayloadSafety(params.data);
  if (!safety.safe) {
    recordAuditEvent("security", "warn", "upload_rejected", safety.reasons.join("; "));
    throw new Error(safety.reasons.join("; "));
  }
  const comp = zlib.deflateSync(params.data, { level: 9 });
  const id = `mdl_up_${Date.now().toString(36)}_${crypto.randomBytes(2).toString("hex")}`;
  const detectedFormat =
    safety.detectedFormat === "CDMC" || safety.detectedFormat === "CDQ8"
      ? safety.detectedFormat
      : "RAW";

  const entry: RegisteredModel = {
    id,
    name: params.name.trim().slice(0, 48) || "Uploaded-Artifact",
    version: params.version.trim().slice(0, 16) || "1.0.0",
    adapterId: detectedFormat === "RAW" ? "generic-binary" : "tiny-image-gen",
    format: detectedFormat,
    parentId: null,
    compressionProfile: detectedFormat === "CDQ8" ? "int8+zlib9" : "fp32+zlib9",
    architecture: detectedFormat === "RAW" ? "Uploaded binary/adapter" : `Uploaded ${detectedFormat} weights`,
    params: 0,
    rawBytes: params.data.length,
    compressedBytes: comp.length,
    sha256: crypto.createHash("sha256").update(params.data).digest("hex"),
    estimatedRamMb: Number(((params.data.length * 2.0) / (1024 * 1024)).toFixed(2)),
    estimatedSmsPackets: estimateSmsPackets(comp.length),
    createdAt: new Date().toISOString(),
    data: params.data,
  };
  registerInternal(entry);
  saveArtifactBytes(entry.id, params.data);
  persistCustomModels();
  recordAuditEvent(
    "registry",
    "info",
    "model_uploaded",
    `Uploaded safe artifact ${entry.name} v${entry.version} (${entry.format}, ${entry.rawBytes} B raw).`
  );
  const { data: _omit, ...meta } = entry;
  return meta;
}

export function deleteRegisteredModel(id: string): { ok: boolean; reason?: string } {
  const existing = modelStore.get(id);
  if (!existing) return { ok: false, reason: "Model not found" };
  if (existing.locked) return { ok: false, reason: "Core seed models cannot be deleted" };
  modelStore.delete(id);
  deleteArtifactBytes(id);
  persistCustomModels();
  recordAuditEvent("registry", "info", "model_removed", `Removed model ${existing.name} (${id}).`);
  return { ok: true };
}

export function renderModelPreview(id: string, seed = 42): string | null {
  const entry = modelStore.get(id);
  if (!entry || !isModelBuffer(entry.data)) return null;
  const loaded = loadModelFromBytes(entry.data);
  return loaded.generatePngDataUrl(seed);
}

export function recordTransferAnalytics(record: Omit<TransferRecord, "id" | "timestamp">): TransferRecord {
  const entry: TransferRecord = {
    ...record,
    id: `tx_${Date.now().toString(36)}_${crypto.randomBytes(2).toString("hex")}`,
    timestamp: new Date().toISOString(),
  };
  transferHistory.unshift(entry);
  if (transferHistory.length > MAX_HISTORY) {
    transferHistory.length = MAX_HISTORY;
  }
  saveSnapshotSection(HISTORY_SECTION, transferHistory);
  return entry;
}

export function getAnalyticsSummary() {
  const total = transferHistory.length;
  const succeeded = transferHistory.filter((t) => t.recovered).length;
  const failed = total - succeeded;
  const totalOriginal = transferHistory.reduce((a, t) => a + t.bytesOriginal, 0);
  const totalTransferred = transferHistory.reduce((a, t) => a + t.bytesTransferred, 0);
  const totalPackets = transferHistory.reduce((a, t) => a + t.packetsTotal, 0);
  const totalLost = transferHistory.reduce((a, t) => a + t.packetsLost, 0);
  const totalAuthOrCrc = transferHistory.reduce((a, t) => a + t.crcOrAuthFailures, 0);
  const totalDurationMs = transferHistory.reduce((a, t) => a + t.durationMs, 0);
  const totalCostUsd = transferHistory.reduce((a, t) => a + t.estimatedCostUsd, 0);

  return {
    totalTransfers: total,
    successfulTransfers: succeeded,
    failedTransfers: failed,
    successRatePct: total > 0 ? Number(((succeeded / total) * 100).toFixed(1)) : 0,
    avgPacketLossPct: totalPackets > 0 ? Number(((totalLost / totalPackets) * 100).toFixed(2)) : 0,
    totalAuthOrCrcFailures: totalAuthOrCrc,
    totalBytesOriginal: totalOriginal,
    totalBytesTransferred: totalTransferred,
    avgCompressionRatio:
      totalOriginal > 0 ? Number((totalTransferred / totalOriginal).toFixed(3)) : 0,
    avgSpeedBytesPerSec:
      totalDurationMs > 0 ? Math.round((totalTransferred / totalDurationMs) * 1000) : 0,
    estimatedTotalCostUsd: Number(totalCostUsd.toFixed(4)),
    history: transferHistory.slice(0, 30),
  };
}

export function exportAnalyticsCsv(): string {
  const rows = [
    "id,timestamp,modelId,protocol,transport,bytesOriginal,bytesTransferred,packetsTotal,packetsLost,crcOrAuthFailures,recovered,durationMs,estimatedCostUsd",
  ];
  for (const t of transferHistory) {
    rows.push(
      [
        t.id,
        t.timestamp,
        t.modelId,
        t.protocol,
        t.transport,
        t.bytesOriginal,
        t.bytesTransferred,
        t.packetsTotal,
        t.packetsLost,
        t.crcOrAuthFailures,
        t.recovered,
        t.durationMs,
        t.estimatedCostUsd,
      ].join(",")
    );
  }
  return rows.join("\n");
}
