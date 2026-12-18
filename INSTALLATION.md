# Installation Guide — Cloud Dynasty · Model Courier

> **Tagline:** Beyond Boundaries, Beyond Time.

This project runs as a full-stack **Node.js 22 + Express 5 + React 19 + Vite 6 + Tailwind v4** application with zero native ML binaries or Python runtime dependencies.

## Prerequisites

- **Node.js 22.x** (uses native TypeScript type-stripping for `node server.ts`)
- **npm 10+**

## Local Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. (Optional) Configure environment variables:

   ```bash
   cp .env.example .env
   ```

   Only `PORT` is used (defaults to `3000`). No external API keys or database credentials are required.

3. Start the development server:

   ```bash
   npm run dev
   ```

4. Open `http://localhost:3000` in your browser.

## Production Build & Run

```bash
npm run build
npm start
```

- `npm run build` compiles the React frontend into `dist/`.
- `npm start` executes `node server.ts`, serving both the REST/SSE API and the compiled frontend on port `3000`.

## Running Checks

```bash
npm run lint
node --check server.ts
node -e "import('./src/lib/protocolTests.ts').then(m => { const r = m.runProtocolTests(); console.log(r); if (r.failed > 0) process.exit(1); })"
```

## Runtime Notes

- The imported `demo_run/` directory is preserved as a read-only reference snapshot for backward compatibility verification.
- Physical radios (Bluetooth, BLE, Wi-Fi Direct, LoRa, Satellite) and carrier SMS gateways are **not** present in standard server environments and are explicitly marked `requires_hardware`, `simulated`, or `experimental` inside the app.
