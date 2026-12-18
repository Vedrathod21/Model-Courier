# CLOUD DYNASTY · MODEL COURIER — Security Audit & Trust Model

## Cryptographic Safeguards Implemented (`src/lib/security.ts`)

| Control | Mechanism | Library | Purpose |
|---|---|---|---|
| **Manifest Authenticity** | Ed25519 digital signature over canonical JSON | `node:crypto` | Prevents manifest spoofing & metadata tampering |
| **End-to-End Confidentiality** | X25519 ECDH + HKDF-SHA256 + AES-256-GCM (12-byte CSPRNG IV, 16-byte tag) | `node:crypto` | Protects model weights in transit over untrusted relays |
| **Packet Authentication** | Truncated HMAC-SHA256 (12 hex chars) checked via `crypto.timingSafeEqual` | `node:crypto` | Rejects forged or modified `CD2\|` packets |
| **Replay Protection** | `ReplayWindow` tracking `(transferId, seq, nonce)` tuples | In-memory `Set` | Blocks replayed packets across transfers |
| **Decompression Safety** | `zlib.inflateSync(buf, { maxOutputLength })` (default 16 MiB cap) | `node:zlib` | Blocks zip-bomb memory exhaustion |
| **Malicious Payload Screen** | Magic-header checks (ELF, PE/MZ, Mach-O, shebang) + strict tensor byte-length checks | Pure TS | Rejects disguised executables & malformed weight headers |
| **Integrity Verification** | SHA-256 full-payload digest compared via `crypto.timingSafeEqual` | `node:crypto` | Final cryptographic integrity check (CRC-32 is transport-only) |
| **Secret Hygiene** | No hardcoded private keys or API tokens; ephemeral CSPRNG keys generated per runtime | `node:crypto` | Safe default startup |

## Explicitly Distinguished Guarantees

- **CRC-32 (`CD|`, `CF|`)** detects accidental bit-flips only. It is **never** treated as authentication or tamper protection against an active attacker.
- **HMAC-SHA256 + Ed25519 + AES-256-GCM (`CD2|`)** provide cryptographic authentication, integrity, and confidentiality.
- **Legacy `demo_run/*.pt` files** are PyTorch pickle archives kept strictly as static read-only references and are never deserialized by the Node.js server.

## Remaining Production Considerations

1. **Key Persistence & PKI**: Ephemeral Ed25519/X25519 keys rotate on server restart. Production deployments should store device keys in OS Keystore / Secure Enclave / HSM with signed peer certificates.
2. **Per-User API Auth**: This demo workbench exposes `/api/*` without login for interactive testing. Before exposing on a public network, add token/OAuth authentication and rate limiting.
3. **Full-Length MACs on High-Bandwidth Links**: SMS frames constrain overhead, so `CD2|` uses a 48-bit (12-hex) truncated HMAC tag per SMS frame plus full 256-bit SHA-256 + Ed25519 signature + 128-bit GCM tag on the complete payload. High-bandwidth transports should carry full 256-bit HMACs.
4. **Disk Sandboxing**: Temporary session storage currently lives in bounded in-memory maps (`MAX_SESSIONS = 12`, `MAX_MISSIONS = 8`, `MAX_AUDIT_LOGS = 200`).
