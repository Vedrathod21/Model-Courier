# API Reference — Cloud Dynasty · Model Courier

All endpoints are served from the same origin on port `3000`. A machine-readable **OpenAPI 3.1.0** schema is served live at `GET /api/v2/openapi.json`.

## Core v1 Endpoints

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Basic service health check |
| `GET` | `/api/demo-archive` | Read imported `demo_run/` reference report, sample `.sms` packets, and PNGs |
| `POST` | `/api/create` | Create a new `TinyImageGen` model checkpoint (`CDMC`) |
| `POST` | `/api/chunk` | Compress (`zlib-9`), Base64-encode, and split into `CD|` SMS packets + XOR parity |
| `POST` | `/api/reassemble` | Reassemble and CRC-32/SHA-256 verify `CD|` SMS packets |
| `POST` | `/api/demo` | Execute the 6-step end-to-end demo pipeline |
| `POST` | `/api/estimate` | Estimate SMS packet count and transfer duration for a given byte size |
| `POST` | `/api/tests` | Run all 30 automated unit and integration tests |

## Slow-Speed SMS & 10 MiB Mission Endpoints

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `POST` | `/api/mission/start` | Initialize a slow-speed SMS, LT Fountain, or delta mission |
| `POST` | `/api/mission/tick` | Deliver the next batch of simulated SMS packets |
| `POST` | `/api/mission/infer` | Run inference on the recovered receiver-side model |
| `POST` | `/api/mission/benchmark-10mb` | Benchmark real 10 MiB checkpoint quantization, sparse delta, and LT Fountain overhead |

## Platform v2 Endpoints

### Registry & Optimization

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v2/registry` | List extensible model adapters and registered model versions |
| `POST` | `/api/v2/registry/create` | Create and register a FP32 (`CDMC`) or Int8 (`CDQ8`) `TinyImageGen` artifact |
| `POST` | `/api/v2/registry/upload` | Screen (blocks ELF/PE/Mach-O/shebang; 4 MB cap) and upload an external model artifact |
| `DELETE` | `/api/v2/registry/:id` | Delete a user-created or uploaded model (core seeded models are locked) |
| `POST` | `/api/v2/optimize/benchmark` | Measure FP32 vs Int8 vs 30% Pruned+Int8 vs 50% Pruned+Int8 |
| `POST` | `/api/v2/optimizer/recommend` | Recommend optimal transport, compression profile, and redundancy level |

### Error Correction & Streaming

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `POST` | `/api/v2/fec/reed-solomon` | Encode payload into systematic `RS(k, p)` GF(2⁸) shards, drop `dropCount`, and decode |
| `POST` | `/api/v2/streaming/encode` | Run single-pass bounded-memory `zlib.createDeflate` + `<=160`-char SMS framing |

### Security, Recovery & Transports

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v2/transports` | Retrieve the 10-transport capability matrix (`active`, `simulated`, `requires_hardware`, `experimental`) |
| `GET` | `/api/v2/security/status` | View ephemeral Ed25519/X25519 device identities and recent audit events |
| `POST` | `/api/v2/security/package` | Sign manifest (Ed25519), encrypt payload (X25519+HKDF+AES-256-GCM), and encode `CD2|` frames |
| `POST` | `/api/v2/security/verify-and-recover` | Verify HMAC/Ed25519, reject replay/tampered frames, and test Selective ACK + checkpoint resume |

### Devices, Observability & Exports

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v2/devices` | List local peer identities, trust scores, and store-and-forward relay queue |
| `POST` | `/api/v2/devices` | Register a new local peer device identity |
| `POST` | `/api/v2/devices/relay` | Queue a multi-hop store-and-forward model transfer |
| `GET` | `/api/v2/system/resources` | Return live Node.js RSS, heap, CPU count, load average, and uptime |
| `GET` | `/api/v2/analytics` | Retrieve aggregated transfer metrics |
| `GET` | `/api/v2/analytics/export` | Export recorded analytics as JSON or CSV (`?format=csv`) |
| `GET` | `/api/v2/audit/export` | Export security audit log as JSON or CSV (`?format=csv`) |
| `GET` | `/api/v2/events` | Server-Sent Events (SSE) stream publishing live platform snapshots every 5 seconds |
| `GET` | `/api/v2/openapi.json` | Serve OpenAPI 3.1.0 specification JSON |
