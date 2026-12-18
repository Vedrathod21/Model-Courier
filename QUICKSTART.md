# Quickstart — Cloud Dynasty · Model Courier

Get hands-on with offline-first AI model distribution in under 2 minutes.

## 1. Run the Slow-Speed SMS Mission

Open the **Slow-Speed SMS & 10MB** tab:

1. Choose **Protocol v1 (`CD|`)**, **LT Fountain (`CF|`)**, or **Delta-Patch** mode.
2. Adjust simulated packet loss (e.g., `25%`).
3. Click **Start Mission** and watch individual `<=160`-character SMS packets transmit step-by-step to the receiver phone.
4. Once complete, run inference on the recovered `TinyImageGen` weights directly on the receiver panel.
5. Run the **10 MiB Benchmark** to measure real Int8 quantization, sparse delta compression, and LT Fountain droplet counts.

## 2. Explore the Registry, Security & Recovery

- **Registry & Optimizer**: Inspect seeded `TinyImageGen` FP32, Int8, and LoRA-Delta artifacts, create new models, compare the 10-transport capability matrix, and get an optimizer recommendation.
- **Security & Recovery**: Generate an **Ed25519**-signed manifest, encrypt payload bytes with **X25519 + HKDF-SHA256 + AES-256-GCM**, frame into **`CD2|`** packets, simulate packet drops, replay attacks, and tampered HMAC tags, and verify Selective ACK + checkpoint resume.

## 3. Run Optimization, Reed-Solomon & Devices

Open **Optimize, RS & Devices**:

- Run the **Optimization Benchmark** comparing FP32, Int8, 30% Pruned + Int8, and 50% Pruned + Int8 (SMS count, inference ms, MSE/PSNR).
- Test **Systematic Reed-Solomon GF(2⁸)** erasure coding by adjusting data shards, parity shards, and dropped shards.
- Upload a custom artifact (screened against executable signatures and 4 MB limit).
- Run the **Streaming Chunk Encoder** (`zlib.createDeflate` level-9 + aligned 3-byte Base64 carryover).
- Manage local peer identities, trust scores, and the store-and-forward relay queue.
- View live server resources via **SSE** (`/api/v2/events`) and inspect the **OpenAPI 3.1** spec (`/api/v2/openapi.json`).

## 4. Run All 30 Automated Tests

Open **Tests (30)** and click **Run All 30 Tests** to verify CRC-32, `CD|` v1, `CF|` LT Fountain Codes, `CD2|` v2, Reed-Solomon GF(2⁸), magnitude pruning, delta compression, Int8 quantization, Ed25519, X25519/AES-256-GCM, upload screening, devices, OpenAPI 3.1, and system metrics.
