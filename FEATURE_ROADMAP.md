# CLOUD DYNASTY · MODEL COURIER — Feature Roadmap

## Top 20 Prioritized Feature Opportunities

| # | Feature | Priority | Status | Notes |
|---|---|---|---|---|
| 1 | Ed25519 manifest signing & tamper verification | P0 | **Implemented** | `src/lib/security.ts` |
| 2 | X25519 + HKDF + AES-256-GCM E2E authenticated encryption | P0 | **Implemented** | `src/lib/security.ts` |
| 3 | Bounded zlib decompression & payload safety checks | P0 | **Implemented** | Blocks zip-bombs & executable headers |
| 4 | Protocol v2 frame (`CD2\|...`) with HMAC-SHA256 & replay protection | P0 | **Implemented** | `src/lib/protocolV2.ts` |
| 5 | Selective ACK (SACK) bitmap & missing-range extraction | P0 | **Implemented** | `src/lib/protocolV2.ts` |
| 6 | Resumable transfer checkpoints (export/import state) | P0 | **Implemented** | `src/lib/protocolV2.ts` |
| 7 | LT Fountain Codes + peeling decoder (loss-tolerant) | P0 | **Implemented** | `src/lib/fountain.ts` |
| 8 | Scale-preserving XOR delta compression (~94% smaller) | P0 | **Implemented** | `src/lib/fountain.ts`, `tinyModel.ts` |
| 9 | Symmetric Int8 quantization (4.0× smaller raw weights) | P0 | **Implemented** | `CDQ8` format |
| 10 | Multi-transport adapter interface (10 transports, honest status) | P1 | **Implemented** | `src/lib/transports.ts` |
| 11 | Smart Transfer Optimizer (cost, time, EC, compression advice) | P1 | **Implemented** | `src/lib/transports.ts` |
| 12 | Model Registry with versioning, lineage & format detection | P1 | **Implemented** | `src/lib/modelRegistry.ts` |
| 13 | Transfer Analytics & Security Audit Log with JSON/CSV export | P1 | **Implemented** | `/api/v2/analytics`, `/api/v2/audit/export` |
| 14 | Live Slow-Speed SMS → Receiver Phone simulator & 10 MiB bench | P1 | **Implemented** | `SlowSpeedMission.tsx` |
| 15 | Persistent disk/DB storage for checkpoints & model catalog | P2 | Planned | Swap in-memory store for SQLite/Cloud SQL/Firestore |
| 16 | Streaming file-backed chunking for multi-GB checkpoints | P2 | Planned | Node Readable/Transform streams |
| 17 | RaptorQ (RFC 6330) & Reed-Solomon systematic FEC | P2 | Planned | Native/WASM codec recommended for >10 MB |
| 18 | Native Android/iOS BLE, Wi-Fi Direct & SMS broadcast bridge | P3 | Planned | Requires mobile hardware permissions |
| 19 | Multi-hop store-and-forward peer trust scoring & routing | P3 | Planned | Mesh discovery & DTN bundle protocol |
| 20 | LoRa hardware transceiver adapter (SX1262 / Meshtastic bridge) | P3 | Planned | Serial/BLE radio integration |

## Execution Stages Completed

- **Stage 1**: Audit, baseline tests & documentation
- **Stage 2**: Critical security & zlib-bomb safeguards
- **Stage 3**: Protocol v2 (`CD2|...`) with backward compatibility to v1 (`CD|...`) and LT fountain (`CF|...`)
- **Stage 4**: Out-of-order handling, Selective ACK, duplicate detection, resumable checkpoints
- **Stage 5**: LT Fountain Codes, XOR parity, Int8 quantization, scale-preserving XOR delta
- **Stage 6**: Ed25519 signing, X25519 + AES-256-GCM encryption, HMAC-SHA256 packet auth, replay protection
- **Stage 7**: 10-transport pluggable adapter interface & Smart Transfer Optimizer
- **Stage 8**: Extensible Model Registry & Catalog with versioning & lineage
- **Stage 9**: Versioned `/api/v2/*` REST endpoints & integrated Cloud Dynasty dashboard tabs
- **Stage 10**: Real analytics store, structured audit logging, JSON/CSV exports
- **Stage 12**: Automated regression test suite (22 tests) & full build/lint verification
