# Production Readiness & Future Deployment Blueprint

This guide explains what is **already implemented** for durable, hardened deployment and what **external integrations** remain to connect when taking **Cloud Dynasty · Model Courier** to real field devices, SMS gateways, or multi-node cloud clusters.

## Already Built In

| Foundation | Implementation | How to Upgrade Later |
| :--- | :--- | :--- |
| **Durable Persistence** | Atomic temp-write + rename JSON snapshot store (`data/courier-state.json`) + binary artifact store (`data/artifacts/*.bin`). Survives restarts. | Swap `StorageDriver` in `src/lib/storage.ts` for PostgreSQL (Drizzle) or Firestore without changing business logic. |
| **Persistent Keystore** | Ed25519 + X25519 identities persist in `data/keys/*.json` (`0600` inside `0700` dir) or load directly from `COURIER_SIGNING_PRIVATE_KEY_PEM` / `COURIER_KX_PRIVATE_KEY_PEM`. | Wire Cloud KMS, HashiCorp Vault, or Android Keystore via `src/lib/keystore.ts`. |
| **Access & Abuse Protection** | Optional timing-safe Bearer token guard (`COURIER_API_TOKEN`) on mutating admin routes, sliding-window rate limiter (`COURIER_RATE_LIMIT_MAX`), safe HTTP headers, and structured access logs. | Place behind TLS termination (Nginx/Caddy/Cloud Run) and add multi-user OAuth/RBAC. |
| **Hardware Bridge SDK** | Standardized `cdmc-bridge-dispatch/v1` Ed25519-signed webhook envelope + URL-validated bridge registry (`/api/v2/bridges`). | Run a thin Android SMS Gateway app, ESP32/Meshtastic LoRa daemon, or BLE relay that verifies the Ed25519 signature and transmits `frames[]`. |
| **Container & CI/CD** | Multi-stage non-root `Dockerfile`, `docker-compose.yml` with persistent volume, `/api/health` + `/api/ready` probes, graceful `SIGTERM`/`SIGINT` flush, and `.github/workflows/ci.yml`. | Add container registry push + staging/production deploy job once hosting target is chosen. |
| **Backups** | `GET /api/v2/state/export` downloads a complete JSON backup snapshot (excludes private keys). | Schedule periodic exports and back up `data/keys/` separately in encrypted storage. |

## Recommended Field Deployment Path (SMS / LoRa / Mesh)

1. **Hub Server**: Deploy the container (`docker compose up -d --build`) with a strong `COURIER_API_TOKEN` and TLS reverse proxy.
2. **Android SMS Bridge**: Build a lightweight companion Kotlin service holding `READ_SMS`/`SEND_SMS` permissions that polls or receives `cdmc-bridge-dispatch/v1` envelopes, verifies the hub's Ed25519 public key fingerprint, and dispatches `<=160`-char `CD|`, `CF|`, or `CD2|` frames at carrier-safe pacing (e.g., 1 SMS/sec).
3. **LoRa / Meshtastic Relay**: Subscribe a local Python/Rust serial bridge to the same signed JSON contract, forwarding `CF|` LT Fountain droplets over 868/915 MHz mesh where zero cellular coverage exists.
4. **Receiver Verification**: Always verify the manifest **Ed25519 signature** and final **SHA-256 hash** on the receiving phone before loading weights into inference.

## Pre-Production Security Checklist

- [ ] Set a strong random `COURIER_API_TOKEN` in production environment variables.
- [ ] Enable `COURIER_TRUST_PROXY=1` behind Cloud Run, Nginx, or Caddy so rate limiting uses the real client IP.
- [ ] Enable `COURIER_ACCESS_LOG=1` for structured JSON request logs.
- [ ] Inject `COURIER_SIGNING_PRIVATE_KEY_PEM` and `COURIER_KX_PRIVATE_KEY_PEM` from your secrets manager.
- [ ] Never commit `./data/` or `.env` (already excluded by `.gitignore`).
- [ ] Run `GET /api/ready` for Kubernetes/Cloud Run readiness checks.
