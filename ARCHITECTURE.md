# CLOUD DYNASTY · MODEL COURIER — System Architecture

## Modular Monolith Design

Core protocol, security, compression, transport, and registry logic are kept strictly independent of the Express HTTP layer and React UI so they can be reused by CLI tools, SDKs, or future mobile/mesh bridges.

```
┌──────────────────────────────────────────────────────────────────────┐
│                     React + Vite Dashboard (UI)                      │
│  Slow-Speed Mission · Model Registry & Optimizer · Security Center   │
│  Analytics & Audit · End-to-End Demo · Create · Chunk · Reassemble   │
└───────────────────────────────────┬──────────────────────────────────┘
                                    │ HTTP JSON (/api/* and /api/v2/*)
┌───────────────────────────────────▼──────────────────────────────────┐
│                        Express 5 API Gateway                         │
│           Input validation · Safe error responses · Exports          │
└───┬────────────┬────────────┬────────────┬────────────┬──────────────┘
    │            │            │            │            │
┌───▼───┐  ┌─────▼─────┐ ┌────▼────┐ ┌─────▼──────┐ ┌──▼──────────┐
│Proto  │  │Error      │ │Security │ │Transports  │ │Model        │
│v1/v2  │  │Correction │ │& Trust  │ │& Optimizer │ │Registry &   │
│Core   │  │LT/Parity  │ │AES/Ed255│ │10 Adapters │ │Analytics    │
└───────┘  └───────────┘ └─────────┘ └────────────┘ └─────────────┘
```

## Module Responsibilities

1. **Protocol Core (`src/lib/protocol.ts`, `src/lib/protocolV2.ts`)**
   - v1 (`CD|seq/total|CRC32|payload`): preserved for full backward compatibility with the original Python repo and `demo_run/` packets.
   - v2 (`CD2|transferId|seq/total|flags|nonce|payload|mac12`): adds protocol versioning, unique transfer IDs, feature flags (`ENC`, `AUTH`, `DELTA`, `INT8`, `PRIORITY`, `PARITY`), per-packet nonces, HMAC-SHA256 authentication, out-of-order reassembly, duplicate rejection, Selective ACK bitmaps, missing-range extraction, and resumable JSON checkpoints.
2. **Error Correction (`src/lib/fountain.ts`)**
   - Symmetric Int8 quantization with fixed base-scale support (`fixedScale`).
   - Byte-wise XOR delta encoding/decoding.
   - Practical LT Fountain Code encoder (`CF|dropletId/k|deg|CRC32|payload`) and belief-propagation peeling decoder. Note: LT codes here are an erasure-coding implementation suited for POC/small-to-medium payloads; RaptorQ (RFC 6330) is documented on the roadmap for multi-megabyte carrier scale.
3. **Security & Trust (`src/lib/security.ts`)**
   - **Ed25519** digital signatures over canonical JSON manifests.
   - **X25519 ECDH + HKDF-SHA256 + AES-256-GCM** end-to-end authenticated encryption (ephemeral per-session keys; zero hardcoded secrets).
   - **HMAC-SHA256** per-packet authentication with `crypto.timingSafeEqual`.
   - **ReplayWindow** rejecting replayed `(transferId, seq, nonce)` tuples.
   - **Safety Inspection** guarding against zlib bombs (`maxOutputLength`), oversized tensor allocations, and unexpected executable headers.
   - **Structured Audit Log** with bounded ring storage and JSON/CSV export.
4. **Multi-Transport Layer (`src/lib/transports.ts`)**
   - Unified `TransportAdapter` contract for 10 transports, explicitly labeled `active`, `simulated`, `requires_hardware`, or `experimental`.
   - **Smart Transfer Optimizer** producing transparent estimates and recommended compression/EC/chunk settings.
5. **Model Registry & Analytics (`src/lib/modelRegistry.ts`)**
   - Extensible `ModelAdapter` interface supporting `TinyImageGen` (FP32 `CDMC` & Int8 `CDQ8`), LoRA/delta packages, and raw binary artifacts.
   - Versioning, parent-child lineage tracking, resource estimation, transfer history tracking, and JSON/CSV report exports.

## Data Flow (Secure Protocol v2 Transfer)

`Model Weights` → `Optional Int8 / Delta` → `zlib-9` → `Optional X25519+AES-256-GCM` → `Ed25519 Manifest Sign` → `CD2| Packetize + HMAC-SHA256` → `Transport Adapter` → `Replay + HMAC Verify` → `Out-of-Order / SACK / Resume` → `AES-GCM Decrypt` → `Bounded Inflate` → `SHA-256 & Safety Check` → `Model Adapter Load & Inference`

## Runtime Constraints

- Runtime: Node.js 22 (`node server.ts` / `tsx server.ts`), single-process modular monolith on port 3000 (`0.0.0.0`).
- Storage: Ephemeral in-memory maps (bounded capacity to prevent unbounded RAM growth); no external database required for preview.
