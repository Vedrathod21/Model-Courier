# Security Policy & Architecture — Cloud Dynasty · Model Courier

## Cryptographic Safeguards

All cryptographic primitives use Node.js built-in `node:crypto`—no custom cryptographic algorithms are implemented.

- **Digital Signatures**: **Ed25519** signs model manifests so receivers verify publisher identity and detect manifest tampering.
- **End-to-End Encryption**: **X25519** ephemeral ECDH key exchange + **HKDF-SHA256** key derivation + **AES-256-GCM** authenticated encryption protects payload confidentiality and integrity in transit.
- **Packet Authentication**: Protocol v2 (`CD2|`) attaches **HMAC-SHA256** tags verified in constant time via `timingSafeEqual`.
- **Replay Protection**: `ReplayWindow` rejects duplicate/replayed `(transferId, seq, nonce)` frames.
- **CRC-32 Separation**: IEEE CRC-32 in `CD|` v1 and `CF|` frames is used **only** for accidental corruption detection, never for cryptographic authentication.

## Input & Payload Safety

- **Decompression Bomb Guard**: `safeInflate` enforces a hard **16 MiB** decompressed size cap.
- **Upload Screening**: `inspectPayloadSafety` checks uploaded buffers (capped at **4 MB** in interactive uploads) and rejects executable headers (ELF, PE, Mach-O, shebang scripts) and invalid model dimensions.
- **No Unsafe Deserialization**: PyTorch `pickle` loading was eliminated during the Node.js migration. Only structured numeric tensor formats (`CDMC`, `CDQ8`, or raw screened bytes) are parsed.
- **Bounded Audit Logging**: Security events are recorded in a bounded in-memory ring buffer and exportable as JSON or CSV.

## Known Operational Limits

- Ephemeral Ed25519/X25519 device identities are generated at server startup in memory; persistent hardware-backed keystores (e.g., Android Keystore / HSM) are required for production deployments.
- Audit logs, analytics, device registries, and uploaded artifacts are stored in bounded in-memory maps and reset when the Node.js process restarts.
- No user accounts or authentication gate are enabled in this local single-tenant workspace. Add reverse-proxy auth or role-based access control before exposing publicly.
