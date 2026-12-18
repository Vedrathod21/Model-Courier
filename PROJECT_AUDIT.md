# CLOUD DYNASTY · MODEL COURIER — Project Audit

> Audit Date: 2026-12-18  
> Repository Origin: `Vedrathod21/Model-Courier` (migrated from Python CLI to Node.js 22 full-stack TypeScript)  
> Tagline: **Beyond Boundaries, Beyond Time.**

## 1. Repository Structure (Verified on Disk)

| Path | Role | Status |
|---|---|---|
| `server.ts` | Express 5 API + Vite dev middleware (`0.0.0.0:3000`) | Active |
| `src/lib/protocol.ts` | Protocol v1 (`CD\|seq/total\|CRC32\|base64`), zlib-9, Base64, XOR parity, loss simulation | Active |
| `src/lib/fountain.ts` | LT Fountain Codes (`CF\|id/k\|deg\|CRC32\|base64`), peeling decoder, XOR delta, Int8 quantization | Active |
| `src/lib/tinyModel.ts` | Pure-TS `TinyImageGen` MLP (`CDMC` FP32 & `CDQ8` Int8), seeded Xavier init, PNG encoder | Active |
| `src/lib/protocolTests.ts` | 14 automated unit & integration tests | Active (14/14 passing) |
| `src/components/SlowSpeedMission.tsx` | Live slow-speed Sender→Phone transfer UI & 10 MiB benchmark | Active |
| `src/App.tsx` | Cloud Dynasty workspace UI | Active |
| `demo_run/` | Imported historical Python run snapshot (`demo_report.json`, 5 `.sms` samples, 2 `.png`, 2 `.pt`) | Reference archive |

## 2. Verified Baseline Pipeline

1. **Create**: `TinyImageGen` deterministic Xavier MLP (`latent -> hidden -> hidden -> H*W*3`, `ReLU`, `Tanh`).
2. **Quantize / Delta**: Symmetric Int8 quantization (4.0× smaller than FP32) with base-scale preservation + byte-wise XOR delta (~94% smaller on sparse 2% updates).
3. **Compress & Encode**: `zlib` level-9 deflate + standard ASCII Base64.
4. **Packetize**:
   - Sequential v1 (`CD|seq/total|CRC32|payload`, ≤160 chars)
   - LT Fountain (`CF|id/k|deg|CRC32|payload`, ≤155 chars)
5. **Transmit / Loss Simulation**: Configurable drop rate, CRC bit-flip noise, and slow-speed rate (1–24 SMS/s).
6. **Reassemble & Decode**: Exact sequence check (v1) or belief-propagation peeling (LT Fountain).
7. **Verify**: IEEE CRC-32 per chunk + SHA-256 over full payload.
8. **Inference**: Load recovered bytes into `TinyImageGen` and encode 64×64 or 32×32 RGB PNG.

## 3. Critical Bugs, Gaps & Weaknesses Identified

| Severity | Finding | Location | Remediation |
|---|---|---|---|
| **High** | CRC-32 is non-cryptographic; no HMAC packet authentication, no Ed25519 manifest signature, no encryption | `src/lib/protocol.ts` | Add `src/lib/security.ts` (Ed25519, X25519+HKDF+AES-256-GCM, HMAC-SHA256) |
| **High** | No replay protection or transfer ID scoping on packets | `src/lib/protocol.ts` | Introduce Protocol v2 (`CD2\|...`) with `transferId`, nonce, and `ReplayWindow` |
| **High** | Unbounded decompression risk if malformed zlib bomb is passed to `inflateSync` | `src/lib/protocol.ts`, `src/lib/fountain.ts` | Add `maxOutputLength` guard and payload safety inspection |
| **Medium** | No Selective ACK bitmap, out-of-order resume checkpoint, or retry policy | `server.ts`, `src/lib/protocol.ts` | Implement `TransferSessionV2` with SACK, missing ranges, checkpoint JSON |
| **Medium** | No model registry, versioning, or adapter abstraction beyond `TinyImageGen` | `src/lib/tinyModel.ts` | Add `src/lib/modelRegistry.ts` with extensible `ModelAdapter` interface |
| **Medium** | Transport layer lacks unified adapter contract & honest hardware status flags | `src/lib/fountain.ts` | Add `src/lib/transports.ts` (10 adapters + Smart Transfer Optimizer) |
| **Low** | No persistent analytics store or JSON/CSV export for audit/transfer metrics | `server.ts` | Add real in-memory analytics & audit log exports in `/api/v2/*` |
| **Low** | Legacy `demo_run/*.pt` PyTorch pickle artifacts remain archived on disk (never loaded in Node) | `demo_run/` | Document explicitly; never deserialize untrusted pickle files |

## 4. Compatibility Guarantee

All existing v1 endpoints (`/api/health`, `/api/demo-archive`, `/api/create`, `/api/chunk`, `/api/reassemble`, `/api/demo`, `/api/generate`, `/api/estimate`, `/api/tests`, `/api/mission/*`) and wire formats (`CD|...`, `CF|...`) remain unchanged and backward compatible.
