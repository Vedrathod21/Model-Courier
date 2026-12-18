# Deployment Guide — Cloud Dynasty · Model Courier

## Build & Start

1. Install dependencies cleanly:

   ```bash
   npm ci
   ```

2. Build the production frontend bundle (`dist/`):

   ```bash
   npm run build
   ```

3. Start the production server:

   ```bash
   PORT=3000 npm start
   ```

`npm start` runs `node server.ts` directly on Node.js 22, serving:

- Compiled static frontend from `dist/`
- All `/api/*` and `/api/v2/*` REST endpoints
- Live SSE stream at `/api/v2/events`
- OpenAPI 3.1 schema at `/api/v2/openapi.json`

## Production Considerations

- **Persistence**: Current runtime stores registry additions, device trust records, analytics, and audit logs in bounded in-memory maps. Attach a durable database (PostgreSQL / Firestore) before multi-user or long-running production use.
- **Identity & Keys**: Server identities (Ed25519 / X25519) are generated ephemerally per boot. Load persistent keys from a secrets manager or hardware keystore in production.
- **Reverse Proxy & SSE**: Disable response buffering (e.g., `X-Accel-Buffering: no`, already set by the server) so `/api/v2/events` streams cleanly behind Nginx/Cloud Run/Caddy.
- **Access Control**: Protect write endpoints (`/api/v2/registry/upload`, `/api/v2/devices`, `/api/v2/devices/relay`, `/api/v2/bridges`) behind `COURIER_API_TOKEN` or auth before exposing on the public internet.
- **Hardware Transports**: Carrier SMS, Bluetooth/BLE, Wi-Fi Direct, LoRa, and Satellite require native mobile/embedded bridges outside the web server.

## Vercel Deployment (Serverless)

This repository includes `vercel.json` and `api/index.ts` ready for direct Vercel deployment:

1. Push the repository to GitHub and import it into Vercel.
2. Vercel auto-detects `vercel.json` (`buildCommand: npm run build`, `outputDirectory: dist`, Node `>=22`).
3. Recommended Environment Variables on Vercel:
   - `COURIER_STORAGE=memory` (or leave default to use ephemeral `/tmp`)
   - `COURIER_API_TOKEN=<strong-random-token>` (protects mutating admin routes)
   - `COURIER_TRUST_PROXY=1`
   - Optional: `COURIER_SIGNING_PRIVATE_KEY_PEM` and `COURIER_KX_PRIVATE_KEY_PEM` for stable signing fingerprints across cold starts
4. **Serverless Notes**:
   - Vercel filesystems are read-only outside `/tmp`, so cold starts reset local state unless you attach a hosted database (PostgreSQL / Firestore).
   - `/api/v2/events` automatically sends an immediate SSE snapshot and closes cleanly on Vercel to prevent serverless timeout errors.
   - `demo_run/**` is explicitly bundled via `includeFiles` in `vercel.json`.

