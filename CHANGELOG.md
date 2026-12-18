# Changelog — Cloud Dynasty · Model Courier

## v2.0.0 — Full-Stack Evolution (Node.js 22 + React 19)

### Added
- **Protocol v2 (`CD2|`)**: Sequence-validated authenticated frames with HMAC-SHA256 tags, replay window protection, out-of-order ingestion, Selective ACK bitmaps, and checkpoint export/resume.
- **Error Correction**:
  - Real **LT Fountain Codes (`CF|`)** with peeling decoder and CRC-32 validation for zero-ARQ loss recovery.
  - Systematic **Reed-Solomon GF(2⁸)** Cauchy erasure codec (`rsEncode` / `rsDecode`).
- **AI Model Management & Optimization**:
  - Versioned model registry with extensible adapters (`TinyImageGen` FP32 `CDMC`, Int8 `CDQ8`, and LoRA-style XOR delta `CDLT`).
  - Scale-preserving Int8 quantization (`fixedScales`) cutting sparse delta payloads dramatically.
  - Magnitude weight pruning and benchmarking (FP32 vs Int8 vs 30% Pruned+Int8 vs 50% Pruned+Int8).
  - Safe model upload endpoint with executable header blocking and 4 MB interactive limit.
- **Streaming Encoder**: Single-pass bounded-memory `zlib.createDeflate` level-9 encoder with 3-byte aligned Base64 carryover framing.
- **Security Architecture**: Ephemeral Ed25519 manifest signing, X25519 + HKDF-SHA256 + AES-256-GCM end-to-end encryption, constant-time HMAC checks, 16 MiB zip-bomb guard, and JSON/CSV audit log export.
- **Multi-Transport & Devices**: Unified 10-transport adapter matrix (honestly tagged `active`, `simulated`, `requires_hardware`, `experimental`), smart transfer optimizer, local peer device manager with trust scoring, and store-and-forward relay queue.
- **Observability & API**: Live Server-Sent Events (`/api/v2/events`), Node.js system resource metrics (`/api/v2/system/resources`), OpenAPI 3.1.0 specification (`/api/v2/openapi.json`), and JSON/CSV analytics export.
- **UI**: New **Optimize, RS & Devices** tab (`AdvancedLab`) completing the dashboard alongside Slow-Speed SMS Mission, Registry & Optimizer, Security & Recovery, Analytics & Audit, End-to-End Demo, Chunk, Reassemble, and Tests.
- **Testing & Documentation**: Expanded automated suite to **30 real tests** and added `PROJECT_AUDIT.md`, `ARCHITECTURE.md`, `FEATURE_ROADMAP.md`, `SECURITY_AUDIT.md`, `TECHNICAL_DEBT.md`, `INSTALLATION.md`, `QUICKSTART.md`, `API_REFERENCE.md`, `PROTOCOL_SPECIFICATION.md`, `SECURITY.md`, `TROUBLESHOOTING.md`, `DEPLOYMENT.md`, and `CHANGELOG.md`.

### Changed
- Migrated from the original Python/PyTorch CLI (`Vedrathod21/Model-Courier`) to a zero-native-dependency Node.js 22 + Express 5 + React 19 + Vite 6 full-stack TypeScript application while preserving byte-for-byte `CD|` v1 wire compatibility with `demo_run/sms_sample/`.
