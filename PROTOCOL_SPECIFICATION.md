# Protocol Specification — Cloud Dynasty · Model Courier

All SMS transport frames are strictly capped at **160 GSM-7/ASCII characters** (`SMS_MAX_CHARS = 160`).

## 1. Protocol v1 — Sequential SMS (`CD|`)

```text
CD|<seq>/<total>|<crc32_hex>|<base64_payload>
```

- `seq`, `total`: 5-digit zero-padded 1-based integers (e.g., `00001/00042`). Streaming mode uses `00000` for `total` until the final manifest arrives.
- `crc32_hex`: 8-character uppercase hex IEEE CRC-32 computed over the ASCII `base64_payload`.
- `base64_payload`: Up to `128` Base64 characters (`MAX_PAYLOAD_CHARS = 128`) carrying a `zlib` level-9 compressed stream.
- **Note**: CRC-32 detects accidental transmission corruption only. Use Protocol v2 (`CD2|`) for authenticity and replay protection.

## 2. LT Fountain Mode (`CF|`)

```text
CF|<dropletId>/<k>|<degree>|<crc32_hex>|<base64_block>
```

- Splits `zlib-9` compressed bytes into `k` source blocks of `96` bytes (`FOUNTAIN_BLOCK_BYTES = 96`).
- Each droplet XORs `degree` deterministically selected source blocks (seeded by `dropletId`) using a robust soliton-inspired degree distribution.
- Receiver runs an iterative **peeling decoder**: any degree-1 droplet solves its block, XORs out of waiting droplets, and cascades until all `k` blocks are recovered—even with zero return-channel ARQ.
- Final payload is validated by SHA-256 against the transfer manifest.

## 3. Protocol v2 — Authenticated Frame (`CD2|`)

```text
CD2|<transferId>|<seq>/<total>|<flags>|<nonce>|<payload>|<mac12>
```

- `transferId`: Short transfer session identifier.
- `seq`/`total`: 1-based sequence index and total frame count (supports out-of-order ingestion).
- `flags`: Bitmask describing compression/encryption options.
- `nonce`: Per-packet replay-tracking value.
- `mac12`: Truncated 12-hex-char **HMAC-SHA256** tag verified using constant-time comparison (`crypto.timingSafeEqual`).
- Supports **Selective ACK (SACK)** bitmaps, missing-range coalescing, **checkpoint export/resume**, duplicate detection, and replay rejection.

## 4. Systematic Reed-Solomon GF(2⁸)

- Field: `GF(2^8)` with primitive polynomial `x^8 + x^4 + x^3 + x^2 + 1` (`0x11D`).
- Matrix: Top `k` rows = Identity (`I_k`); bottom `p` rows = Cauchy matrix `1 / (x_r ^ y_c)` (`k + p <= 255`).
- Any `k` surviving shards out of `k + p` recover the exact original data via Gaussian elimination over `GF(2^8)`.

## 5. Model Binary Formats

- **`CDMC` (FP32)**: `TinyImageGen` MLP checkpoint (`latentDim`, `hidden`, `imgSize`, Float32 weights & biases).
- **`CDQ8` (Int8)**: Per-tensor symmetric Int8 quantization (~4× smaller than FP32) with stored Float32 scales. Reusing base `fixedScales` preserves delta sparsity during LoRA-style updates.
- **`CDLT` (Delta)**: Byte-wise XOR delta patch between a shared base checkpoint and an updated target checkpoint (`zlib-9` compresses zero runs heavily).
