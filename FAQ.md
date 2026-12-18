# Frequently Asked Questions (FAQ)

## General Questions

### What is Cloud Dynasty · Model Courier?
**Cloud Dynasty · Model Courier** is an offline-first AI model weights distribution platform that compresses, encrypts, signs, splits into `<=160`-character SMS packets, transmits over lossy links, verifies integrity, and runs inference on the recovered weights.

### Why was this project created?
Billions of people live with limited or zero broadband internet, yet basic SMS and local radio/mesh networks remain accessible. This project explores and proves how compressed, error-corrected AI models can travel across constrained channels for last-mile AI access.

### Who can use this project?
Developers, AI/ML researchers, distributed systems learners, cybersecurity enthusiasts, offline-community builders, and open-source contributors experimenting with edge AI, fountain codes, Reed-Solomon erasure coding, or mesh transport protocols.

---

## Installation Questions

### How do I install this project?
Clone the repository, install dependencies with `npm install`, copy `.env.example` to `.env`, and run `npm run dev`. You can also deploy with Docker using `docker compose up -d --build`. See [INSTALLATION.md](./INSTALLATION.md) for details.

### What are the requirements?
- **Node.js 22.x** (supports native TypeScript execution for `server.ts`)
- **npm 10+**
- No Python runtime, GPU, PyTorch installation, or external database is required to run locally.

---

## Technical Questions

### Which technologies are used?
- **Backend**: Node.js 22, Express 5, built-in `node:crypto`, `node:zlib`, `node:stream`
- **Frontend**: React 19, Vite 6, Tailwind CSS v4, TypeScript 5
- **Error Correction**: LT Fountain Codes (`CF|`), Systematic Reed-Solomon GF(2⁸), XOR parity
- **Security**: Ed25519 signing, X25519 + HKDF-SHA256 + AES-256-GCM encryption, HMAC-SHA256 packet authentication, replay protection, and payload safety screening
- **Persistence & Ops**: Atomic file-backed JSON + binary artifact store, persistent `0600` keystore, optional Bearer token auth, rate limiting, SSE, OpenAPI 3.1, Docker, and GitHub Actions CI

### Can I modify the source code?
Yes. The codebase is modular TypeScript so you can add new model adapters, swap the `StorageDriver` (e.g., PostgreSQL or Firestore), connect new `KeystoreProvider` backends, or plug in real Android SMS / LoRa / BLE radio bridges.

### Does it support APIs?
Yes. All core and v2 features expose versioned REST APIs under `/api/*` and `/api/v2/*`, live updates via Server-Sent Events (`/api/v2/events`), and a machine-readable **OpenAPI 3.1** specification at `/api/v2/openapi.json`. See [API_REFERENCE.md](./API_REFERENCE.md).

---

## Contribution Questions

### How can I contribute?
Read [CONTRIBUTING.md](./CONTRIBUTING.md), fork the repository, create a feature branch, run `npm run lint` and the 35-test suite, and submit a Pull Request.

### How can I report bugs?
Open a GitHub Issue using the template at [.github/ISSUE_TEMPLATE/bug_report.md](./.github/ISSUE_TEMPLATE/bug_report.md) with clear reproduction steps, environment details, and error logs.

---

## Support

- **Repository**: [github.com/Vedrathod21/Model-Courier](https://github.com/Vedrathod21/Model-Courier)
- **Author & Contact**: See [AUTHOR/ABOUT.md](./AUTHOR/ABOUT.md) or email `vedrathod2003@gmail.com`.
- **Troubleshooting**: Check [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) and [SECURITY.md](./SECURITY.md).
