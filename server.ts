import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  Chunk,
  ModelCourier,
  SMS_MAX_CHARS,
  MAX_PAYLOAD_CHARS,
  estimateSmsCount,
  formatCrcHex,
  simulateSmsLoss,
} from "./src/lib/protocol.ts";
import crypto from "node:crypto";
import zlib from "node:zlib";
import {
  TinyImageGen,
  createAndSaveModel,
  getModelInt8Scales,
  isModelBuffer,
  loadModelFromBytes,
  serializeModelInt8,
  verifyModelIntegrity,
} from "./src/lib/tinyModel.ts";
import {
  FOUNTAIN_BLOCK_BYTES,
  FountainDecoder,
  applyDelta,
  buildTransportComparison,
  computeDelta,
  decodeFountainDroplets,
  encodeFountainData,
} from "./src/lib/fountain.ts";
import type { FountainDroplet, FountainManifest } from "./src/lib/fountain.ts";
import {
  FLAG_ENCRYPTED,
  FLAG_INT8,
  TransferSessionV2,
  encodeTransferV2,
} from "./src/lib/protocolV2.ts";
import type { TransferCheckpointV2 } from "./src/lib/protocolV2.ts";
import {
  decryptPayloadFromSender,
  deriveSessionMacKey,
  encryptPayloadForRecipient,
  exportAuditLogsCsv,
  getAuditLogs,
  getKeystoreStatus,
  inspectPayloadSafety,
  receiverIdentity,
  recordAuditEvent,
  senderIdentity,
  signManifest,
  verifyManifestSignature,
} from "./src/lib/security.ts";
import type { EncryptedPayloadBundle, SignedManifestEnvelope } from "./src/lib/security.ts";
import { TRANSPORT_ADAPTERS, recommendTransferPlan } from "./src/lib/transports.ts";
import {
  MODEL_ADAPTERS,
  createRegistryModel,
  deleteRegisteredModel,
  exportAnalyticsCsv,
  getAnalyticsSummary,
  getRegisteredModel,
  listRegisteredModels,
  recordTransferAnalytics,
  renderModelPreview,
  uploadRegistryArtifact,
} from "./src/lib/modelRegistry.ts";
import { rsDecode, rsEncode } from "./src/lib/reedSolomon.ts";
import { runOptimizationBenchmark } from "./src/lib/optimization.ts";
import { streamEncodeToSms } from "./src/lib/streaming.ts";
import { addPeer, enqueueRelayTransfer, listPeers, listRelayQueue } from "./src/lib/devices.ts";
import { buildOpenApiSpec } from "./src/lib/openapi.ts";
import { exportFullSnapshot, flushStorage, getStorageStatus } from "./src/lib/storage.ts";
import {
  buildSignedBridgeEnvelope,
  deleteBridge,
  listBridges,
  registerBridge,
} from "./src/lib/hardwareBridge.ts";
import type { BridgeTransportType } from "./src/lib/hardwareBridge.ts";
import {
  accessLogMiddleware,
  apiRateLimiter,
  getRateLimitConfig,
  isBearerTokenConfigured,
  requireOptionalApiToken,
  securityHeadersMiddleware,
} from "./src/lib/httpHardening.ts";
import { Readable } from "node:stream";
import os from "node:os";
import { runProtocolTests } from "./src/lib/protocolTests.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = "0.0.0.0";
const IS_PROD = process.env.NODE_ENV === "production";

// In-memory store for active model session artifacts so chunk/reassemble/download work smoothly
interface StoredSession {
  id: string;
  modelId: string;
  originalBytes: Buffer;
  allSmsText: string;
  chunkCount: number;
  sha256: string;
  createdAt: number;
}

const sessions = new Map<string, StoredSession>();
const MAX_SESSIONS = 12;

function saveSession(entry: Omit<StoredSession, "id" | "createdAt">): string {
  if (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (oldestKey) sessions.delete(oldestKey);
  }
  const id = `cd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  sessions.set(id, { ...entry, id, createdAt: Date.now() });
  return id;
}

function serializeChunk(c: Chunk) {
  return {
    seq: c.seq,
    total: c.total,
    crcHex: formatCrcHex(c.crc),
    payload: c.payload,
    rawSms: c.rawSms || c.toSms(),
    length: (c.rawSms || c.toSms()).length,
  };
}

function buildPreviewChunks(chunks: Chunk[], head = 8, tail = 4) {
  if (chunks.length <= head + tail) {
    return {
      head: chunks.map(serializeChunk),
      tail: [],
      omitted: 0,
    };
  }
  return {
    head: chunks.slice(0, head).map(serializeChunk),
    tail: chunks.slice(-tail).map(serializeChunk),
    omitted: chunks.length - head - tail,
  };
}

const app = express();
if (process.env.COURIER_TRUST_PROXY === "1") {
  app.set("trust proxy", 1);
}
app.use(securityHeadersMiddleware);
app.use(accessLogMiddleware);
app.use("/api", apiRateLimiter);
app.use(express.json({ limit: "12mb" }));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "cloud-dynasty-model-courier" });
});

app.get("/api/ready", (_req, res) => {
  const storage = getStorageStatus();
  const keystore = getKeystoreStatus();
  const ready = storage.writable;
  res.status(ready ? 200 : 503).json({
    ready,
    version: "2.0.0",
    uptimeSec: Math.round(process.uptime()),
    storageMode: storage.mode,
    storageWritable: storage.writable,
    keystoreSenderSource: keystore.senderSource,
  });
});

// Return imported demo_run artifacts if present on disk
app.get("/api/demo-archive", (_req, res) => {
  try {
    const reportPath = path.join(__dirname, "demo_run", "demo_report.json");
    const smsDir = path.join(__dirname, "demo_run", "sms_sample");
    const report = fs.existsSync(reportPath)
      ? JSON.parse(fs.readFileSync(reportPath, "utf-8"))
      : null;

    const sampleChunks: Array<{ file: string; rawSms: string; length: number; crcHex: string | null }> = [];
    if (fs.existsSync(smsDir)) {
      const files = fs
        .readdirSync(smsDir)
        .filter((f) => f.endsWith(".sms"))
        .sort();
      for (const file of files) {
        const rawSms = fs.readFileSync(path.join(smsDir, file), "ascii").trim();
        const parsed = Chunk.fromSms(rawSms);
        sampleChunks.push({
          file,
          rawSms,
          length: rawSms.length,
          crcHex: parsed ? formatCrcHex(parsed.crc) : null,
        });
      }
    }

    const origImgPath = path.join(__dirname, "demo_run", "original_model.sample.png");
    const recImgPath = path.join(__dirname, "demo_run", "recovered_sample.png");
    const originalSamplePng = fs.existsSync(origImgPath)
      ? `data:image/png;base64,${fs.readFileSync(origImgPath).toString("base64")}`
      : null;
    const recoveredSamplePng = fs.existsSync(recImgPath)
      ? `data:image/png;base64,${fs.readFileSync(recImgPath).toString("base64")}`
      : null;

    res.json({
      available: Boolean(report || sampleChunks.length > 0),
      report,
      sampleChunks,
      originalSamplePng,
      recoveredSamplePng,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to load archive" });
  }
});

// CLI equivalent: `create`
app.post("/api/create", (req, res) => {
  try {
    const latentDim = Number(req.body?.latentDim ?? 32);
    const hidden = Number(req.body?.hidden ?? 128);
    const sampleSeed = Number(req.body?.sampleSeed ?? 123);
    const compressionRatio = Number(req.body?.compressionRatio ?? 0.6);

    const created = createAndSaveModel(latentDim, hidden, 64, sampleSeed);
    const estimate = estimateSmsCount(created.metadata.sizeBytes, compressionRatio);
    const sessionId = saveSession({
      modelId: `tiny-${created.metadata.latentDim}x${created.metadata.hidden}`,
      originalBytes: created.data,
      allSmsText: "",
      chunkCount: 0,
      sha256: created.metadata.sha256,
    });

    res.json({
      sessionId,
      metadata: created.metadata,
      samplePngDataUrl: created.samplePngDataUrl,
      estimate,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Model creation failed" });
  }
});

// CLI equivalent: `chunk`
app.post("/api/chunk", (req, res) => {
  try {
    const modelId = String(req.body?.modelId || "model-v1").slice(0, 64);
    const includeParity = Boolean(req.body?.includeParity);
    const parityRatio = Math.max(0.01, Math.min(0.5, Number(req.body?.parityRatio ?? 0.1)));
    let data: Buffer;

    if (req.body?.sessionId && sessions.has(String(req.body.sessionId))) {
      data = sessions.get(String(req.body.sessionId))!.originalBytes;
    } else if (typeof req.body?.payloadText === "string") {
      data = Buffer.from(req.body.payloadText, "utf-8");
    } else if (typeof req.body?.payloadBase64 === "string") {
      data = Buffer.from(req.body.payloadBase64, "base64");
    } else {
      const latentDim = Number(req.body?.latentDim ?? 8);
      const hidden = Number(req.body?.hidden ?? 16);
      data = createAndSaveModel(latentDim, hidden, 64, 123).data;
    }

    const courier = new ModelCourier(MAX_PAYLOAD_CHARS);
    const { manifest, chunks } = courier.chunkData(data, modelId);
    const parityChunks = includeParity ? courier.generateParityChunks(chunks, parityRatio) : [];
    const allSmsText = chunks.map((c) => c.rawSms).join("\n");

    const sessionId = saveSession({
      modelId,
      originalBytes: data,
      allSmsText,
      chunkCount: chunks.length,
      sha256: manifest.sha256,
    });

    res.json({
      sessionId,
      manifest,
      compressionRatio: manifest.originalSize > 0 ? manifest.compressedSize / manifest.originalSize : 1,
      firstSmsLength: chunks[0]?.rawSms.length ?? 0,
      maxSmsChars: SMS_MAX_CHARS,
      preview: buildPreviewChunks(chunks, 10, 4),
      parityCount: parityChunks.length,
      parityPreview: parityChunks.slice(0, 4).map(serializeChunk),
      allSmsInline: allSmsText.length <= 200_000 ? allSmsText : null,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Chunking failed" });
  }
});

// Download full SMS stream for a session
app.get("/api/sessions/:id/sms", (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session || !session.allSmsText) {
    res.status(404).json({ error: "SMS stream not found for session" });
    return;
  }
  res.setHeader("Content-Type", "text/plain; charset=ascii");
  res.setHeader("Content-Disposition", `attachment; filename="${session.modelId}_all_sms.txt"`);
  res.send(session.allSmsText);
});

// CLI equivalent: `reassemble`
app.post("/api/reassemble", (req, res) => {
  try {
    const inferenceSeed = Number(req.body?.inferenceSeed ?? 42);
    const expectedSha = typeof req.body?.expectedSha256 === "string" ? req.body.expectedSha256.trim() : "";
    let chunks: Chunk[] = [];
    let originalBytes: Buffer | null = null;
    let parseErrors = 0;

    if (req.body?.sessionId && sessions.has(String(req.body.sessionId))) {
      const session = sessions.get(String(req.body.sessionId))!;
      originalBytes = session.originalBytes;
      const lines = session.allSmsText.split(/\r?\n/).filter((l) => l.trim().length > 0);
      for (const line of lines) {
        const parsed = Chunk.fromSms(line);
        if (parsed) chunks.push(parsed);
        else parseErrors++;
      }

      // Optional fault injection for demonstrating protocol guarantees
      const dropSeq = Number(req.body?.dropSeq || 0);
      if (dropSeq > 0) {
        chunks = chunks.filter((c) => c.seq !== dropSeq);
      }
      const corruptSeq = Number(req.body?.corruptSeq || 0);
      if (corruptSeq > 0) {
        chunks = chunks.map((c) => {
          if (c.seq !== corruptSeq) return c;
          const flipped = c.payload.slice(0, -4) + "XXXX";
          return new Chunk(c.seq, c.total, c.crc, flipped);
        });
      }
    } else if (typeof req.body?.smsText === "string") {
      const lines = req.body.smsText.split(/\r?\n/).filter((l: string) => l.trim().length > 0);
      for (const line of lines) {
        const parsed = Chunk.fromSms(line);
        if (parsed) chunks.push(parsed);
        else parseErrors++;
      }
    } else {
      res.status(400).json({ error: "Provide smsText or a valid sessionId" });
      return;
    }

    const courier = new ModelCourier();
    const { data, stats } = courier.reassemble(chunks);
    const sha256Match = expectedSha
      ? stats.sha256.toLowerCase() === expectedSha.toLowerCase()
      : originalBytes
        ? verifyModelIntegrity(originalBytes, data)
        : null;

    let isModel = false;
    let recoveredPngDataUrl: string | null = null;
    let modelMeta: { latentDim: number; hidden: number; imgSize: number; params: number } | null = null;
    let decodedTextPreview: string | null = null;

    if (isModelBuffer(data)) {
      isModel = true;
      const model = loadModelFromBytes(data);
      recoveredPngDataUrl = model.generatePngDataUrl(inferenceSeed);
      modelMeta = {
        latentDim: model.latentDim,
        hidden: model.hidden,
        imgSize: model.imgSize,
        params: model.paramCount,
      };
    } else {
      const slice = data.subarray(0, 1024);
      decodedTextPreview = slice.toString("utf-8");
    }

    res.json({
      success: true,
      parseErrors,
      stats,
      sha256Match,
      isModel,
      modelMeta,
      recoveredPngDataUrl,
      decodedTextPreview,
    });
  } catch (err) {
    res.status(422).json({
      success: false,
      error: err instanceof Error ? err.message : "Reassembly failed",
    });
  }
});

// CLI equivalent: `demo`
app.post("/api/demo", (req, res) => {
  try {
    const latentDim = Number(req.body?.latentDim ?? 8);
    const hidden = Number(req.body?.hidden ?? 16);
    const lossRate = Math.max(0, Math.min(0.9, Number(req.body?.lossRate ?? 0)));
    const seed = Number(req.body?.seed ?? 42);
    const sampleSeed = Number(req.body?.sampleSeed ?? 42);

    const steps: Array<{ step: string; title: string; output: string }> = [];

    // 1. Create TinyImageGen
    const created = createAndSaveModel(latentDim, hidden, 64, sampleSeed);
    steps.push({
      step: "1/6",
      title: "Create TinyImageGen Model",
      output: `Size: ${created.metadata.sizeBytes.toLocaleString()} bytes | Params: ${created.metadata.params.toLocaleString()} | SHA256: ${created.metadata.sha256.slice(0, 16)}...`,
    });

    // 2. Estimate
    const est = estimateSmsCount(created.metadata.sizeBytes);
    steps.push({
      step: "2/6",
      title: "Estimate SMS Count",
      output: `~${est.smsCount.toLocaleString()} messages (theoretical, ${est.estTimeHoursAt1SmsPerSec.toFixed(2)} h @ 1 SMS/s)`,
    });

    // 3. Chunk
    const courier = new ModelCourier();
    const { manifest, chunks } = courier.chunkData(created.data, "dynasty-tiny-v1");
    const ratio = manifest.originalSize > 0 ? manifest.compressedSize / manifest.originalSize : 1;
    steps.push({
      step: "3/6",
      title: "Chunk into SMS Packets (≤160 chars)",
      output: `Produced ${chunks.length.toLocaleString()} chunks | Compressed ratio: ${(ratio * 100).toFixed(2)}% | Max len: ${Math.max(...chunks.map((c) => c.rawSms.length))} chars`,
    });

    // 4. Simulate SMS loss
    let received = simulateSmsLoss(chunks, lossRate, seed);
    const lostCount = chunks.length - received.length;
    let recoveredWithFallback = false;
    let lossNote = `Received ${received.length.toLocaleString()} / ${chunks.length.toLocaleString()} (lost ${lostCount.toLocaleString()})`;
    if (lostCount > 0 && lossRate > 0) {
      lossNote += " — Sequential protocol cannot recover lost packets (requires LT/Raptor fountain codes + ARQ). Using full set to complete inference demo.";
      received = chunks;
      recoveredWithFallback = true;
    }
    steps.push({
      step: "4/6",
      title: `Simulate SMS Loss (${Math.round(lossRate * 100)}%)`,
      output: lossNote,
    });

    // 5. Reassemble & Verify
    const { data: recovered, stats } = courier.reassemble(received);
    const integrity = verifyModelIntegrity(created.data, recovered);
    steps.push({
      step: "5/6",
      title: "Reassemble & Verify Integrity",
      output: `Integrity: ${integrity ? "PASS" : "FAIL"} | SHA256: ${stats.sha256.slice(0, 16)}...`,
    });

    // 6. Load recovered model & run inference
    const loadedModel = loadModelFromBytes(recovered);
    const recoveredPngDataUrl = loadedModel.generatePngDataUrl(sampleSeed);
    steps.push({
      step: "6/6",
      title: "Load Recovered Model & Run Inference",
      output: `Generated ${loadedModel.imgSize}×${loadedModel.imgSize} RGB image from seed=${sampleSeed}`,
    });

    const allSmsText = chunks.map((c) => c.rawSms).join("\n");
    const sessionId = saveSession({
      modelId: "dynasty-tiny-v1",
      originalBytes: created.data,
      allSmsText,
      chunkCount: chunks.length,
      sha256: created.metadata.sha256,
    });

    res.json({
      sessionId,
      report: {
        brand: "CLOUD DYNASTY · MODEL COURIER",
        tagline: "Beyond Boundaries, Beyond Time.",
        model: created.metadata,
        transfer: {
          totalChunks: chunks.length,
          compressedSize: manifest.compressedSize,
          compressionRatio: ratio,
          receivedBeforeFallback: chunks.length - lostCount,
          lostChunks: lostCount,
          received: received.length,
          lossRateSimulated: lossRate,
          recoveredWithFallback,
          integrity,
          sha256Match: integrity,
          sha256: stats.sha256,
        },
        smsEstimate: est,
      },
      steps,
      preview: buildPreviewChunks(chunks, 6, 3),
      originalPngDataUrl: created.samplePngDataUrl,
      recoveredPngDataUrl,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Demo failed" });
  }
});

// Run inference on a session model with a new seed
app.post("/api/generate", (req, res) => {
  try {
    const sessionId = String(req.body?.sessionId || "");
    const seed = Number(req.body?.seed ?? 42);
    const session = sessions.get(sessionId);
    if (!session || !isModelBuffer(session.originalBytes)) {
      res.status(404).json({ error: "Model session not found" });
      return;
    }
    const model = loadModelFromBytes(session.originalBytes);
    res.json({
      seed,
      imgSize: model.imgSize,
      pngDataUrl: model.generatePngDataUrl(seed),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Generation failed" });
  }
});

// SMS count estimator
app.post("/api/estimate", (req, res) => {
  const bytes = Math.max(0, Number(req.body?.fileSizeBytes ?? 10 * 1024 * 1024));
  const ratio = Math.max(0.05, Math.min(1.5, Number(req.body?.compressionRatio ?? 0.6)));
  res.json(estimateSmsCount(bytes, ratio));
});

// Run the ported protocol, fountain, delta, quantization, and model test suite
app.post("/api/tests", (_req, res) => {
  try {
    res.json(runProtocolTests());
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Test runner failed" });
  }
});

// ---------------------------------------------------------------------------
// SLOW-SPEED MISSION & 10 MB BENCHMARK (LT Fountain Codes + Delta + Int8)
// ---------------------------------------------------------------------------
interface MissionState {
  id: string;
  scenario: "tiny-int8" | "lora-delta" | "tiny-fp32";
  protocol: "fountain" | "sequential";
  cursor: number;
  totalPackets: number;
  sourceBlocks: number;
  rawFp32Bytes: number;
  payloadBytes: number;
  compressedBytes: number;
  expectedSha256: string;
  baseModelBytes: Buffer | null;
  targetModelBytes: Buffer;
  originalPngDataUrl: string;
  sampleSeed: number;
  // Fountain state
  fountainManifest?: FountainManifest;
  fountainDroplets?: FountainDroplet[];
  fountainDecoder?: FountainDecoder;
  // Sequential state
  seqChunks?: Chunk[];
  seqReceived?: Map<number, Chunk>;
  // Stats
  sentCount: number;
  lostCount: number;
  crcRejectCount: number;
  deliveredCount: number;
  recoveredModelBytes: Buffer | null;
  completed: boolean;
  failedReason: string | null;
  integrityOk: boolean | null;
}

const missions = new Map<string, MissionState>();
const MAX_MISSIONS = 8;

function saveMission(state: MissionState): void {
  if (missions.size >= MAX_MISSIONS) {
    const oldest = missions.keys().next().value;
    if (oldest) missions.delete(oldest);
  }
  missions.set(state.id, state);
}

app.post("/api/mission/start", (req, res) => {
  try {
    const scenarioRaw = String(req.body?.scenario || "lora-delta");
    const scenario: MissionState["scenario"] =
      scenarioRaw === "tiny-int8" || scenarioRaw === "tiny-fp32" ? scenarioRaw : "lora-delta";
    const protocol: MissionState["protocol"] =
      req.body?.protocol === "sequential" ? "sequential" : "fountain";
    const sampleSeed = Number(req.body?.sampleSeed ?? 42);

    // Compact 32x32 TinyImageGen so live 1-5 SMS/s transfers visibly finish in real time
    const baseModel = new TinyImageGen(4, 8, 32);
    const baseFp32Bytes = baseModel.serialize();
    const baseInt8Bytes = serializeModelInt8(baseModel);

    let targetModel = baseModel;
    let payloadToSend: Buffer;
    let baseBytesForDelta: Buffer | null = null;
    let rawFp32Bytes = baseFp32Bytes.length;

    if (scenario === "tiny-fp32") {
      payloadToSend = baseFp32Bytes;
    } else if (scenario === "tiny-int8") {
      payloadToSend = baseInt8Bytes;
    } else {
      // Simulate a fine-tuned / LoRA update: sparse 2% shift in output layer weights
      const updated = new TinyImageGen(4, 8, 32);
      for (let i = 0; i < updated.w4.length; i += 45) {
        updated.w4[i] += (i % 2 === 0 ? 1 : -1) * 0.14;
      }
      for (let i = 0; i < updated.b4.length; i += 35) {
        updated.b4[i] += (i % 2 === 0 ? 1 : -1) * 0.08;
      }
      targetModel = updated;
      const baseScales = getModelInt8Scales(baseInt8Bytes);
      const updatedInt8 = serializeModelInt8(updated, baseScales);
      baseBytesForDelta = baseInt8Bytes;
      payloadToSend = computeDelta(baseInt8Bytes, updatedInt8);
      rawFp32Bytes = updated.serialize().length;
    }

    const originalPngDataUrl = targetModel.generatePngDataUrl(sampleSeed);
    const expectedSha256 = crypto.createHash("sha256").update(payloadToSend).digest("hex");
    const targetModelBytes =
      scenario === "tiny-fp32"
        ? targetModel.serialize()
        : baseBytesForDelta
          ? serializeModelInt8(targetModel, getModelInt8Scales(baseBytesForDelta))
          : serializeModelInt8(targetModel);

    const id = `ms_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    let state: MissionState;

    if (protocol === "fountain") {
      const { manifest, droplets, compressed } = encodeFountainData(
        payloadToSend,
        1.75,
        FOUNTAIN_BLOCK_BYTES
      );
      const decoder = new FountainDecoder(
        manifest.k,
        manifest.compressedByteLength,
        manifest.blockSize
      );
      state = {
        id,
        scenario,
        protocol,
        cursor: 0,
        totalPackets: droplets.length,
        sourceBlocks: manifest.k,
        rawFp32Bytes,
        payloadBytes: payloadToSend.length,
        compressedBytes: compressed.length,
        expectedSha256,
        baseModelBytes: baseBytesForDelta,
        targetModelBytes,
        originalPngDataUrl,
        sampleSeed,
        fountainManifest: manifest,
        fountainDroplets: droplets,
        fountainDecoder: decoder,
        sentCount: 0,
        lostCount: 0,
        crcRejectCount: 0,
        deliveredCount: 0,
        recoveredModelBytes: null,
        completed: false,
        failedReason: null,
        integrityOk: null,
      };
    } else {
      const courier = new ModelCourier();
      const { manifest, chunks } = courier.chunkData(payloadToSend, `mission-${scenario}`);
      state = {
        id,
        scenario,
        protocol,
        cursor: 0,
        totalPackets: chunks.length,
        sourceBlocks: chunks.length,
        rawFp32Bytes,
        payloadBytes: payloadToSend.length,
        compressedBytes: manifest.compressedSize,
        expectedSha256,
        baseModelBytes: baseBytesForDelta,
        targetModelBytes,
        originalPngDataUrl,
        sampleSeed,
        seqChunks: chunks,
        seqReceived: new Map(),
        sentCount: 0,
        lostCount: 0,
        crcRejectCount: 0,
        deliveredCount: 0,
        recoveredModelBytes: null,
        completed: false,
        failedReason: null,
        integrityOk: null,
      };
    }

    saveMission(state);

    res.json({
      missionId: state.id,
      scenario: state.scenario,
      protocol: state.protocol,
      sourceBlocks: state.sourceBlocks,
      totalPackets: state.totalPackets,
      maxSmsChars: SMS_MAX_CHARS,
      compression: {
        rawFp32Bytes: state.rawFp32Bytes,
        payloadBytes: state.payloadBytes,
        compressedBytes: state.compressedBytes,
        reductionPercent: Number(
          ((1 - state.compressedBytes / Math.max(1, state.rawFp32Bytes)) * 100).toFixed(1)
        ),
      },
      expectedSha256: state.expectedSha256,
      originalPngDataUrl: state.originalPngDataUrl,
      architecture: `${targetModel.latentDim}→${targetModel.hidden}→${targetModel.hidden}→${targetModel.imgSize}×${targetModel.imgSize}×3`,
      params: targetModel.paramCount,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Mission init failed" });
  }
});

app.post("/api/mission/tick", (req, res) => {
  try {
    const missionId = String(req.body?.missionId || "");
    const state = missions.get(missionId);
    if (!state) {
      res.status(404).json({ error: "Mission session not found" });
      return;
    }

    const batchSize = Math.max(1, Math.min(40, Number(req.body?.batchSize ?? 1)));
    const lossRate = Math.max(0, Math.min(0.6, Number(req.body?.lossRate ?? 0)));
    const corruptRate = Math.max(0, Math.min(0.3, Number(req.body?.corruptRate ?? 0)));

    const events: Array<{
      index: number;
      rawSms: string;
      status: "ok" | "lost" | "crc_fail";
      peeledBlocks: number[];
      length: number;
      degree?: number;
    }> = [];

    if (!state.completed && !state.failedReason) {
      for (let i = 0; i < batchSize; i++) {
        if (state.cursor >= state.totalPackets) break;
        const idx = state.cursor++;
        state.sentCount++;

        const lost = Math.random() < lossRate;
        const corrupted = !lost && Math.random() < corruptRate;

        if (state.protocol === "fountain") {
          const baseDroplet = state.fountainDroplets![idx];
          if (lost) {
            state.lostCount++;
            events.push({
              index: idx + 1,
              rawSms: baseDroplet.rawSms,
              status: "lost",
              peeledBlocks: [],
              length: baseDroplet.rawSms.length,
              degree: baseDroplet.degree,
            });
            continue;
          }

          const transmitted: FountainDroplet = corrupted
            ? {
                ...baseDroplet,
                payload: baseDroplet.payload.slice(0, -4) + "ZZZZ",
              }
            : baseDroplet;

          const prevCrc = state.fountainDecoder!.getStatus().crcRejected;
          const peeled = state.fountainDecoder!.ingestDroplet(transmitted);
          const statusNow = state.fountainDecoder!.getStatus(peeled);

          if (statusNow.crcRejected > prevCrc) {
            state.crcRejectCount++;
            events.push({
              index: idx + 1,
              rawSms: baseDroplet.rawSms,
              status: "crc_fail",
              peeledBlocks: [],
              length: baseDroplet.rawSms.length,
              degree: baseDroplet.degree,
            });
          } else {
            state.deliveredCount++;
            events.push({
              index: idx + 1,
              rawSms: baseDroplet.rawSms,
              status: "ok",
              peeledBlocks: peeled.map((p) => p.blockIndex),
              length: baseDroplet.rawSms.length,
              degree: baseDroplet.degree,
            });
          }

          if (statusNow.complete && statusNow.recoveredData) {
            state.completed = true;
            const shaOk = statusNow.sha256 === state.expectedSha256;
            state.integrityOk = shaOk;
            state.recoveredModelBytes = state.baseModelBytes
              ? applyDelta(state.baseModelBytes, statusNow.recoveredData)
              : statusNow.recoveredData;
            break;
          }
        } else {
          // Sequential protocol (strict ordering + CRC + no erasure recovery)
          const chunk = state.seqChunks![idx];
          if (lost) {
            state.lostCount++;
            events.push({
              index: idx + 1,
              rawSms: chunk.rawSms,
              status: "lost",
              peeledBlocks: [],
              length: chunk.rawSms.length,
            });
            continue;
          }
          if (corrupted) {
            state.crcRejectCount++;
            events.push({
              index: idx + 1,
              rawSms: chunk.rawSms,
              status: "crc_fail",
              peeledBlocks: [],
              length: chunk.rawSms.length,
            });
            continue;
          }
          state.deliveredCount++;
          state.seqReceived!.set(chunk.seq, chunk);
          events.push({
            index: idx + 1,
            rawSms: chunk.rawSms,
            status: "ok",
            peeledBlocks: [chunk.seq - 1],
            length: chunk.rawSms.length,
          });
        }
      }

      // Check end of stream
      if (!state.completed) {
        if (state.protocol === "sequential" && state.cursor >= state.totalPackets) {
          if (state.seqReceived!.size === state.sourceBlocks) {
            const courier = new ModelCourier();
            const { data, stats } = courier.reassemble(Array.from(state.seqReceived!.values()));
            state.completed = true;
            state.integrityOk = stats.sha256 === state.expectedSha256;
            state.recoveredModelBytes = state.baseModelBytes
              ? applyDelta(state.baseModelBytes, data)
              : data;
          } else {
            const missing = state.sourceBlocks - state.seqReceived!.size;
            state.failedReason = `Sequential transfer stalled: ${missing} packet(s) missing (lost ${state.lostCount}, CRC failed ${state.crcRejectCount}). Enable LT Fountain Codes or ARQ to recover.`;
          }
        } else if (state.protocol === "fountain" && state.cursor >= state.totalPackets) {
          const st = state.fountainDecoder!.getStatus();
          state.failedReason = `Fountain stream exhausted at ${st.decodedBlocks}/${st.totalBlocks} blocks under extreme loss. Increase redundancy ratio.`;
        }
      }
    }

    const decodedBlocks =
      state.protocol === "fountain"
        ? state.fountainDecoder!.getStatus().decodedBlocks
        : state.seqReceived!.size;

    let recoveredPngDataUrl: string | null = null;
    if (state.completed && state.recoveredModelBytes && isModelBuffer(state.recoveredModelBytes)) {
      const recoveredModel = loadModelFromBytes(state.recoveredModelBytes);
      recoveredPngDataUrl = recoveredModel.generatePngDataUrl(state.sampleSeed);
    }

    res.json({
      events,
      completed: state.completed,
      failedReason: state.failedReason,
      integrityOk: state.integrityOk,
      decodedBlocks,
      sourceBlocks: state.sourceBlocks,
      cursor: state.cursor,
      totalPackets: state.totalPackets,
      sentCount: state.sentCount,
      deliveredCount: state.deliveredCount,
      lostCount: state.lostCount,
      crcRejectCount: state.crcRejectCount,
      recoveredPngDataUrl,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Mission tick failed" });
  }
});

app.post("/api/mission/infer", (req, res) => {
  try {
    const missionId = String(req.body?.missionId || "");
    const seed = Number(req.body?.seed ?? 42);
    const state = missions.get(missionId);
    if (!state || !state.recoveredModelBytes) {
      res.status(404).json({ error: "Recovered receiver model not ready yet" });
      return;
    }
    const model = loadModelFromBytes(state.recoveredModelBytes);
    res.json({
      seed,
      imgSize: model.imgSize,
      pngDataUrl: model.generatePngDataUrl(seed),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Receiver inference failed" });
  }
});

// Genuine 10 MB Model Compression, Delta, Fountain & Transport Benchmark
app.post("/api/mission/benchmark-10mb", (req, res) => {
  try {
    const started = performance.now();
    const targetBytes = 10 * 1024 * 1024; // 10 MiB = 10,485,760 bytes
    const floatCount = targetBytes / 4; // 2,621,440 FP32 parameters
    const deltaSparsity = Math.max(0.01, Math.min(0.2, Number(req.body?.deltaSparsity ?? 0.03)));

    // Build realistic Xavier-like Float32 weights (10 MiB)
    const fp32 = new Float32Array(floatCount);
    let rng = 0x12345678;
    for (let i = 0; i < floatCount; i++) {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      const u = (rng / 4294967296) * 2 - 1;
      fp32[i] = u * 0.05;
    }
    const rawFp32Buf = Buffer.from(fp32.buffer, fp32.byteOffset, fp32.byteLength);

    // Real Int8 quantization (4x smaller raw!)
    let maxAbs = 0;
    for (let i = 0; i < floatCount; i++) {
      const a = Math.abs(fp32[i]);
      if (a > maxAbs) maxAbs = a;
    }
    const scale = maxAbs / 127;
    const int8Buf = Buffer.allocUnsafe(floatCount);
    for (let i = 0; i < floatCount; i++) {
      int8Buf[i] = Math.max(-127, Math.min(127, Math.round(fp32[i] / scale))) & 0xff;
    }

    // Real sparse LoRA / fine-tune delta on top of quantized base weights
    const deltaBuf = Buffer.alloc(int8Buf.length); // mostly zeros!
    const step = Math.max(1, Math.floor(1 / deltaSparsity));
    for (let i = 0; i < int8Buf.length; i += step) {
      deltaBuf[i] = ((i * 37) % 15) - 7;
    }

    // Measure REAL zlib level-6/9 compression on all 3 forms
    const zlibFp32 = zlib.deflateSync(rawFp32Buf, { level: 6 });
    const zlibInt8 = zlib.deflateSync(int8Buf, { level: 6 });
    const zlibDelta = zlib.deflateSync(deltaBuf, { level: 9 });

    const smsForBytes = (bytes: number) => Math.ceil(Math.ceil((bytes * 4) / 3) / 128);
    const fountainForBytes = (bytes: number) => Math.ceil((bytes / FOUNTAIN_BLOCK_BYTES) * 1.25);

    // Run a REAL end-to-end LT Fountain recovery check on a 12 KB slice of the 10 MB Int8 model under 20% packet loss
    const slice = int8Buf.subarray(0, 12 * 1024);
    const { manifest: fMan, droplets } = encodeFountainData(slice, 1.55, FOUNTAIN_BLOCK_BYTES);
    const surviving = simulateSmsLoss(
      droplets.map((d) => new Chunk(d.dropletId, d.k, d.crc, d.payload, d.rawSms)),
      0.2,
      77
    );
    const survivingDroplets = surviving.map((c) => droplets[c.seq - 1]);
    const decodeCheck = decodeFountainDroplets(survivingDroplets, fMan);

    const stages = [
      {
        label: "Raw FP32 Checkpoint",
        rawBytes: rawFp32Buf.length,
        compressedBytes: zlibFp32.length,
        smsCount: smsForBytes(zlibFp32.length),
        fountainDroplets: fountainForBytes(zlibFp32.length),
        note: "Full 32-bit float weights + zlib deflate",
      },
      {
        label: "Int8 Quantized Checkpoint",
        rawBytes: int8Buf.length,
        compressedBytes: zlibInt8.length,
        smsCount: smsForBytes(zlibInt8.length),
        fountainDroplets: fountainForBytes(zlibInt8.length),
        note: "4× smaller weights via symmetric Int8 quantization",
      },
      {
        label: `LoRA / Delta Update (${Math.round(deltaSparsity * 100)}% diff)`,
        rawBytes: deltaBuf.length,
        compressedBytes: zlibDelta.length,
        smsCount: smsForBytes(zlibDelta.length),
        fountainDroplets: fountainForBytes(zlibDelta.length),
        note: "Only sparse diff sent over existing base model",
      },
    ];

    res.json({
      modelParams: floatCount,
      rawModelBytes: rawFp32Buf.length,
      deltaSparsity,
      elapsedMs: Number((performance.now() - started).toFixed(0)),
      stages,
      fountainProof: {
        sliceBytes: slice.length,
        sourceBlocks: fMan.k,
        generatedDroplets: droplets.length,
        sentAfter20PctLoss: survivingDroplets.length,
        recovered: decodeCheck.complete,
        sha256Match: decodeCheck.sha256 === fMan.sha256,
        sha256: decodeCheck.sha256,
        sampleSms: droplets[0].rawSms,
      },
      transports: {
        int8: buildTransportComparison(zlibInt8.length),
        delta: buildTransportComparison(zlibDelta.length),
      },
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "10MB benchmark failed" });
  }
});

// ---------------------------------------------------------------------------
// API v2 — MODEL REGISTRY, TRANSPORTS, OPTIMIZER, SECURITY, ANALYTICS & AUDIT
// ---------------------------------------------------------------------------
interface SecurePackageSession {
  id: string;
  modelId: string;
  modelName: string;
  transferId: string;
  macKey: Buffer;
  encrypted: boolean;
  flags: number;
  sha256: string;
  signedManifest: SignedManifestEnvelope<Record<string, unknown>>;
  encryptedBundle: EncryptedPayloadBundle | null;
  packets: Array<{ seq: number; total: number; rawFrame: string; length: number; nonceHex: string; macHex: string }>;
  totalPackets: number;
  compressedSize: number;
  originalSize: number;
  checkpoint: TransferCheckpointV2 | null;
}

const securePackages = new Map<string, SecurePackageSession>();

app.get("/api/v2/registry", (_req, res) => {
  res.json({
    adapters: MODEL_ADAPTERS,
    models: listRegisteredModels(),
  });
});

app.get("/api/v2/registry/:id/preview", (req, res) => {
  const seed = Number(req.query.seed ?? 42);
  const png = renderModelPreview(req.params.id, seed);
  if (!png) {
    res.status(404).json({ error: "Model does not support direct local inference preview" });
    return;
  }
  res.json({ modelId: req.params.id, seed, pngDataUrl: png });
});

app.post("/api/v2/registry/create", (req, res) => {
  try {
    const meta = createRegistryModel({
      name: String(req.body?.name || ""),
      version: String(req.body?.version || "1.0.0"),
      latentDim: Number(req.body?.latentDim ?? 8),
      hidden: Number(req.body?.hidden ?? 16),
      imgSize: Number(req.body?.imgSize) === 64 ? 64 : 32,
      quantizeInt8: Boolean(req.body?.quantizeInt8 ?? true),
    });
    res.status(201).json(meta);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Failed to register model" });
  }
});

app.delete("/api/v2/registry/:id", requireOptionalApiToken, (req, res) => {
  const modelId = String(req.params.id);
  const result = deleteRegisteredModel(modelId);
  if (!result.ok) {
    res.status(400).json({ error: result.reason });
    return;
  }
  res.json({ deleted: modelId });
});

app.get("/api/v2/transports", (_req, res) => {
  res.json({
    transports: TRANSPORT_ADAPTERS.map((t) => ({
      id: t.id,
      name: t.name,
      category: t.category,
      status: t.status,
      maxFrameChars: t.maxFrameChars,
      effectiveThroughputBytesPerSec: t.effectiveThroughputBytesPerSec,
      expectedLossRate: t.expectedLossRate,
      costPerMbUsd: t.costPerMbUsd,
      supportsBidirectionalAck: t.supportsBidirectionalAck,
      description: t.description,
      integrationNote: t.integrationNote,
    })),
  });
});

app.post("/api/v2/optimizer/recommend", (req, res) => {
  try {
    const payloadBytes = Math.max(1, Number(req.body?.payloadBytes ?? 102_400));
    const expectedLossRate = Math.max(0, Math.min(0.6, Number(req.body?.expectedLossRate ?? 0.12)));
    const hasBaseCheckpointOnReceiver = Boolean(req.body?.hasBaseCheckpointOnReceiver);
    const offlineOnly = Boolean(req.body?.offlineOnly ?? true);
    const maxBudgetUsd =
      req.body?.maxBudgetUsd === undefined || req.body?.maxBudgetUsd === null || req.body?.maxBudgetUsd === ""
        ? undefined
        : Number(req.body.maxBudgetUsd);

    res.json(
      recommendTransferPlan({
        payloadBytes,
        expectedLossRate,
        hasBaseCheckpointOnReceiver,
        offlineOnly,
        maxBudgetUsd,
      })
    );
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Optimizer failed" });
  }
});

app.get("/api/v2/security/status", (_req, res) => {
  res.json({
    senderDevice: {
      deviceId: senderIdentity.deviceId,
      signingAlgorithm: "Ed25519",
      signingFingerprint: senderIdentity.signingFingerprint,
      kxAlgorithm: "X25519",
      kxFingerprint: senderIdentity.kxFingerprint,
    },
    receiverDevice: {
      deviceId: receiverIdentity.deviceId,
      signingAlgorithm: "Ed25519",
      signingFingerprint: receiverIdentity.signingFingerprint,
      kxAlgorithm: "X25519",
      kxFingerprint: receiverIdentity.kxFingerprint,
    },
    primitives: [
      "Ed25519 manifest signatures",
      "X25519 ECDH + HKDF-SHA256 key derivation",
      "AES-256-GCM authenticated encryption",
      "HMAC-SHA256 per-packet authentication (timing-safe)",
      "Replay nonce window protection",
      "Bounded zlib decompression (16 MiB cap)",
    ],
    auditLogs: getAuditLogs(30),
  });
});

app.post("/api/v2/security/package", (req, res) => {
  try {
    const modelId = String(req.body?.modelId || "mdl_tiny_lora_v1_2");
    const encrypt = req.body?.encrypt !== false;
    const maxFrameChars = Math.max(120, Math.min(4096, Number(req.body?.maxFrameChars ?? 160)));

    const model = getRegisteredModel(modelId);
    if (!model) {
      res.status(404).json({ error: "Model not found in registry" });
      return;
    }

    const safety = inspectPayloadSafety(model.data);
    if (!safety.safe && safety.detectedFormat === "REJECTED") {
      recordAuditEvent("security", "error", "payload_rejected", safety.reasons.join("; "));
      res.status(400).json({ error: safety.reasons.join("; ") });
      return;
    }

    const macKey = deriveSessionMacKey();
    let payloadToPacketize = model.data;
    let encryptedBundle: EncryptedPayloadBundle | null = null;
    let flags = model.format === "CDQ8" ? FLAG_INT8 : 0;

    if (encrypt) {
      encryptedBundle = encryptPayloadForRecipient(model.data, receiverIdentity.kxPublicKeyPem);
      payloadToPacketize = Buffer.from(JSON.stringify(encryptedBundle), "utf-8");
      flags |= FLAG_ENCRYPTED;
    }

    const encoded = encodeTransferV2(payloadToPacketize, {
      modelId: model.id,
      macKey,
      flags,
      maxFrameChars,
    });

    const manifestPayload = {
      protocol: "CD2",
      transferId: encoded.transferId,
      modelId: model.id,
      modelName: model.name,
      version: model.version,
      format: model.format,
      originalBytes: model.rawBytes,
      packetizedBytes: encoded.compressedSize,
      totalPackets: encoded.packets.length,
      encrypted: encrypt,
      payloadSha256: model.sha256,
      wireSha256: encoded.sha256,
    };

    const signedManifest = signManifest(manifestPayload, senderIdentity);
    const id = `sec_${Date.now().toString(36)}_${crypto.randomBytes(2).toString("hex")}`;

    if (securePackages.size >= 8) {
      const oldest = securePackages.keys().next().value;
      if (oldest) securePackages.delete(oldest);
    }

    securePackages.set(id, {
      id,
      modelId: model.id,
      modelName: model.name,
      transferId: encoded.transferId,
      macKey,
      encrypted: encrypt,
      flags: encoded.packets[0]?.flags ?? flags,
      sha256: encoded.sha256,
      signedManifest,
      encryptedBundle,
      packets: encoded.packets.map((p) => ({
        seq: p.seq,
        total: p.total,
        rawFrame: p.rawFrame,
        length: p.rawFrame.length,
        nonceHex: p.nonceHex,
        macHex: p.macHex,
      })),
      totalPackets: encoded.packets.length,
      compressedSize: encoded.compressedSize,
      originalSize: model.rawBytes,
      checkpoint: null,
    });

    recordAuditEvent(
      "security",
      "info",
      "v2_package_created",
      `Packaged ${model.name} (${encoded.transferId}): ${encoded.packets.length} CD2 packets, Ed25519 signed, encrypted=${encrypt}.`
    );

    res.json({
      packageId: id,
      transferId: encoded.transferId,
      modelId: model.id,
      modelName: model.name,
      encrypted: encrypt,
      totalPackets: encoded.packets.length,
      maxPayloadChars: encoded.maxPayloadChars,
      compressedSize: encoded.compressedSize,
      signedManifest,
      packetPreview: encoded.packets.slice(0, 6).map((p) => ({
        seq: p.seq,
        total: p.total,
        length: p.rawFrame.length,
        rawFrame: p.rawFrame,
      })),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Secure packaging failed" });
  }
});

app.post("/api/v2/security/verify-and-recover", (req, res) => {
  const started = performance.now();
  try {
    const packageId = String(req.body?.packageId || "");
    const pkg = securePackages.get(packageId);
    if (!pkg) {
      res.status(404).json({ error: "Secure package not found" });
      return;
    }

    const injectReplay = Boolean(req.body?.injectReplay);
    const injectTamper = Boolean(req.body?.injectTamper);
    const shuffleOutOfOrder = Boolean(req.body?.shuffleOutOfOrder ?? true);
    const dropFirstPassCount = Math.max(0, Math.min(5, Number(req.body?.dropFirstPassCount ?? 2)));
    const resumeMissing = Boolean(req.body?.resumeMissing ?? true);

    const manifestValid = verifyManifestSignature(pkg.signedManifest);
    const session = new TransferSessionV2({
      transferId: pkg.transferId,
      modelId: pkg.modelId,
      total: pkg.totalPackets,
      flags: pkg.flags,
      expectedSha256: pkg.sha256,
      macKey: pkg.macKey,
    });

    const frames = pkg.packets.map((p) => p.rawFrame);
    const droppedSeqs = new Set<number>();
    const firstPass: string[] = [];

    for (let i = 0; i < frames.length; i++) {
      if (i < dropFirstPassCount && i > 0) {
        droppedSeqs.add(i + 1);
        continue;
      }
      firstPass.push(frames[i]);
    }

    if (shuffleOutOfOrder && firstPass.length > 2) {
      // Deterministic reverse of interior frames to prove out-of-order handling
      const mid = firstPass.slice(1, -1).reverse();
      firstPass.splice(1, mid.length, ...mid);
    }

    // Optional attacker fault injections
    const validFrameToReplay = firstPass[0];
    if (injectTamper && validFrameToReplay) {
      const parts = validFrameToReplay.split("|");
      parts[5] = parts[5].slice(0, -3) + "XXX";
      firstPass.unshift(parts.join("|"));
    }
    if (injectReplay && validFrameToReplay) {
      firstPass.push(validFrameToReplay);
    }

    let acceptedFirstPass = 0;
    let authRejected = 0;
    let replayRejected = 0;
    let duplicates = 0;

    for (const f of firstPass) {
      const r = session.ingest(f);
      if (r.status === "accepted") acceptedFirstPass++;
      else if (r.status === "auth_failed") authRejected++;
      else if (r.status === "replay_rejected") replayRejected++;
      else if (r.status === "duplicate") duplicates++;
    }

    const sackBeforeResume = session.getSelectiveAck();
    const checkpoint = session.exportCheckpoint();
    pkg.checkpoint = checkpoint;

    let sackAfterResume = sackBeforeResume;
    let recovered = false;
    let decrypted = false;
    let safetyReport = null;
    let recoveredPngDataUrl: string | null = null;
    let sha256 = "";

    if (resumeMissing) {
      const resumed = TransferSessionV2.fromCheckpoint(checkpoint, pkg.macKey);
      for (const [start, end] of sackBeforeResume.missingRanges) {
        for (let seq = start; seq <= end; seq++) {
          const originalFrame = pkg.packets[seq - 1]?.rawFrame;
          if (originalFrame) resumed.ingest(originalFrame);
        }
      }
      sackAfterResume = resumed.getSelectiveAck();
      if (sackAfterResume.complete) {
        const assembled = resumed.assemble(true);
        sha256 = assembled.sha256;
        let finalBytes = assembled.data;
        if (pkg.encrypted) {
          const bundle: EncryptedPayloadBundle = JSON.parse(finalBytes.toString("utf-8"));
          finalBytes = decryptPayloadFromSender(bundle, receiverIdentity.kxPrivateKeyPem);
          decrypted = true;
        }
        safetyReport = inspectPayloadSafety(finalBytes);
        recovered = assembled.integrityOk && manifestValid && safetyReport.safe;
        if (recovered && isModelBuffer(finalBytes)) {
          recoveredPngDataUrl = loadModelFromBytes(finalBytes).generatePngDataUrl(42);
        }
      }
    }

    const elapsedMs = Math.max(1, Math.round(performance.now() - started));
    recordTransferAnalytics({
      modelId: pkg.modelId,
      protocol: "v2",
      transport: "sms",
      bytesOriginal: pkg.originalSize,
      bytesTransferred: pkg.compressedSize,
      packetsTotal: pkg.totalPackets,
      packetsLost: droppedSeqs.size,
      crcOrAuthFailures: authRejected + replayRejected,
      recovered,
      durationMs: elapsedMs,
      estimatedCostUsd: Number(((pkg.compressedSize / (1024 * 1024)) * 120).toFixed(4)),
    });

    recordAuditEvent(
      "security",
      authRejected > 0 || replayRejected > 0 ? "warn" : "info",
      "v2_verify_complete",
      `Transfer ${pkg.transferId}: Ed25519=${manifestValid}, authReject=${authRejected}, replayReject=${replayRejected}, resumed=${resumeMissing}, recovered=${recovered}.`
    );

    res.json({
      transferId: pkg.transferId,
      manifestSignatureValid: manifestValid,
      acceptedFirstPass,
      authRejected,
      replayRejected,
      duplicates,
      sackBeforeResume,
      sackAfterResume,
      checkpointSummary: {
        savedAt: checkpoint.savedAt,
        receivedPackets: checkpoint.receivedPackets.length,
        total: checkpoint.total,
        sizeBytes: JSON.stringify(checkpoint).length,
      },
      decrypted,
      safetyReport,
      recovered,
      sha256,
      recoveredPngDataUrl,
    });
  } catch (err) {
    recordAuditEvent("security", "error", "v2_verify_failed", err instanceof Error ? err.message : "Verification error");
    res.status(500).json({ error: err instanceof Error ? err.message : "Verification failed" });
  }
});

app.get("/api/v2/analytics", (_req, res) => {
  res.json(getAnalyticsSummary());
});

app.get("/api/v2/analytics/export", (req, res) => {
  const format = String(req.query.format || "json").toLowerCase();
  if (format === "csv") {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="model-courier-analytics.csv"');
    res.send(exportAnalyticsCsv());
    return;
  }
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="model-courier-analytics.json"');
  res.json(getAnalyticsSummary());
});

app.get("/api/v2/audit/export", (req, res) => {
  const format = String(req.query.format || "json").toLowerCase();
  if (format === "csv") {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="model-courier-audit.csv"');
    res.send(exportAuditLogsCsv());
    return;
  }
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="model-courier-audit.json"');
  res.json(getAuditLogs(200));
});

// Safe external model upload
app.post("/api/v2/registry/upload", requireOptionalApiToken, (req, res) => {
  try {
    const base64 = String(req.body?.fileBase64 || "");
    if (!base64) {
      res.status(400).json({ error: "Missing fileBase64 payload" });
      return;
    }
    const data = Buffer.from(base64, "base64");
    const meta = uploadRegistryArtifact({
      name: String(req.body?.name || "Uploaded-Model"),
      version: String(req.body?.version || "1.0.0"),
      data,
    });
    res.status(201).json(meta);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Upload rejected" });
  }
});

// Real FP32 vs Int8 vs Magnitude Pruned (30%/50%) optimization benchmark
app.post("/api/v2/optimize/benchmark", (req, res) => {
  try {
    const latentDim = Number(req.body?.latentDim ?? 8);
    const hidden = Number(req.body?.hidden ?? 16);
    const imgSize = Number(req.body?.imgSize) === 64 ? 64 : 32;
    res.json(runOptimizationBenchmark(latentDim, hidden, imgSize));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Optimization benchmark failed" });
  }
});

// Real systematic Reed-Solomon GF(2^8) erasure recovery test
app.post("/api/v2/fec/reed-solomon", (req, res) => {
  try {
    const dataShards = Math.max(2, Math.min(20, Number(req.body?.dataShards ?? 8)));
    const parityShards = Math.max(1, Math.min(12, Number(req.body?.parityShards ?? 4)));
    const dropCount = Math.max(0, Math.min(dataShards + parityShards, Number(req.body?.dropCount ?? 3)));
    const payloadText = String(
      req.body?.payloadText || "Cloud Dynasty Reed-Solomon GF(2^8) Offline Model Weights Recovery Test."
    );
    const original = Buffer.from(payloadText, "utf-8");
    const encoded = rsEncode(original, dataShards, parityShards);

    // Deterministically drop the requested number of data shards first to prove real erasure repair
    const surviving = encoded.shards.filter((s) => s.index >= dropCount);
    const decoded = rsDecode(surviving, dataShards, parityShards, encoded.originalLength);
    const exactMatch = decoded.recovered.equals(original);

    recordAuditEvent(
      "transfer",
      "info",
      "rs_recovery_test",
      `RS(${dataShards},${dataShards + parityShards}) repaired ${decoded.repairedIndices.length} missing shards (exactMatch=${exactMatch}).`
    );

    res.json({
      success: true,
      dataShards,
      parityShards,
      totalShards: encoded.totalShards,
      shardSize: encoded.shardSize,
      droppedCount: dropCount,
      survivingCount: surviving.length,
      repairedIndices: decoded.repairedIndices,
      usedParityCount: decoded.usedParityCount,
      exactMatch,
      recoveredPreview: decoded.recovered.toString("utf-8").slice(0, 240),
    });
  } catch (err) {
    res.status(422).json({
      success: false,
      error: err instanceof Error ? err.message : "Reed-Solomon decoding failed",
    });
  }
});

// Bounded-memory streaming deflate + SMS framing check
app.post("/api/v2/streaming/encode", async (req, res) => {
  try {
    const sizeKb = Math.max(1, Math.min(2048, Number(req.body?.sizeKb ?? 256)));
    const totalBytes = sizeKb * 1024;
    let emitted = 0;
    const stream = new Readable({
      read(size) {
        if (emitted >= totalBytes) {
          this.push(null);
          return;
        }
        const chunkLen = Math.min(size || 16384, totalBytes - emitted);
        const buf = Buffer.alloc(chunkLen, (emitted / 1024) & 0xff);
        emitted += chunkLen;
        this.push(buf);
      },
    });
    const result = await streamEncodeToSms(stream, { sampleLimit: 4 });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Streaming encode failed" });
  }
});

// Offline Device Manager & Store-and-Forward Relay Queue
app.get("/api/v2/devices", (_req, res) => {
  res.json({
    peers: listPeers(),
    relayQueue: listRelayQueue(),
    note: "Local peer registry & relay queue (radio hardware bridges not present in container).",
  });
});

app.post("/api/v2/devices", requireOptionalApiToken, (req, res) => {
  const roleRaw = String(req.body?.role || "relay");
  const role: "sender" | "relay" | "receiver" =
    roleRaw === "sender" || roleRaw === "receiver" ? roleRaw : "relay";
  const peer = addPeer({
    name: String(req.body?.name || "Community Node"),
    role,
    preferredTransport: String(req.body?.preferredTransport || "lora-mesh"),
  });
  recordAuditEvent("system", "info", "peer_added", `Added peer ${peer.name} (${peer.role}, ${peer.signingFingerprint}).`);
  res.status(201).json(peer);
});

app.post("/api/v2/devices/relay", requireOptionalApiToken, (req, res) => {
  const item = enqueueRelayTransfer({
    modelId: String(req.body?.modelId || "mdl_tiny_lora_v1_2"),
    fromPeerId: String(req.body?.fromPeerId || senderIdentity.deviceId),
    toPeerId: String(req.body?.toPeerId || receiverIdentity.deviceId),
    transport: String(req.body?.transport || "lora-mesh"),
    priority:
      req.body?.priority === "high" || req.body?.priority === "low" ? req.body.priority : "normal",
  });
  recordAuditEvent("transfer", "info", "relay_queued", `Queued ${item.modelId} across ${item.routeHops.length} hops (${item.transport}).`);
  res.status(201).json(item);
});

// Live system resource metrics (Node.js process)
app.get("/api/v2/system/resources", (_req, res) => {
  const mem = process.memoryUsage();
  res.json({
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
    uptimeSec: Math.round(process.uptime()),
    rssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
    heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
    heapTotalMb: Number((mem.heapTotal / (1024 * 1024)).toFixed(1)),
    cpuCount: os.cpus().length,
    loadAvg1m: Number(os.loadavg()[0].toFixed(2)),
  });
});

// Real-time Server-Sent Events (SSE) stream for live dashboard updates
app.get("/api/v2/events", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  const sendSnapshot = () => {
    const payload = {
      timestamp: new Date().toISOString(),
      analytics: {
        totalTransfers: getAnalyticsSummary().totalTransfers,
        successRatePct: getAnalyticsSummary().successRatePct,
      },
      latestAudit: getAuditLogs(1)[0] ?? null,
    };
    res.write(`event: snapshot\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  sendSnapshot();
  if (process.env.VERCEL === "1") {
    res.write("retry: 10000\n\n");
    res.end();
    return;
  }
  const interval = setInterval(sendSnapshot, 5000);
  req.on("close", () => clearInterval(interval));
});

// Deployment & Operational Readiness Status
app.get("/api/v2/deployment/status", (_req, res) => {
  res.json({
    storage: getStorageStatus(),
    keystore: getKeystoreStatus(),
    authGuardEnabled: isBearerTokenConfigured(),
    rateLimit: getRateLimitConfig(),
    bridgesCount: listBridges().length,
    trustProxy: process.env.COURIER_TRUST_PROXY === "1",
    runtime: process.env.VERCEL === "1" ? "vercel-serverless" : "node-server",
    environment: IS_PROD ? "production" : "development",
  });
});

// Safe Full State Backup Export (never includes private key material)
app.get("/api/v2/state/export", (_req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="model-courier-backup.json"');
  res.json(exportFullSnapshot());
});

// Pluggable Hardware Transport Bridge Registry & Signed Dispatch Envelope SDK
app.get("/api/v2/bridges", (_req, res) => {
  res.json({
    bridges: listBridges(),
    note: "External SMS/LoRa/BLE/Satellite bridges connect via signed cdmc-bridge-dispatch/v1 JSON envelopes.",
  });
});

app.post("/api/v2/bridges", requireOptionalApiToken, (req, res) => {
  try {
    const bridge = registerBridge({
      name: String(req.body?.name || "Field Gateway"),
      transport: String(req.body?.transport || "sms-gateway"),
      endpointUrl: String(req.body?.endpointUrl || ""),
      maxFrameBytes: Number(req.body?.maxFrameBytes ?? 160),
      notes: String(req.body?.notes || ""),
    });
    recordAuditEvent("system", "info", "bridge_registered", `Registered bridge ${bridge.name} (${bridge.transport}).`);
    res.status(201).json(bridge);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Bridge registration failed" });
  }
});

app.delete("/api/v2/bridges/:id", requireOptionalApiToken, (req, res) => {
  const deleted = deleteBridge(String(req.params.id));
  if (!deleted) {
    res.status(404).json({ error: "Bridge not found" });
    return;
  }
  recordAuditEvent("system", "info", "bridge_removed", `Removed bridge ${req.params.id}.`);
  res.json({ ok: true });
});

app.post("/api/v2/bridges/envelope", (req, res) => {
  const transportRaw = String(req.body?.transport || "sms-gateway") as BridgeTransportType;
  const frames = Array.isArray(req.body?.frames)
    ? req.body.frames.map((f: unknown) => String(f))
    : ["CD|00001/00001|9E9ADE62|sample-frame"];
  const envelope = buildSignedBridgeEnvelope({
    transport: transportRaw,
    modelId: String(req.body?.modelId || "mdl_tiny_lora_v1_2"),
    frames,
    recipientDeviceId: String(req.body?.recipientDeviceId || "broadcast"),
  });
  res.json(envelope);
});

// OpenAPI 3.1 machine-readable specification
app.get("/api/v2/openapi.json", (_req, res) => {
  res.json(buildOpenApiSpec());
});

async function start() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, "dist");
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`Cloud Dynasty · Model Courier running on http://${HOST}:${PORT}`);
  });

  const gracefulShutdown = (signal: string) => {
    console.log(`Received ${signal}, flushing persistent storage...`);
    flushStorage();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.once("SIGTERM", () => gracefulShutdown("SIGTERM"));
  process.once("SIGINT", () => gracefulShutdown("SIGINT"));
}

const isDirectRun =
  process.env.VERCEL !== "1" &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  start().catch((err) => {
    console.error("Failed to start server:", err);
    process.exit(1);
  });
}

export default app;
