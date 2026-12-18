# Troubleshooting Guide — Cloud Dynasty · Model Courier

## Port 3000 already in use

Check whether another process is bound to `3000`, or set `PORT=3001` in your environment before starting.

## `ERR_MODULE_NOT_FOUND` when running `node server.ts`

Ensure you are running **Node.js 22+** and that internal TypeScript imports include explicit `.ts` extensions. Use `npm run dev` (`tsx server.ts`) during development.

## Reed-Solomon recovery fails with `need at least K shards`

A systematic `RS(k, p)` code can recover **at most `p` lost shards**. If `dropCount > p`, recovery is mathematically impossible and the API correctly returns HTTP `422`. Increase parity shards or reduce simulated packet drops.

## Delta patch is larger than the full model

When quantizing an updated model to Int8 (`CDQ8`) for XOR delta transfer, pass the base checkpoint's `fixedScales` (via `getModelInt8Scales(baseBuf)`) into `serializeModelInt8(updated, baseScales)`. Changing the global quantization scale shifts every byte in the tensor and destroys delta sparsity.

## Upload rejected by safety screening

`POST /api/v2/registry/upload` blocks payloads larger than `4 MB`, empty files, and executable headers (`ELF`, `PE`, `Mach-O`, shebang scripts). Upload a valid `CDMC`, `CDQ8`, or non-executable binary weight artifact.

## In-memory data reset after restart

Because no external database is configured, registered custom models, peer additions, relay queues, audit logs, and transfer analytics live in bounded in-memory maps and reset on process restart. Export JSON/CSV reports before restarting if you need to archive results.
