# Contributing Guidelines

Thank you for your interest in contributing to **Cloud Dynasty · Model Courier**!

## How to Contribute

1. Fork the repository.
2. Clone your fork.
3. Create a new branch (`git checkout -b feat/your-feature-name`).
4. Make your changes.
5. Test your changes:
   ```bash
   npm run lint
   node --check server.ts
   COURIER_STORAGE=memory node -e "import('./src/lib/protocolTests.ts').then(m => { const r = m.runProtocolTests(); console.log(r); if (r.failed > 0) process.exit(1); })"
   npm run build
   ```
6. Commit your changes with a clear message.
7. Open a Pull Request describing what changed and why.

## Code Guidelines

- Write clean and readable TypeScript code compatible with Node.js 22 native type-stripping (explicit `.ts` import extensions, `import type` for type-only imports).
- Follow existing coding conventions and the **Cloud Dynasty Architecture** design tokens for UI updates.
- Never hardcode secrets, private keys, or API tokens; use environment variables.
- Never describe simulated or hardware-gated transports (Bluetooth, BLE, Wi-Fi Direct, LoRa, Satellite) as live physical radios unless bridged to real hardware.
- Add comments where logic is non-obvious (e.g., GF(2⁸) math, quantization scaling, replay windows).
- Update documentation (`README.md`, `API_REFERENCE.md`, `CHANGELOG.md`) when adding or changing behavior.
- Test before submitting changes.

## Reporting Issues

Use GitHub Issues to report bugs (with `.github/ISSUE_TEMPLATE/bug_report.md`) or suggest features.

Thank you for helping improve this project!
