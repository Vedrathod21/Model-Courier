import { useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Cpu,
  Download,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wifi,
  XCircle,
} from "lucide-react";

interface RegisteredModelMeta {
  id: string;
  name: string;
  version: string;
  adapterId: string;
  format: string;
  parentId: string | null;
  compressionProfile: string;
  architecture: string;
  params: number;
  rawBytes: number;
  compressedBytes: number;
  sha256: string;
  estimatedRamMb: number;
  estimatedSmsPackets: number;
  createdAt: string;
  locked?: boolean;
}

interface TransportInfo {
  id: string;
  name: string;
  category: string;
  status: "active" | "simulated" | "requires_hardware" | "experimental";
  maxFrameChars: number;
  effectiveThroughputBytesPerSec: number;
  expectedLossRate: number;
  costPerMbUsd: number;
  supportsBidirectionalAck: boolean;
  description: string;
  integrationNote: string;
}

interface OptimizerResult {
  inputBytes: number;
  estimatedLossRate: number;
  preferredTransport: {
    name: string;
    estimatedTimeLabel: string;
    packetCount: number;
    recommendedErrorCorrection: string;
    status: string;
  };
  smsFallback: {
    packetCount: number;
    estimatedTimeLabel: string;
    estimatedCostUsd: number;
  };
  recommendedCompressionProfile: string;
  recommendedRedundancyRatio: number;
  rationale: string[];
  allEstimates: Array<{
    transportId: string;
    name: string;
    status: string;
    packetCount: number;
    estimatedTimeLabel: string;
    estimatedCostUsd: number;
    recommendedErrorCorrection: string;
  }>;
}

interface SecurityStatus {
  senderDevice: { deviceId: string; signingFingerprint: string; kxFingerprint: string };
  receiverDevice: { deviceId: string; signingFingerprint: string; kxFingerprint: string };
  primitives: string[];
  auditLogs: Array<{
    id: string;
    timestamp: string;
    category: string;
    severity: "info" | "warn" | "error";
    action: string;
    detail: string;
  }>;
}

interface AnalyticsSummary {
  totalTransfers: number;
  successfulTransfers: number;
  failedTransfers: number;
  successRatePct: number;
  avgPacketLossPct: number;
  totalAuthOrCrcFailures: number;
  totalBytesOriginal: number;
  totalBytesTransferred: number;
  avgCompressionRatio: number;
  avgSpeedBytesPerSec: number;
  estimatedTotalCostUsd: number;
  history: Array<{
    id: string;
    timestamp: string;
    modelId: string;
    protocol: string;
    transport: string;
    bytesTransferred: number;
    packetsTotal: number;
    packetsLost: number;
    crcOrAuthFailures: number;
    recovered: boolean;
    durationMs: number;
  }>;
}

function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function statusBadge(status: string) {
  if (status === "active")
    return "border-emerald-500/40 bg-emerald-950/40 text-emerald-300";
  if (status === "simulated")
    return "border-[#315D91]/50 bg-[#315D91]/20 text-[#8AB4F8]";
  if (status === "requires_hardware")
    return "border-amber-500/40 bg-amber-950/30 text-amber-300";
  return "border-[#6550A0]/50 bg-[#6550A0]/20 text-[#C4B5FD]";
}

export function RegistryAndOptimizer() {
  const [models, setModels] = useState<RegisteredModelMeta[]>([]);
  const [transports, setTransports] = useState<TransportInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Create form
  const [newName, setNewName] = useState("TinyImageGen-Edge");
  const [newVersion, setNewVersion] = useState("2.0.0");
  const [newLatent, setNewLatent] = useState(8);
  const [newHidden, setNewHidden] = useState(16);
  const [newInt8, setNewInt8] = useState(true);
  const [previewPng, setPreviewPng] = useState<{ id: string; url: string } | null>(null);

  // Optimizer state
  const [optBytesKb, setOptBytesKb] = useState(25);
  const [optLoss, setOptLoss] = useState(0.15);
  const [optHasBase, setOptHasBase] = useState(true);
  const [optResult, setOptResult] = useState<OptimizerResult | null>(null);

  async function refresh() {
    const [regRes, txRes] = await Promise.all([
      fetch("/api/v2/registry"),
      fetch("/api/v2/transports"),
    ]);
    const regData = await regRes.json();
    const txData = await txRes.json();
    setModels(regData.models || []);
    setTransports(txData.transports || []);
  }

  useEffect(() => {
    refresh().catch(() => {});
  }, []);

  async function handleCreateModel() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v2/registry/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName,
          version: newVersion,
          latentDim: newLatent,
          hidden: newHidden,
          imgSize: 32,
          quantizeInt8: newInt8,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Create failed");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Create failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/v2/registry/${id}`, { method: "DELETE" });
    if (res.ok) await refresh();
  }

  async function handlePreview(id: string) {
    const res = await fetch(`/api/v2/registry/${id}/preview?seed=42`);
    if (res.ok) {
      const d = await res.json();
      setPreviewPng({ id, url: d.pngDataUrl });
    }
  }

  async function handleOptimize() {
    setError(null);
    const res = await fetch("/api/v2/optimizer/recommend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        payloadBytes: optBytesKb * 1024,
        expectedLossRate: optLoss,
        hasBaseCheckpointOnReceiver: optHasBase,
        offlineOnly: true,
      }),
    });
    const data = await res.json();
    if (!res.ok) setError(data.error || "Optimization failed");
    else setOptResult(data);
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="flex items-center gap-2 rounded border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-200">
          <XCircle className="h-4 w-4 text-red-400" />
          {error}
        </div>
      )}

      {/* Model Registry */}
      <section className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/85 p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.2em] text-[#C8A96B] uppercase">
              <Cpu className="h-3.5 w-3.5" />
              Versioned Model Registry
            </div>
            <h2 className="mt-1 text-2xl font-medium text-[#D9E0E8]">
              Catalog, Formats &amp; Compression Lineage
            </h2>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Model name"
              className="rounded border border-[#D9E0E8]/15 bg-[#030509] px-2.5 py-1.5 text-xs"
            />
            <input
              value={newVersion}
              onChange={(e) => setNewVersion(e.target.value)}
              placeholder="v1.0.0"
              className="w-20 rounded border border-[#D9E0E8]/15 bg-[#030509] px-2.5 py-1.5 font-mono text-xs"
            />
            <label className="flex items-center gap-1.5 pb-1.5 text-xs text-[#D9E0E8]/75">
              <input
                type="checkbox"
                checked={newInt8}
                onChange={(e) => setNewInt8(e.target.checked)}
                className="accent-[#C8A96B]"
              />
              Int8
            </label>
            <button
              onClick={handleCreateModel}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded bg-[#C8A96B] px-3 py-1.5 text-xs font-semibold text-[#030509] hover:bg-[#d6ba80]"
            >
              <Plus className="h-3.5 w-3.5" />
              Register
            </button>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto rounded border border-[#D9E0E8]/10 bg-[#030509]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#D9E0E8]/10 font-mono text-[10px] text-[#D9E0E8]/55 uppercase">
              <tr>
                <th className="px-4 py-2.5">Model / Version</th>
                <th className="px-4 py-2.5">Format</th>
                <th className="px-4 py-2.5">Raw → Compressed</th>
                <th className="px-4 py-2.5">CD2 SMS Est.</th>
                <th className="px-4 py-2.5">SHA-256</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9E0E8]/6">
              {models.map((m) => (
                <tr key={m.id}>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-[#D9E0E8]">
                      {m.name} <span className="font-mono text-[#C8A96B]">v{m.version}</span>
                    </div>
                    <div className="font-mono text-[10px] text-[#D9E0E8]/50">
                      {m.architecture} · {m.params.toLocaleString()} params
                    </div>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[#8AB4F8]">{m.format}</td>
                  <td className="px-4 py-2.5 font-mono">
                    {fmtBytes(m.rawBytes)} →{" "}
                    <span className="text-emerald-400">{fmtBytes(m.compressedBytes)}</span>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[#C8A96B]">
                    {m.estimatedSmsPackets.toLocaleString()} SMS
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[10px] text-[#D9E0E8]/55">
                    {m.sha256.slice(0, 14)}…
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex gap-1.5">
                      {(m.format === "CDMC" || m.format === "CDQ8") && (
                        <button
                          onClick={() => handlePreview(m.id)}
                          className="rounded border border-[#315D91]/50 px-2 py-1 text-[10px] text-[#8AB4F8] hover:border-[#C8A96B]"
                        >
                          Infer
                        </button>
                      )}
                      {!m.locked && (
                        <button
                          onClick={() => handleDelete(m.id)}
                          className="rounded border border-red-500/30 p-1 text-red-400 hover:bg-red-950/30"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {previewPng && (
          <div className="mt-4 flex items-center gap-3 rounded border border-[#C8A96B]/30 bg-[#030509] p-3">
            <img
              src={previewPng.url}
              alt="Registry inference preview"
              className="pixelated h-16 w-16 rounded border border-[#D9E0E8]/15"
            />
            <div className="font-mono text-xs text-[#D9E0E8]/75">
              Offline inference executed directly from registry artifact{" "}
              <span className="text-[#C8A96B]">{previewPng.id}</span> (seed=42).
            </div>
          </div>
        )}
      </section>

      {/* Smart Transfer Optimizer */}
      <section className="rounded-lg border border-[#315D91]/35 bg-[#080F1D]/85 p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.2em] text-[#8AB4F8] uppercase">
              <Sparkles className="h-3.5 w-3.5" />
              Smart Transfer Optimizer
            </div>
            <h2 className="mt-1 text-2xl font-medium text-[#D9E0E8]">
              10-Transport Recommendation Engine
            </h2>
          </div>
          <button
            onClick={handleOptimize}
            className="inline-flex items-center gap-2 rounded bg-[#C8A96B] px-4 py-2 text-xs font-semibold text-[#030509] hover:bg-[#d6ba80]"
          >
            <Activity className="h-3.5 w-3.5" />
            Recommend Plan
          </button>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <label className="block">
            <span className="text-[11px] text-[#D9E0E8]/65">Payload Size (KB)</span>
            <input
              type="number"
              min={1}
              value={optBytesKb}
              onChange={(e) => setOptBytesKb(Number(e.target.value))}
              className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] px-3 py-1.5 font-mono text-xs"
            />
          </label>
          <label className="block">
            <span className="text-[11px] text-[#D9E0E8]/65">
              Expected Loss ({Math.round(optLoss * 100)}%)
            </span>
            <input
              type="range"
              min={0}
              max={0.45}
              step={0.05}
              value={optLoss}
              onChange={(e) => setOptLoss(Number(e.target.value))}
              className="mt-2.5 w-full accent-[#C8A96B]"
            />
          </label>
          <label className="flex items-center gap-2 pt-5 text-xs text-[#D9E0E8]/80">
            <input
              type="checkbox"
              checked={optHasBase}
              onChange={(e) => setOptHasBase(e.target.checked)}
              className="accent-[#C8A96B]"
            />
            Receiver already has base checkpoint (delta mode)
          </label>
        </div>

        {optResult && (
          <div className="mt-5 space-y-4">
            <div className="grid gap-3 md:grid-cols-3">
              <div className="rounded border border-[#C8A96B]/40 bg-[#C8A96B]/10 p-3.5">
                <div className="font-mono text-[10px] text-[#C8A96B]">RECOMMENDED TRANSPORT</div>
                <div className="mt-1 text-sm font-semibold text-[#D9E0E8]">
                  {optResult.preferredTransport.name}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-[#D9E0E8]/70">
                  {optResult.preferredTransport.estimatedTimeLabel} · EC:{" "}
                  {optResult.preferredTransport.recommendedErrorCorrection}
                </div>
              </div>
              <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3.5">
                <div className="font-mono text-[10px] text-[#D9E0E8]/50">COMPRESSION &amp; FEC</div>
                <div className="mt-1 font-mono text-sm text-[#8AB4F8]">
                  {optResult.recommendedCompressionProfile}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-[#D9E0E8]/60">
                  Redundancy: {optResult.recommendedRedundancyRatio.toFixed(2)}×
                </div>
              </div>
              <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3.5">
                <div className="font-mono text-[10px] text-[#D9E0E8]/50">SMS FALLBACK</div>
                <div className="mt-1 font-mono text-sm text-[#D9E0E8]">
                  {optResult.smsFallback.packetCount.toLocaleString()} SMS
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-[#D9E0E8]/60">
                  {optResult.smsFallback.estimatedTimeLabel} · est. $
                  {optResult.smsFallback.estimatedCostUsd.toFixed(2)}
                </div>
              </div>
            </div>
            <ul className="space-y-1 text-xs text-[#D9E0E8]/75">
              {optResult.rationale.map((r, i) => (
                <li key={i}>• {r}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Honest Transport Capability Matrix */}
      <section className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/80 p-5">
        <div className="mb-3 flex items-center gap-2">
          <Wifi className="h-4 w-4 text-[#C8A96B]" />
          <h3 className="text-xl font-medium text-[#D9E0E8]">
            Multi-Transport Adapter Matrix ({transports.length} Adapters)
          </h3>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {transports.map((t) => (
            <div key={t.id} className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-[#D9E0E8]">{t.name}</div>
                  <div className="mt-0.5 font-mono text-[10px] text-[#D9E0E8]/50">
                    MTU {t.maxFrameChars}c · {fmtBytes(t.effectiveThroughputBytesPerSec)}/s ·{" "}
                    {t.supportsBidirectionalAck ? "Bi-dir ACK" : "One-way"}
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded border px-2 py-0.5 font-mono text-[9px] uppercase ${statusBadge(t.status)}`}
                >
                  {t.status.replace("_", " ")}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] text-[#D9E0E8]/65">{t.integrationNote}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function SecurityCenter() {
  const [status, setStatus] = useState<SecurityStatus | null>(null);
  const [models, setModels] = useState<RegisteredModelMeta[]>([]);
  const [modelId, setModelId] = useState("mdl_tiny_int8_v1_1");
  const [encrypt, setEncrypt] = useState(true);
  const [injectTamper, setInjectTamper] = useState(true);
  const [injectReplay, setInjectReplay] = useState(true);
  const [pkgResult, setPkgResult] = useState<{
    packageId: string;
    transferId: string;
    totalPackets: number;
    compressedSize: number;
    encrypted: boolean;
    signedManifest: { signerFingerprint: string; algorithm: string };
    packetPreview: Array<{ seq: number; total: number; length: number; rawFrame: string }>;
  } | null>(null);
  const [verifyResult, setVerifyResult] = useState<{
    manifestSignatureValid: boolean;
    acceptedFirstPass: number;
    authRejected: number;
    replayRejected: number;
    duplicates: number;
    decrypted: boolean;
    recovered: boolean;
    sha256: string;
    recoveredPngDataUrl: string | null;
    sackBeforeResume: {
      receivedCount: number;
      total: number;
      missingRanges: Array<[number, number]>;
    };
    sackAfterResume: { receivedCount: number; total: number; complete: boolean };
    checkpointSummary: { sizeBytes: number; receivedPackets: number; total: number };
    safetyReport: { safe: boolean; detectedFormat: string } | null;
  } | null>(null);
  const [loading, setLoading] = useState(false);

  async function loadStatus() {
    const [secRes, regRes] = await Promise.all([
      fetch("/api/v2/security/status"),
      fetch("/api/v2/registry"),
    ]);
    setStatus(await secRes.json());
    const reg = await regRes.json();
    setModels(reg.models || []);
  }

  useEffect(() => {
    loadStatus().catch(() => {});
  }, []);

  async function handlePackageAndVerify() {
    setLoading(true);
    setVerifyResult(null);
    try {
      const pRes = await fetch("/api/v2/security/package", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelId, encrypt, maxFrameChars: 160 }),
      });
      const pkg = await pRes.json();
      if (!pRes.ok) throw new Error(pkg.error || "Packaging failed");
      setPkgResult(pkg);

      const vRes = await fetch("/api/v2/security/verify-and-recover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          packageId: pkg.packageId,
          injectTamper,
          injectReplay,
          shuffleOutOfOrder: true,
          dropFirstPassCount: 2,
          resumeMissing: true,
        }),
      });
      setVerifyResult(await vRes.json());
      await loadStatus();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/85 p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.2em] text-[#C8A96B] uppercase">
              <ShieldCheck className="h-3.5 w-3.5" />
              Security &amp; Recovery Center (Protocol v2)
            </div>
            <h2 className="mt-1 text-2xl font-medium text-[#D9E0E8]">
              Ed25519 · X25519/AES-256-GCM · HMAC · SACK Resume
            </h2>
          </div>
          <button
            onClick={handlePackageAndVerify}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded bg-[#C8A96B] px-4 py-2 text-xs font-semibold text-[#030509] hover:bg-[#d6ba80] disabled:opacity-50"
          >
            {loading ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Lock className="h-3.5 w-3.5" />
            )}
            Sign, Encrypt &amp; Verify Recovery
          </button>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-4">
          <label className="block sm:col-span-2">
            <span className="text-[11px] text-[#D9E0E8]/65">Registry Model</span>
            <select
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] px-2.5 py-1.5 text-xs"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} v{m.version} ({m.format}, {fmtBytes(m.compressedBytes)})
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 pt-5 text-xs text-[#D9E0E8]/80">
            <input
              type="checkbox"
              checked={encrypt}
              onChange={(e) => setEncrypt(e.target.checked)}
              className="accent-[#C8A96B]"
            />
            AES-256-GCM Encrypt
          </label>
          <div className="flex flex-col gap-1 pt-2 text-[11px] text-[#D9E0E8]/75">
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={injectTamper}
                onChange={(e) => setInjectTamper(e.target.checked)}
                className="accent-[#C8A96B]"
              />
              Inject Tampered Packet
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={injectReplay}
                onChange={(e) => setInjectReplay(e.target.checked)}
                className="accent-[#C8A96B]"
              />
              Inject Replay Attack
            </label>
          </div>
        </div>

        {status && (
          <div className="mt-5 grid gap-3 font-mono text-[11px] sm:grid-cols-2">
            <div className="rounded border border-[#315D91]/35 bg-[#030509] p-3">
              <div className="flex items-center gap-1.5 text-[#8AB4F8]">
                <KeyRound className="h-3.5 w-3.5" />
                SENDER ({status.senderDevice.deviceId})
              </div>
              <div className="mt-1 text-[#D9E0E8]/65">
                Ed25519: {status.senderDevice.signingFingerprint}
              </div>
            </div>
            <div className="rounded border border-[#6550A0]/35 bg-[#030509] p-3">
              <div className="flex items-center gap-1.5 text-[#C4B5FD]">
                <KeyRound className="h-3.5 w-3.5" />
                RECEIVER ({status.receiverDevice.deviceId})
              </div>
              <div className="mt-1 text-[#D9E0E8]/65">
                X25519: {status.receiverDevice.kxFingerprint}
              </div>
            </div>
          </div>
        )}
      </section>

      {pkgResult && verifyResult && (
        <section className="space-y-4 rounded-lg border border-emerald-500/35 bg-[#080F1D]/85 p-5">
          <div className="flex items-center gap-2 text-emerald-400">
            <CheckCircle2 className="h-5 w-5" />
            <h3 className="text-xl font-medium text-[#D9E0E8]">
              Verified Recovery Report ({pkgResult.transferId})
            </h3>
          </div>

          <div className="grid grid-cols-2 gap-3 font-mono text-xs sm:grid-cols-4">
            <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
              <div className="text-[10px] text-[#D9E0E8]/50">ED25519 MANIFEST</div>
              <div className="mt-1 text-emerald-400">
                {verifyResult.manifestSignatureValid ? "VALID" : "INVALID"}
              </div>
            </div>
            <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
              <div className="text-[10px] text-[#D9E0E8]/50">TAMPER BLOCKED</div>
              <div className="mt-1 text-red-400">{verifyResult.authRejected} rejected</div>
            </div>
            <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
              <div className="text-[10px] text-[#D9E0E8]/50">REPLAY BLOCKED</div>
              <div className="mt-1 text-amber-400">{verifyResult.replayRejected} rejected</div>
            </div>
            <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
              <div className="text-[10px] text-[#D9E0E8]/50">AES-256-GCM</div>
              <div className="mt-1 text-[#C8A96B]">
                {verifyResult.decrypted ? "DECRYPTED" : "PLAINTEXT"}
              </div>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3.5 font-mono text-[11px]">
              <div className="text-[#8AB4F8]">SELECTIVE ACK &amp; RESUME</div>
              <div className="mt-1.5 text-[#D9E0E8]/75">
                Pass 1: {verifyResult.sackBeforeResume.receivedCount} /{" "}
                {verifyResult.sackBeforeResume.total} received (missing ranges:{" "}
                {JSON.stringify(verifyResult.sackBeforeResume.missingRanges)})
              </div>
              <div className="mt-1 text-[#D9E0E8]/75">
                Checkpoint saved: {fmtBytes(verifyResult.checkpointSummary.sizeBytes)}
              </div>
              <div className="mt-1 text-emerald-400">
                After Resume: {verifyResult.sackAfterResume.receivedCount} /{" "}
                {verifyResult.sackAfterResume.total} (complete)
              </div>
              {verifyResult.safetyReport && (
                <div className="mt-1 text-[#C8A96B]">
                  Safety Screen: {verifyResult.safetyReport.detectedFormat} (
                  {verifyResult.safetyReport.safe ? "SAFE" : "BLOCKED"})
                </div>
              )}
            </div>

            {verifyResult.recoveredPngDataUrl && (
              <div className="flex items-center gap-3 rounded border border-[#C8A96B]/30 bg-[#030509] p-3.5">
                <img
                  src={verifyResult.recoveredPngDataUrl}
                  alt="Recovered encrypted model output"
                  className="pixelated h-20 w-20 rounded border border-[#C8A96B]/40"
                />
                <div className="font-mono text-[11px] text-[#D9E0E8]/75">
                  <div className="text-emerald-400">Inference executed after decrypt + verify</div>
                  <div className="mt-1 break-all text-[10px] text-[#D9E0E8]/50">
                    SHA-256: {verifyResult.sha256.slice(0, 28)}…
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-1 font-mono text-[10px]">
            <div className="text-[#D9E0E8]/55">SAMPLE PROTOCOL v2 FRAMES (CD2|...)</div>
            {pkgResult.packetPreview.slice(0, 4).map((p) => (
              <div key={p.seq} className="truncate rounded bg-[#030509] px-2.5 py-1.5 text-[#D9E0E8]/80">
                {p.rawFrame}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export function AnalyticsAndAudit() {
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [auditLogs, setAuditLogs] = useState<SecurityStatus["auditLogs"]>([]);

  async function refresh() {
    const [aRes, sRes] = await Promise.all([
      fetch("/api/v2/analytics"),
      fetch("/api/v2/security/status"),
    ]);
    setAnalytics(await aRes.json());
    const sec = await sRes.json();
    setAuditLogs(sec.auditLogs || []);
  }

  useEffect(() => {
    refresh().catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/85 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.2em] text-[#C8A96B] uppercase">
              <BarChart3 className="h-3.5 w-3.5" />
              Transfer Analytics &amp; Security Audit
            </div>
            <h2 className="mt-1 text-2xl font-medium text-[#D9E0E8]">
              Recorded Transfers &amp; Exports
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={refresh}
              className="inline-flex items-center gap-1.5 rounded border border-[#D9E0E8]/20 bg-[#030509] px-3 py-1.5 text-xs"
            >
              <RefreshCw className="h-3 w-3" />
              Refresh
            </button>
            <a
              href="/api/v2/analytics/export?format=csv"
              className="inline-flex items-center gap-1.5 rounded border border-[#315D91]/60 bg-[#315D91]/20 px-3 py-1.5 text-xs"
            >
              <Download className="h-3 w-3" />
              Analytics CSV
            </a>
            <a
              href="/api/v2/analytics/export?format=json"
              className="inline-flex items-center gap-1.5 rounded border border-[#315D91]/60 bg-[#315D91]/20 px-3 py-1.5 text-xs"
            >
              <Download className="h-3 w-3" />
              Analytics JSON
            </a>
            <a
              href="/api/v2/audit/export?format=csv"
              className="inline-flex items-center gap-1.5 rounded border border-[#C8A96B]/60 bg-[#C8A96B]/15 px-3 py-1.5 text-xs text-[#C8A96B]"
            >
              <Download className="h-3 w-3" />
              Audit CSV
            </a>
          </div>
        </div>

        {analytics && (
          <div className="mt-5 grid grid-cols-2 gap-3 font-mono text-xs sm:grid-cols-4">
            <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
              <div className="text-[10px] text-[#D9E0E8]/50">TOTAL TRANSFERS</div>
              <div className="mt-1 text-lg text-[#D9E0E8]">{analytics.totalTransfers}</div>
            </div>
            <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
              <div className="text-[10px] text-[#D9E0E8]/50">SUCCESS RATE</div>
              <div className="mt-1 text-lg text-emerald-400">{analytics.successRatePct}%</div>
            </div>
            <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
              <div className="text-[10px] text-[#D9E0E8]/50">AUTH / CRC REJECTS</div>
              <div className="mt-1 text-lg text-amber-400">{analytics.totalAuthOrCrcFailures}</div>
            </div>
            <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
              <div className="text-[10px] text-[#D9E0E8]/50">BYTES TRANSFERRED</div>
              <div className="mt-1 text-lg text-[#C8A96B]">
                {fmtBytes(analytics.totalBytesTransferred)}
              </div>
            </div>
          </div>
        )}

        <div className="mt-6">
          <h3 className="mb-2 text-sm font-medium text-[#D9E0E8]">Security &amp; System Audit Log</h3>
          <div className="max-h-72 space-y-1.5 overflow-y-auto rounded border border-[#D9E0E8]/10 bg-[#030509] p-3 font-mono text-[11px]">
            {auditLogs.length === 0 ? (
              <div className="py-4 text-center text-[#D9E0E8]/45">No audit events recorded yet.</div>
            ) : (
              auditLogs.map((e) => (
                <div
                  key={e.id}
                  className="flex flex-col justify-between gap-1 border-b border-[#D9E0E8]/6 pb-1.5 last:border-b-0 sm:flex-row"
                >
                  <span>
                    <span
                      className={`mr-2 uppercase ${
                        e.severity === "error"
                          ? "text-red-400"
                          : e.severity === "warn"
                            ? "text-amber-400"
                            : "text-emerald-400"
                      }`}
                    >
                      [{e.action}]
                    </span>
                    <span className="text-[#D9E0E8]/80">{e.detail}</span>
                  </span>
                  <span className="shrink-0 text-[10px] text-[#D9E0E8]/45">
                    {e.timestamp.slice(11, 19)}Z
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
