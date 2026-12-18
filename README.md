# 🚀 Cloud Dynasty · Model Courier

> **Beyond Boundaries, Beyond Time.**  
> *Built on Vision, United by Purpose, Defined by Infinity.*

---

## 📌 What is this project?

**Cloud Dynasty · Model Courier** is an offline-first AI model weights distribution platform that compresses, secures, splits, transmits, verifies, and reassembles AI checkpoints across **≤160-character SMS packets** and modular low-bandwidth/mesh transports. It helps developers, researchers, and offline communities deliver small AI models, quantized checkpoints, and LoRA-style delta updates even where broadband internet is unavailable.

## 🎯 Problem Statement

Many users and developers face challenges such as:

- **Zero or unreliable internet access** in remote and last-mile communities where basic SMS or local mesh links still work.
- **Heavy AI model downloads** that normally require APKs, app stores, or high-speed broadband.
- **Severe packet loss and corruption** over constrained text/radio channels without reliable return paths.
- **Security and integrity risks** when transferring executable or untrusted model files across untrusted relays.
- **Lack of practical tooling** to test quantization, magnitude pruning, error correction, cryptographic signing, and store-and-forward delivery in one unified workflow.

## ✨ Features

- **Model-over-SMS Protocols**:
  - **Protocol v1 (`CD|`)**: Sequential `<=160`-char SMS packets with `zlib-9` compression, Base64 framing, and CRC-32 checks.
  - **LT Fountain Mode (`CF|`)**: Real rateless peeling decoder recovering dropped packets with zero return-channel ARQ.
  - **Protocol v2 (`CD2|`)**: Authenticated frames with sequence validation, duplicate detection, out-of-order reassembly, **Selective ACK (SACK)**, replay rejection, and checkpoint export/resume.
- **Advanced Error Correction**: Systematic **Reed-Solomon GF(2⁸)** Cauchy erasure coding (`rsEncode` / `rsDecode`) plus XOR parity fallback.
- **AI Model Optimization & Registry**: Extensible adapters for `TinyImageGen` FP32 (`CDMC`), symmetric per-tensor **Int8 quantization (`CDQ8`)**, scale-preserving **XOR Delta / LoRA patches (`CDLT`)**, global magnitude pruning (30% / 50%), and screened artifact uploads (4 MB cap).
- **Security & Trust Architecture**: Standard built-in cryptography (**Ed25519** manifest signing, **X25519 + HKDF-SHA256 + AES-256-GCM** E2E encryption, constant-time **HMAC-SHA256** verification), 16 MiB decompression-bomb guard, executable-header blocking, and audit logs.
- **Multi-Transport & Hardware Bridge SDK**: Unified 10-transport matrix (honestly marked `active`, `simulated`, `requires_hardware`, or `experimental`) plus signed `cdmc-bridge-dispatch/v1` webhook envelopes for external SMS/LoRa/BLE/Satellite gateways.
- **Durable Persistence & Deployment Ready**: Atomic file-backed JSON state + binary artifact store, persistent `0600` Ed25519/X25519 keystore, optional Bearer token auth guard, rate limiting, SSE live updates, OpenAPI 3.1 spec, `Dockerfile`, `docker-compose.yml`, and GitHub Actions CI.
- **Cloud Dynasty Design System**: Celestial Sovereignty palette, 5-font typography stack, transparent Midnight Glass header, original emblem, interactive **Dynasty Brand** view, Light Realm contrast band, and reduced-motion accessibility.
- **Verified Automated Suite**: **35/35** real unit and integration tests covering protocols, FEC, cryptography, optimization, storage, keystore, bridges, and auth.

## 🛠️ Tech Stack

- **Runtime & Backend**: Node.js 22 (native TypeScript), Express 5, built-in `node:crypto`, `node:zlib`, `node:stream`
- **Frontend**: React 19, Vite 6, Tailwind CSS v4, Lucide Icons
- **Language**: TypeScript 5 (`strict` type-checking via `tsc --noEmit`)
- **Typography**: Cormorant Garamond, Instrument Serif, Manrope, Space Grotesk, IBM Plex Mono
- **API & Streaming**: REST (`/api/*`, `/api/v2/*`), Server-Sent Events (`/api/v2/events`), OpenAPI 3.1 (`/api/v2/openapi.json`)
- **Deployment & CI**: Docker (multi-stage non-root Node 22 Alpine), Docker Compose, GitHub Actions

## 📥 Installation

Prerequisites: **Node.js 22+** and **npm 10+**.

```bash
git clone https://github.com/Vedrathod21/Model-Courier.git
cd Model-Courier
npm install
cp .env.example .env
```

Optional Docker setup:

```bash
docker compose up -d --build
```

For full configuration options, see [INSTALLATION.md](./INSTALLATION.md) and [DEPLOYMENT.md](./DEPLOYMENT.md).

## 🚀 How to Use

Start the development server:

```bash
npm run dev
```

Open `http://localhost:3000`, then explore:

1. **Slow-Speed SMS & 10MB**: Run real packet-by-packet SMS/Fountain/Delta transfers with simulated loss, receiver inference, and the 10 MiB checkpoint benchmark.
2. **Registry & Optimizer**: Manage `TinyImageGen` FP32, Int8, and LoRA-Delta artifacts and compare the 10-transport matrix.
3. **Security & Recovery**: Sign with Ed25519, encrypt with X25519 + AES-256-GCM, test replay/tamper rejection, and inspect SACK/checkpoint resume.
4. **Optimize, RS & Devices**: Benchmark magnitude pruning, test Reed-Solomon GF(2⁸) erasure recovery, upload safe artifacts, inspect streaming framing, manage peers/bridges, and download JSON backups.
5. **Dynasty Brand**: Explore the Seven Pillars, Celestial Sovereignty palette, copyable CSS design tokens, Light Realm showcase, and manifesto.
6. **Tests (35)**: Run the full automated verification suite from the UI or CLI:

```bash
npm run lint
node --check server.ts
COURIER_STORAGE=memory node -e "import('./src/lib/protocolTests.ts').then(m => { const r = m.runProtocolTests(); console.log(r.passed + '/' + r.total + ' passed'); if (r.failed > 0) process.exit(1); })"
```

## 🏗️ Project Architecture

The project follows a modular architecture:

- **Input Layer**: React 19 UI tabs, REST/JSON API endpoints (`/api/*`, `/api/v2/*`), screened file uploads (4 MB cap), environment configuration (`.env`), and optional Bearer token guard (`httpHardening.ts`).
- **Processing Layer**: Model serialization & quantization (`tinyModel.ts`), magnitude pruning & benchmarking (`optimization.ts`), bounded-memory deflate framing (`streaming.ts`), and safety screening + cryptography (`security.ts`, `keystore.ts`).
- **Logic Layer**: Protocol v1 sequential framing (`protocol.ts`), LT Fountain peeling codec (`fountain.ts`), Protocol v2 SACK/replay/checkpoint engine (`protocolV2.ts`), systematic Reed-Solomon GF(2⁸) (`reedSolomon.ts`), smart transport optimizer (`transports.ts`), peer trust/relay manager (`devices.ts`), and hardware bridge SDK (`hardwareBridge.ts`).
- **Output Layer**: `<=160`-char SMS frames (`CD|`, `CF|`, `CD2|`), recovered `TinyImageGen` PNG inference, Ed25519-signed bridge envelopes, atomic JSON/artifact persistence (`storage.ts`), CSV/JSON analytics & audit exports, live SSE stream, and OpenAPI 3.1 schema.

## 💡 Why use this project?

- Proves and tests **last-mile offline AI distribution** with working math (not slides or mock demos).
- **Zero native ML/Python dependencies** — runs cleanly anywhere Node.js 22 runs.
- Built with **honest engineering boundaries**: physical radios (Bluetooth, BLE, Wi-Fi Direct, LoRa, Satellite) and carrier SMS gateways are clearly tagged as `requires_hardware`, `simulated`, or `experimental` until bridged.
- Ready to evolve into field deployments via clean pluggable interfaces (`StorageDriver`, `KeystoreProvider`, `TransportBridge`).

## ❓ Frequently Asked Questions (FAQ)

**What is this project?**  
Cloud Dynasty · Model Courier is an offline-first AI model distribution platform that compresses, secures, fragments, and verifies model weights for SMS-sized (`<=160`-char) and mesh transport links.

**Is this project free?**  
Yes. Prototype source code is openly shared for research, education, and offline-community empowerment.

**How can I install it?**  
Clone the repo, run `npm install`, copy `.env.example` to `.env`, and run `npm run dev` (or use `docker compose up -d --build`).

**Can developers contribute?**  
Yes! Check [CONTRIBUTING.md](./CONTRIBUTING.md) and open a Pull Request or Issue.

**Is it suitable for beginners?**  
Yes. Every protocol step can be inspected visually in the browser while clean modular TypeScript files make the underlying math easy to learn.

See [FAQ.md](./FAQ.md) for more answers.

## 🤝 Contributing

Contributions are welcome! Read [CONTRIBUTING.md](./CONTRIBUTING.md) for branch workflow, code conventions, and testing expectations.

## 🐛 Issues and Feedback

Found a bug or have a feature idea? Submit a report using [.github/ISSUE_TEMPLATE/bug_report.md](./.github/ISSUE_TEMPLATE/bug_report.md) on GitHub Issues.

## 🏷️ GitHub Profile & Repository Keywords

`offline-ai` · `model-courier` · `model-over-sms` · `edge-ai` · `lora` · `fountain-codes` · `reed-solomon` · `quantization` · `delta-compression` · `mesh-networking` · `store-and-forward` · `end-to-end-encryption` · `ed25519` · `aes-256-gcm` · `typescript` · `nodejs` · `react` · `cloud-dynasty`

## 📄 License

Released for research, learning, and offline-community empowerment under the **Cloud Dynasty** vision. Review repository terms before commercial redistribution.

## ⭐ Support

If this project helps you learn or build offline-first AI systems, please **star the repository**, share feedback, or explore more about the creator in [AUTHOR/ABOUT.md](./AUTHOR/ABOUT.md).

---

**CLOUD DYNASTY**  
*Beyond Boundaries. Beyond Time.*  
*The Future Has No Ceiling.*
