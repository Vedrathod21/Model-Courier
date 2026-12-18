/**
 * CLOUD DYNASTY · MODEL COURIER
 * OpenAPI 3.1 Specification Generator
 */

export function buildOpenApiSpec() {
  return {
    openapi: "3.1.0",
    info: {
      title: "Cloud Dynasty · Model Courier API",
      version: "2.0.0",
      description:
        "Offline-first AI model weights distribution API supporting v1 SMS packets (CD|), LT Fountain Codes (CF|), Protocol v2 (CD2|) with Ed25519 + X25519/AES-256-GCM + HMAC-SHA256, Reed-Solomon GF(2^8), pruning optimization, multi-transport estimation, and real-time SSE events.",
    },
    servers: [{ url: "/" }],
    paths: {
      "/api/health": { get: { summary: "Liveness health check" } },
      "/api/ready": { get: { summary: "Readiness probe (storage writable, keystore loaded)" } },
      "/api/demo-archive": { get: { summary: "Read imported demo_run snapshot" } },
      "/api/create": { post: { summary: "Create TinyImageGen model checkpoint" } },
      "/api/chunk": { post: { summary: "Compress & chunk payload into CD| SMS packets" } },
      "/api/reassemble": { post: { summary: "Reassemble & verify CD| SMS packets" } },
      "/api/demo": { post: { summary: "Run 6-step end-to-end SMS transfer demo" } },
      "/api/estimate": { post: { summary: "Estimate SMS count and transfer duration" } },
      "/api/tests": { post: { summary: "Run full automated test suite (35 tests)" } },
      "/api/mission/start": { post: { summary: "Start slow-speed SMS or LT Fountain mission" } },
      "/api/mission/tick": { post: { summary: "Advance slow-speed mission by batch of SMS frames" } },
      "/api/mission/infer": { post: { summary: "Run inference on recovered receiver phone model" } },
      "/api/mission/benchmark-10mb": {
        post: { summary: "Run real 10 MiB checkpoint quantization/delta/fountain benchmark" },
      },
      "/api/v2/registry": { get: { summary: "List model adapters and versioned models" } },
      "/api/v2/registry/create": { post: { summary: "Create & register TinyImageGen artifact" } },
      "/api/v2/registry/upload": {
        post: { summary: "Safely screen & upload external model artifact into registry (optional Bearer auth)" },
      },
      "/api/v2/registry/{id}": { delete: { summary: "Remove user-registered model (optional Bearer auth)" } },
      "/api/v2/transports": { get: { summary: "List 10-transport adapter capability matrix" } },
      "/api/v2/optimizer/recommend": {
        post: { summary: "Recommend optimal transport, compression profile, and FEC ratio" },
      },
      "/api/v2/optimize/benchmark": {
        post: { summary: "Run FP32 vs Int8 vs Magnitude Pruned (30%/50%) benchmark" },
      },
      "/api/v2/fec/reed-solomon": {
        post: { summary: "Encode, erase, and decode via systematic Reed-Solomon GF(2^8)" },
      },
      "/api/v2/streaming/encode": {
        post: { summary: "Run bounded-memory streaming deflate + SMS framing check" },
      },
      "/api/v2/security/status": {
        get: { summary: "Inspect persistent Ed25519/X25519 device identities & audit log" },
      },
      "/api/v2/security/package": {
        post: { summary: "Sign (Ed25519), encrypt (X25519+AES-256-GCM) & packetize (CD2|)" },
      },
      "/api/v2/security/verify-and-recover": {
        post: { summary: "Verify HMAC/Ed25519, block replay/tamper, test SACK & resume" },
      },
      "/api/v2/devices": {
        get: { summary: "List local peer identities, trust scores & store-and-forward queue" },
        post: { summary: "Register new peer device identity (optional Bearer auth)" },
      },
      "/api/v2/devices/relay": {
        post: { summary: "Queue a store-and-forward multi-hop model delivery (optional Bearer auth)" },
      },
      "/api/v2/bridges": {
        get: { summary: "List registered external hardware transport bridges (SMS/LoRa/BLE/Satellite)" },
        post: { summary: "Register external transport bridge endpoint (optional Bearer auth)" },
      },
      "/api/v2/bridges/{id}": {
        delete: { summary: "Remove registered hardware transport bridge (optional Bearer auth)" },
      },
      "/api/v2/bridges/envelope": {
        post: { summary: "Build Ed25519-signed cdmc-bridge-dispatch/v1 JSON envelope for external radios" },
      },
      "/api/v2/deployment/status": {
        get: { summary: "Runtime persistence, keystore, auth guard, and rate-limit status" },
      },
      "/api/v2/state/export": {
        get: { summary: "Export full JSON state backup snapshot (excludes private keys)" },
      },
      "/api/v2/system/resources": {
        get: { summary: "Live Node.js process memory, CPU, and uptime metrics" },
      },
      "/api/v2/analytics": { get: { summary: "Recorded transfer analytics summary" } },
      "/api/v2/analytics/export": { get: { summary: "Export analytics as JSON or CSV" } },
      "/api/v2/audit/export": { get: { summary: "Export security audit log as JSON or CSV" } },
      "/api/v2/events": { get: { summary: "Server-Sent Events (SSE) live update stream" } },
      "/api/v2/openapi.json": { get: { summary: "OpenAPI 3.1 machine-readable specification" } },
    },
  };
}
