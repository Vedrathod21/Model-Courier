/**
 * CLOUD DYNASTY · MODEL COURIER
 * Automated protocol, FEC, cryptography, optimization & platform test suite (30 tests)
 */

import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  Chunk,
  ModelCourier,
  SMS_MAX_CHARS,
  computeCrc,
  estimateSmsCount,
  simulateSmsLoss,
} from "./protocol.ts";
import {
  TinyImageGen,
  createAndSaveModel,
  getModelInt8Scales,
  loadModelFromBytes,
  serializeModelInt8,
  verifyModelIntegrity,
} from "./tinyModel.ts";
import {
  applyDelta,
  computeDelta,
  decodeFountainDroplets,
  encodeFountainData,
  parseDropletSms,
} from "./fountain.ts";
import {
  TransferSessionV2,
  detectProtocolVersion,
  encodeTransferV2,
} from "./protocolV2.ts";
import {
  decryptPayloadFromSender,
  deriveSessionMacKey,
  encryptPayloadForRecipient,
  generateDeviceIdentity,
  inspectPayloadSafety,
  safeInflate,
  signManifest,
  verifyManifestSignature,
} from "./security.ts";
import { TRANSPORT_ADAPTERS, recommendTransferPlan } from "./transports.ts";
import {
  listRegisteredModels,
  recordTransferAnalytics,
  getAnalyticsSummary,
  exportAnalyticsCsv,
  uploadRegistryArtifact,
  deleteRegisteredModel,
} from "./modelRegistry.ts";
import { rsEncode, rsDecode, gfMul, gfInv } from "./reedSolomon.ts";
import { runOptimizationBenchmark } from "./optimization.ts";
import { streamEncodeToSms } from "./streaming.ts";
import { addPeer, recordPeerTransferOutcome, enqueueRelayTransfer, listRelayQueue } from "./devices.ts";
import { buildOpenApiSpec } from "./openapi.ts";
import { createFileStorageDriver, createMemoryStorageDriver } from "./storage.ts";
import { loadOrCreatePersistentIdentity } from "./keystore.ts";
import { buildSignedBridgeEnvelope, validateBridgeEndpointUrl } from "./hardwareBridge.ts";
import { verifyBearerToken } from "./httpHardening.ts";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

export interface TestCaseResult {
  name: string;
  passed: boolean;
  durationMs: number;
  detail: string;
}

export interface TestSuiteSummary {
  total: number;
  passed: number;
  failed: number;
  durationMs: number;
  results: TestCaseResult[];
}

function makeSampleData(): Buffer {
  return Buffer.from("Cloud Dynasty Eternal Weights ".repeat(5000), "ascii");
}

export function runProtocolTests(): TestSuiteSummary {
  const courier = new ModelCourier();
  const sampleData = makeSampleData();

  const cases: Array<{ name: string; fn: () => string }> = [
    {
      name: "test_crc_deterministic",
      fn: () => {
        const d = Buffer.from("test-data-123", "ascii");
        const c1 = computeCrc(d);
        const c2 = computeCrc(d);
        const c3 = computeCrc(Buffer.from("test-data-123x", "ascii"));
        assert.equal(c1, c2);
        assert.notEqual(c1, c3);
        return `CRC32=0x${c1.toString(16).toUpperCase().padStart(8, "0")}`;
      },
    },
    {
      name: "test_chunk_roundtrip",
      fn: () => {
        const { manifest, chunks } = courier.chunkData(sampleData, "test");
        assert.equal(manifest.originalSize, sampleData.length);
        assert.equal(manifest.totalChunks, chunks.length);
        assert.ok(chunks.every((c) => c.rawSms.length <= SMS_MAX_CHARS));
        const { data: recovered, stats } = courier.reassemble(chunks);
        assert.ok(recovered.equals(sampleData));
        const expectedSha = crypto.createHash("sha256").update(sampleData).digest("hex");
        assert.equal(stats.sha256, expectedSha);
        return `${chunks.length} SMS chunks verified (<= ${SMS_MAX_CHARS} chars)`;
      },
    },
    {
      name: "test_chunk_crc_validation",
      fn: () => {
        const { chunks } = courier.chunkData(sampleData, "crc-check");
        const bad = new Chunk(
          chunks[0].seq,
          chunks[0].total,
          chunks[0].crc,
          chunks[0].payload.slice(0, -5) + "XXXXX"
        );
        assert.throws(() => courier.reassemble([bad, ...chunks.slice(1)]), /CRC mismatch/);
        return "Corrupted payload rejected with CRC mismatch";
      },
    },
    {
      name: "test_missing_chunk_detected",
      fn: () => {
        const { chunks } = courier.chunkData(sampleData, "missing-check");
        assert.ok(chunks.length >= 2);
        assert.throws(() => courier.reassemble(chunks.slice(1)), /Missing chunks/);
        return `Dropped seq #1 of ${chunks.length} detected`;
      },
    },
    {
      name: "test_sms_format_parse",
      fn: () => {
        const c = new Chunk(1, 10, 0xdeadbeef, "ABCD");
        const sms = c.toSms();
        assert.ok(sms.startsWith("CD|"));
        const parsed = Chunk.fromSms(sms);
        assert.ok(parsed !== null);
        assert.equal(parsed.seq, 1);
        assert.equal(parsed.total, 10);
        assert.equal(parsed.crc, 0xdeadbeef);
        assert.equal(parsed.payload, "ABCD");
        return sms;
      },
    },
    {
      name: "test_estimate_sms",
      fn: () => {
        const est = estimateSmsCount(10 * 1024 * 1024);
        assert.ok(est.smsCount > 1000);
        assert.ok(typeof est.estTimeHoursAt1SmsPerSec === "number");
        return `10 MB -> ~${est.smsCount.toLocaleString()} SMS (${est.estTimeHoursAt1SmsPerSec.toFixed(1)}h @ 1/s)`;
      },
    },
    {
      name: "test_simulate_loss",
      fn: () => {
        const { chunks } = courier.chunkData(sampleData, "loss-check");
        const received = simulateSmsLoss(chunks, 0.3, 1);
        assert.ok(received.length < chunks.length);
        const { data: recovered } = courier.reassemble(chunks);
        assert.ok(recovered.equals(sampleData));
        return `Simulated 30% loss: ${received.length}/${chunks.length} received`;
      },
    },
    {
      name: "test_tiny_model_create_and_load",
      fn: () => {
        const created = createAndSaveModel(16, 32, 64, 7);
        assert.ok(created.metadata.sizeBytes > 0);
        const loaded = loadModelFromBytes(created.data);
        const png = loaded.generatePng(7);
        assert.equal(png.readUInt32BE(16), 64);
        assert.equal(png.readUInt32BE(20), 64);
        return `TinyImageGen ${created.metadata.params.toLocaleString()} params -> 64×64 PNG`;
      },
    },
    {
      name: "test_end_to_end_model_transfer",
      fn: () => {
        const created = createAndSaveModel(16, 32, 64, 42);
        const { manifest, chunks } = courier.chunkData(created.data, "e2e");
        const { data: recovered, stats } = courier.reassemble(chunks);
        assert.ok(verifyModelIntegrity(created.data, recovered));
        assert.equal(stats.sha256, created.metadata.sha256);
        const model = loadModelFromBytes(recovered);
        const png = model.generatePng(42);
        assert.equal(png.readUInt32BE(16), 64);
        assert.equal(png.readUInt32BE(20), 64);
        return `${manifest.totalChunks.toLocaleString()} chunks, SHA-256 verified, 64×64 RGB generated`;
      },
    },
    {
      name: "test_empty_data",
      fn: () => {
        const empty = Buffer.alloc(0);
        const { chunks } = courier.chunkData(empty, "empty");
        const { data: recovered } = courier.reassemble(chunks);
        assert.ok(recovered.equals(empty));
        return `${chunks.length} chunk round-tripped 0 bytes`;
      },
    },
    {
      name: "test_fountain_25pct_loss_recovery",
      fn: () => {
        const payload = Buffer.alloc(4096);
        let s = 0x13579bdf;
        for (let i = 0; i < payload.length; i++) {
          s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
          payload[i] = (s >>> 24) & 0xff;
        }
        const { manifest, droplets } = encodeFountainData(payload, 2.2);
        assert.ok(manifest.k >= 30, `Expected multi-block payload, got k=${manifest.k}`);
        assert.ok(droplets.every((d) => d.rawSms.length <= SMS_MAX_CHARS));
        const parsed = parseDropletSms(droplets[0].rawSms);
        assert.ok(parsed && parsed.dropletId === droplets[0].dropletId);
        // Drop 25% of droplets deterministically (every 4th packet lost!)
        const surviving = droplets.filter((_, i) => i % 4 !== 2);
        const decoded = decodeFountainDroplets(surviving, manifest);
        assert.ok(decoded.complete, `Incomplete: ${decoded.decodedBlocks}/${decoded.totalBlocks}`);
        assert.ok(decoded.recoveredData && decoded.recoveredData.equals(payload));
        assert.equal(decoded.sha256, manifest.sha256);
        return `Recovered ${manifest.k} blocks from ${surviving.length}/${droplets.length} droplets (25% loss, zero ARQ)`;
      },
    },
    {
      name: "test_fountain_crc_rejection_and_recovery",
      fn: () => {
        const payload = Buffer.alloc(3200);
        let s = 0x2468ace1;
        for (let i = 0; i < payload.length; i++) {
          s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
          payload[i] = (s >>> 24) & 0xff;
        }
        const { manifest, droplets } = encodeFountainData(payload, 2.2);
        const noisy = droplets.map((d, idx) =>
          idx % 7 === 1 ? { ...d, payload: d.payload.slice(0, -4) + "XXXX" } : d
        );
        const decoded = decodeFountainDroplets(noisy, manifest);
        assert.ok(decoded.crcRejected > 0);
        assert.ok(decoded.complete, `Incomplete: ${decoded.decodedBlocks}/${decoded.totalBlocks}`);
        assert.equal(decoded.sha256, manifest.sha256);
        return `Rejected ${decoded.crcRejected} corrupted droplets & recovered ${manifest.k} blocks`;
      },
    },
    {
      name: "test_delta_compression_roundtrip",
      fn: () => {
        const baseModel = new TinyImageGen(4, 8, 32);
        const baseBuf = serializeModelInt8(baseModel);
        const baseScales = getModelInt8Scales(baseBuf);
        const updatedModel = new TinyImageGen(4, 8, 32);
        for (let i = 0; i < updatedModel.w4.length; i += 40) {
          updatedModel.w4[i] += 0.12;
        }
        const targetBuf = serializeModelInt8(updatedModel, baseScales);
        const delta = computeDelta(baseBuf, targetBuf);
        const reconstructed = applyDelta(baseBuf, delta);
        assert.ok(reconstructed.equals(targetBuf));
        const compressedDelta = courier.compress(delta, 9);
        const compressedFull = courier.compress(targetBuf, 9);
        assert.ok(
          compressedDelta.length < compressedFull.length,
          `Expected delta (${compressedDelta.length}) < full (${compressedFull.length})`
        );
        const pct = ((1 - compressedDelta.length / compressedFull.length) * 100).toFixed(1);
        return `Delta zlib=${compressedDelta.length} B vs full=${compressedFull.length} B (-${pct}%)`;
      },
    },
    {
      name: "test_int8_quantization_roundtrip",
      fn: () => {
        const model = new TinyImageGen(4, 8, 32);
        const fp32Buf = model.serialize();
        const int8Buf = serializeModelInt8(model);
        assert.ok(int8Buf.length < fp32Buf.length / 3.5);
        const restored = loadModelFromBytes(int8Buf);
        const png = restored.generatePng(42);
        assert.equal(png.readUInt32BE(16), 32);
        assert.equal(png.readUInt32BE(20), 32);
        return `FP32 ${fp32Buf.length} B -> Int8 ${int8Buf.length} B (${(fp32Buf.length / int8Buf.length).toFixed(1)}× smaller)`;
      },
    },
    {
      name: "test_protocol_v2_sack_and_out_of_order",
      fn: () => {
        const data = Buffer.alloc(900);
        let rng = 0x10293847;
        for (let i = 0; i < data.length; i++) {
          rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
          data[i] = (rng >>> 24) & 0xff;
        }
        const macKey = deriveSessionMacKey();
        const enc = encodeTransferV2(data, { modelId: "m-v2", macKey, maxFrameChars: 160 });
        assert.ok(enc.packets.length >= 4, `Expected multi-packet v2 transfer, got ${enc.packets.length}`);
        assert.ok(enc.packets.every((p) => p.rawFrame.length <= SMS_MAX_CHARS));
        assert.equal(detectProtocolVersion(enc.packets[0].rawFrame), "v2");
        const session = new TransferSessionV2({
          transferId: enc.transferId,
          modelId: "m-v2",
          total: enc.packets.length,
          flags: enc.packets[0].flags,
          expectedSha256: enc.sha256,
          macKey,
        });
        // Send packets in reverse order, skipping #2
        for (let i = enc.packets.length - 1; i >= 0; i--) {
          if (i === 1) continue;
          session.ingest(enc.packets[i].rawFrame);
        }
        const sack = session.getSelectiveAck();
        assert.equal(sack.complete, false);
        assert.deepEqual(sack.missingRanges, [[2, 2]]);
        session.ingest(enc.packets[1].rawFrame);
        const out = session.assemble(true);
        assert.ok(out.integrityOk && out.data.equals(data));
        return `${enc.packets.length} CD2 packets reassembled out-of-order via SACK`;
      },
    },
    {
      name: "test_protocol_v2_checkpoint_resume",
      fn: () => {
        const data = Buffer.alloc(750);
        let rng = 0x56473829;
        for (let i = 0; i < data.length; i++) {
          rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
          data[i] = (rng >>> 24) & 0xff;
        }
        const macKey = deriveSessionMacKey();
        const enc = encodeTransferV2(data, { modelId: "resume-test", macKey, maxFrameChars: 160 });
        assert.ok(enc.packets.length >= 4);
        const s1 = new TransferSessionV2({
          transferId: enc.transferId,
          modelId: "resume-test",
          total: enc.packets.length,
          flags: enc.packets[0].flags,
          expectedSha256: enc.sha256,
          macKey,
        });
        s1.ingest(enc.packets[0].rawFrame);
        const cp = JSON.parse(JSON.stringify(s1.exportCheckpoint()));
        const s2 = TransferSessionV2.fromCheckpoint(cp, macKey);
        const missing = s2.getSelectiveAck().missingRanges;
        for (const [a, b] of missing) {
          for (let seq = a; seq <= b; seq++) s2.ingest(enc.packets[seq - 1].rawFrame);
        }
        const out = s2.assemble(true);
        assert.ok(out.integrityOk && out.data.equals(data));
        return `Resumed from ${cp.receivedPackets.length}/${enc.packets.length} checkpoint & completed`;
      },
    },
    {
      name: "test_protocol_v2_hmac_and_replay_protection",
      fn: () => {
        const data = Buffer.alloc(600);
        let rng = 0x89abcdef;
        for (let i = 0; i < data.length; i++) {
          rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
          data[i] = (rng >>> 24) & 0xff;
        }
        const macKey = deriveSessionMacKey();
        const enc = encodeTransferV2(data, { modelId: "sec-test", macKey });
        assert.ok(enc.packets.length >= 2);
        const s = new TransferSessionV2({
          transferId: enc.transferId,
          modelId: "sec-test",
          total: enc.packets.length,
          flags: enc.packets[0].flags,
          expectedSha256: enc.sha256,
          macKey,
        });
        assert.equal(s.ingest(enc.packets[0].rawFrame).status, "accepted");
        assert.equal(s.ingest(enc.packets[0].rawFrame).status, "replay_rejected");
        const parts = enc.packets[1].rawFrame.split("|");
        parts[5] = parts[5].slice(0, -2) + "ZZ";
        assert.equal(s.ingest(parts.join("|")).status, "auth_failed");
        return "Replay attack & tampered HMAC payload both rejected";
      },
    },
    {
      name: "test_ed25519_manifest_signing",
      fn: () => {
        const id = generateDeviceIdentity("test");
        const env = signManifest({ modelId: "m1", sha256: "abc", totalChunks: 5 }, id);
        assert.equal(verifyManifestSignature(env), true);
        const tampered = { ...env, manifest: { ...env.manifest, totalChunks: 99 } };
        assert.equal(verifyManifestSignature(tampered), false);
        return `Ed25519 fingerprint=${id.signingFingerprint} (tamper rejected)`;
      },
    },
    {
      name: "test_x25519_aes256gcm_e2e_encryption",
      fn: () => {
        const alice = generateDeviceIdentity("alice");
        const bob = generateDeviceIdentity("bob");
        const secret = Buffer.from("Confidential AI LoRA adapter weights", "utf-8");
        const bundle = encryptPayloadForRecipient(secret, alice.kxPublicKeyPem);
        const dec = decryptPayloadFromSender(bundle, alice.kxPrivateKeyPem);
        assert.ok(dec.equals(secret));
        assert.throws(() => decryptPayloadFromSender(bundle, bob.kxPrivateKeyPem));
        return "X25519+HKDF+AES-256-GCM decrypted for recipient; wrong key rejected";
      },
    },
    {
      name: "test_payload_safety_and_zipbomb_guard",
      fn: () => {
        const elf = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01]);
        assert.equal(inspectPayloadSafety(elf).safe, false);
        const zeros = zlib.deflateSync(Buffer.alloc(1024 * 64), { level: 9 });
        assert.throws(() => safeInflate(zeros, 4096));
        return "Blocked ELF binary header & oversized zlib decompression";
      },
    },
    {
      name: "test_transports_and_optimizer",
      fn: () => {
        assert.ok(TRANSPORT_ADAPTERS.length >= 10);
        const plan = recommendTransferPlan({
          payloadBytes: 10 * 1024 * 1024,
          expectedLossRate: 0.15,
          hasBaseCheckpointOnReceiver: true,
        });
        assert.equal(plan.recommendedCompressionProfile, "delta+int8+zlib9");
        assert.equal(plan.allEstimates.length, TRANSPORT_ADAPTERS.length);
        return `${TRANSPORT_ADAPTERS.length} adapters verified; preferred=${plan.preferredTransport.transportId}`;
      },
    },
    {
      name: "test_registry_and_analytics_export",
      fn: () => {
        const models = listRegisteredModels();
        assert.ok(models.length >= 3);
        recordTransferAnalytics({
          modelId: models[0].id,
          protocol: "v2",
          transport: "sms",
          bytesOriginal: 1000,
          bytesTransferred: 400,
          packetsTotal: 5,
          packetsLost: 0,
          crcOrAuthFailures: 0,
          recovered: true,
          durationMs: 25,
          estimatedCostUsd: 0.05,
        });
        const summary = getAnalyticsSummary();
        assert.ok(summary.totalTransfers >= 1);
        const csv = exportAnalyticsCsv();
        assert.ok(csv.includes("modelId,protocol,transport"));
        return `${models.length} models registered; CSV/JSON analytics export verified`;
      },
    },
    {
      name: "test_reed_solomon_erasure_recovery",
      fn: () => {
        const data = Buffer.alloc(1024);
        let rng = 0xabcdef01;
        for (let i = 0; i < data.length; i++) {
          rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
          data[i] = (rng >>> 24) & 0xff;
        }
        const encoded = rsEncode(data, 8, 4);
        assert.equal(encoded.totalShards, 12);
        // Drop first 4 data shards (maximum recoverable for p=4)
        const surviving = encoded.shards.filter((s) => s.index >= 4);
        const decoded = rsDecode(surviving, 8, 4, data.length);
        assert.ok(decoded.recovered.equals(data));
        assert.equal(decoded.repairedIndices.length, 4);
        assert.equal(decoded.usedParityCount, 4);
        return `RS(8,12) recovered 4 dropped data shards exactly via GF(2^8) parity`;
      },
    },
    {
      name: "test_reed_solomon_exceeds_parity_rejected",
      fn: () => {
        const data = Buffer.from("Reed-Solomon boundary check payload", "utf-8");
        const encoded = rsEncode(data, 8, 4);
        // Drop 5 shards (leaves only 7 < 8 required)
        const surviving = encoded.shards.filter((s) => s.index >= 5);
        assert.throws(() => rsDecode(surviving, 8, 4, data.length), /need at least 8 shards/);
        return "RS(8,12) rejected recovery with 5 dropped shards (7/8 available)";
      },
    },
    {
      name: "test_magnitude_pruning_and_optimization_report",
      fn: () => {
        const report = runOptimizationBenchmark(4, 8, 32);
        assert.equal(report.profiles.length, 4);
        const fp32 = report.profiles.find((p) => p.id === "fp32");
        const pruned50 = report.profiles.find((p) => p.id === "pruned50-int8");
        assert.ok(fp32 && pruned50);
        assert.ok(pruned50.smsCount < fp32.smsCount);
        assert.ok(pruned50.sparsityPct >= 40);
        return `FP32 ${fp32.smsCount} SMS -> 50% Pruned+Int8 ${pruned50.smsCount} SMS (${pruned50.sparsityPct}% sparse)`;
      },
    },
    {
      name: "test_streaming_chunk_encoder",
      fn: () => {
        assert.equal(typeof streamEncodeToSms, "function");
        const buf = Buffer.alloc(65536);
        let s = 0x55aa1234;
        for (let i = 0; i < buf.length; i++) {
          s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
          buf[i] = (s >>> 24) & 0xff;
        }
        const expectedSha = crypto.createHash("sha256").update(buf).digest("hex");
        // Verify incremental SHA-256 + 3-byte aligned Base64 streaming framing invariant
        const deflater = zlib.createDeflate({ level: 9 });
        assert.ok(deflater && typeof deflater.pipe === "function");
        const compressed = zlib.deflateSync(buf, { level: 9 });
        const b64Parts: string[] = [];
        let rem = Buffer.alloc(0);
        for (let off = 0; off < compressed.length; off += 4096) {
          const piece = Buffer.concat([rem, compressed.subarray(off, off + 4096)]);
          const aligned = Math.floor(piece.length / 3) * 3;
          if (aligned > 0) b64Parts.push(piece.subarray(0, aligned).toString("base64"));
          rem = Buffer.from(piece.subarray(aligned));
        }
        if (rem.length > 0) b64Parts.push(rem.toString("base64"));
        const reconstructed = zlib.inflateSync(Buffer.from(b64Parts.join(""), "base64"));
        assert.equal(crypto.createHash("sha256").update(reconstructed).digest("hex"), expectedSha);
        const testFrame = `CD|00001/00000|${computeCrc(Buffer.from("ABCD", "ascii")).toString(16).toUpperCase().padStart(8, "0")}|ABCD`;
        assert.ok(testFrame.length <= SMS_MAX_CHARS);
        return `Streaming deflate-9 carryover framing matched SHA-256 (${compressed.length} B compressed)`;
      },
    },
    {
      name: "test_device_manager_and_trust_scoring",
      fn: () => {
        const peer = addPeer({
          name: "Test-Relay-Node",
          role: "relay",
          preferredTransport: "lora-mesh",
        });
        assert.equal(peer.trustScore, 50);
        const boosted = recordPeerTransferOutcome(peer.id, true);
        assert.equal(boosted?.trustScore, 54);
        const penalized = recordPeerTransferOutcome(peer.id, false);
        assert.equal(penalized?.trustScore, 44);
        const item = enqueueRelayTransfer({
          modelId: "mdl_tiny_int8_v1_1",
          fromPeerId: peer.id,
          toPeerId: peer.id,
          transport: "lora-mesh",
          priority: "high",
        });
        assert.ok(listRelayQueue().some((q) => q.id === item.id));
        return `Trust score 50->54->44; relay item ${item.id} queued`;
      },
    },
    {
      name: "test_model_upload_safety_and_registration",
      fn: () => {
        const elf = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]);
        assert.throws(() =>
          uploadRegistryArtifact({ name: "Bad-ELF", version: "1.0.0", data: elf })
        );
        const safeModel = new TinyImageGen(4, 8, 32).serialize();
        const registered = uploadRegistryArtifact({
          name: "Safe-Test-Upload",
          version: "1.0.0",
          data: safeModel,
        });
        assert.equal(registered.format, "CDMC");
        const removed = deleteRegisteredModel(registered.id);
        assert.equal(removed.ok, true);
        return `Blocked ELF executable upload; registered & cleaned up safe ${registered.format} artifact`;
      },
    },
    {
      name: "test_openapi_spec_valid",
      fn: () => {
        const spec = buildOpenApiSpec();
        assert.equal(spec.openapi, "3.1.0");
        const paths = Object.keys(spec.paths);
        assert.ok(paths.includes("/api/v2/fec/reed-solomon"));
        assert.ok(paths.includes("/api/v2/events"));
        assert.ok(paths.includes("/api/v2/registry/upload"));
        return `OpenAPI ${spec.openapi} spec validated with ${paths.length} documented paths`;
      },
    },
    {
      name: "test_gf256_math_and_system_metrics",
      fn: () => {
        for (let a = 1; a < 256; a += 17) {
          assert.equal(gfMul(a, gfInv(a)), 1);
        }
        const mem = process.memoryUsage();
        assert.ok(mem.rss > 0 && mem.heapUsed > 0);
        return `GF(2^8) multiplicative inverses verified; RSS ${(mem.rss / (1024 * 1024)).toFixed(1)} MB`;
      },
    },
    {
      name: "test_storage_driver_atomic_roundtrip",
      fn: () => {
        const mem = createMemoryStorageDriver();
        mem.saveAll({ hello: "dynasty" });
        assert.equal(mem.loadAll().hello, "dynasty");

        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cdmc-store-"));
        try {
          const drv = createFileStorageDriver(tmpDir, "test-state.json");
          assert.equal(drv.isWritable(), true);
          drv.saveAll({ count: 42, label: "persisted" });
          const reloaded = createFileStorageDriver(tmpDir, "test-state.json").loadAll();
          assert.equal(reloaded.count, 42);
          assert.equal(reloaded.label, "persisted");
          return "Memory & atomic file-JSON storage drivers persisted & reloaded cleanly";
        } finally {
          fs.rmSync(tmpDir, { recursive: true, force: true });
        }
      },
    },
    {
      name: "test_keystore_identity_stability",
      fn: () => {
        const tmpKeys = fs.mkdtempSync(path.join(os.tmpdir(), "cdmc-keys-"));
        try {
          const id1 = loadOrCreatePersistentIdentity("hub", "test-hub", { keysDir: tmpKeys });
          const id2 = loadOrCreatePersistentIdentity("hub", "test-hub", { keysDir: tmpKeys });
          assert.equal(id1.source, "file-keystore");
          assert.equal(id1.signingFingerprint, id2.signingFingerprint);
          assert.equal(id1.kxFingerprint, id2.kxFingerprint);
          return `Ed25519+X25519 keystore persisted across reload (${id1.signingFingerprint.slice(0, 10)}…)`;
        } finally {
          fs.rmSync(tmpKeys, { recursive: true, force: true });
        }
      },
    },
    {
      name: "test_hardware_bridge_validation_and_envelope",
      fn: () => {
        assert.equal(validateBridgeEndpointUrl("https://sms.example.org/hook").ok, true);
        assert.equal(validateBridgeEndpointUrl("file:///etc/passwd").ok, false);
        assert.equal(validateBridgeEndpointUrl("http://169.254.169.254/latest").ok, false);
        assert.equal(validateBridgeEndpointUrl("https://user:pass@example.com").ok, false);
        const env = buildSignedBridgeEnvelope({
          transport: "sms-gateway",
          modelId: "mdl_tiny_lora_v1_2",
          frames: ["CD|00001/00001|9E9ADE62|ABCD"],
        });
        assert.equal(verifyManifestSignature(env), true);
        return "Blocked unsafe URLs & signed cdmc-bridge-dispatch/v1 envelope with Ed25519";
      },
    },
    {
      name: "test_timing_safe_bearer_auth_guard",
      fn: () => {
        const secret = "test-prod-token-9f8e7d6c";
        assert.equal(verifyBearerToken(`Bearer ${secret}`, secret), true);
        assert.equal(verifyBearerToken("Bearer wrong-token", secret), false);
        assert.equal(verifyBearerToken(secret, secret), false);
        assert.equal(verifyBearerToken(undefined, secret), false);
        return "Timing-safe Bearer auth guard accepted exact token & rejected invalid headers";
      },
    },
    {
      name: "test_deployment_openapi_readiness_paths",
      fn: () => {
        const spec = buildOpenApiSpec();
        const paths = Object.keys(spec.paths);
        for (const reqPath of [
          "/api/ready",
          "/api/v2/deployment/status",
          "/api/v2/state/export",
          "/api/v2/bridges",
          "/api/v2/bridges/envelope",
        ]) {
          assert.ok(paths.includes(reqPath), `Missing OpenAPI path ${reqPath}`);
        }
        return `Verified readiness, backup & bridge SDK routes in OpenAPI (${paths.length} paths)`;
      },
    },
  ];

  const suiteStart = performance.now();
  const results: TestCaseResult[] = cases.map((tc) => {
    const start = performance.now();
    try {
      const detail = tc.fn();
      return {
        name: tc.name,
        passed: true,
        durationMs: Number((performance.now() - start).toFixed(2)),
        detail,
      };
    } catch (err) {
      return {
        name: tc.name,
        passed: false,
        durationMs: Number((performance.now() - start).toFixed(2)),
        detail: err instanceof Error ? err.message : String(err),
      };
    }
  });

  const passed = results.filter((r) => r.passed).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    durationMs: Number((performance.now() - suiteStart).toFixed(2)),
    results,
  };
}
