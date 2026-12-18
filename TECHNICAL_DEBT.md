# CLOUD DYNASTY · MODEL COURIER — Technical Debt & Known Limitations

## Honest Engineering Inventory

| Area | Current State | Impact | Recommended Next Step |
|---|---|---|---|
| **Hardware Transports** | Bluetooth, BLE, Wi-Fi Direct, LoRa, and Satellite adapters share the real `TransportAdapter` contract but are explicitly marked `requires_hardware`, `simulated`, or `experimental` | Node.js container has no radio hardware or carrier SMS gateway | Build platform bridges (Android Kotlin / Meshtastic serial / SMPP SMS gateway) |
| **FEC Scaling** | LT Fountain Codes (`CF\|`) handle small-to-medium payloads reliably under 20–25% loss; no RaptorQ (RFC 6330) or Reed-Solomon native codec | Large multi-MB models incur higher peeling overhead | Integrate a WASM/native RaptorQ codec for >5 MB checkpoints |
| **Persistence** | Registry, sessions, analytics, and audit logs use bounded in-memory maps | State resets on server restart / container sleep | Add optional SQLite, PostgreSQL (Cloud SQL), or Firestore persistence layer |
| **Streaming I/O** | `chunkData` / `encodeFountainData` buffer full payloads in RAM (fine for ≤20 MB in demo) | Very large (≥500 MB) checkpoints would pressure RAM on low-memory phones | Convert encoder/decoder pipelines to chunked `Readable`/`Transform` streams |
| **Key Management** | Ephemeral per-boot Ed25519 & X25519 keypairs | Signatures verify within current runtime session unless public key is exported | Persist device keypairs in hardware keystore / encrypted vault |
| **Model Formats** | Real inference executes on `TinyImageGen` (`CDMC` FP32 & `CDQ8` Int8) | GGUF, ONNX, and safetensors checkpoints can be packaged/transferred as raw blobs, not executed in Node | Pair with ONNX Runtime / WebGPU / mobile inference engines on target device |
| **Python CLI Artifacts** | Original `.py` source files were removed during the Node.js migration per environment runtime constraints | `python src/courier_cli.py` is no longer in this container | Keep wire-format parity (`CD\|`, `CF\|`, CRC-32, zlib-9, SHA-256) with original Python protocol |
