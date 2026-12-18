import { type ChangeEvent, useEffect, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Cpu,
  HardDrive,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Upload,
  Waves,
  XCircle,
} from "lucide-react";
import DeploymentPanel from "./DeploymentPanel.tsx";

interface OptimizationProfile {
  id: string;
  label: string;
  format: string;
  sparsityPct: number;
  rawBytes: number;
  compressedBytes: number;
  smsCount: number;
  inferenceMs: number;
  mseVsBaseline: number;
  psnrDb: number | null;
  ramEstimateMb: number;
  recommendation: string;
}

interface RsResult {
  success: boolean;
  dataShards?: number;
  parityShards?: number;
  totalShards?: number;
  shardSize?: number;
  droppedCount?: number;
  survivingCount?: number;
  repairedIndices?: number[];
  usedParityCount?: number;
  exactMatch?: boolean;
  recoveredPreview?: string;
  error?: string;
}

interface PeerDevice {
  id: string;
  name: string;
  role: string;
  signingFingerprint: string;
  preferredTransport: string;
  trustScore: number;
  verifiedTransfers: number;
  failedTransfers: number;
  status: string;
}

interface RelayItem {
  id: string;
  modelId: string;
  fromPeerId: string;
  toPeerId: string;
  routeHops: string[];
  transport: string;
  priority: string;
  state: string;
}

interface SystemResources {
  nodeVersion: string;
  platform: string;
  arch: string;
  uptimeSec: number;
  rssMb: number;
  heapUsedMb: number;
  heapTotalMb: number;
  cpuCount: number;
  loadAvg1m: number;
}

interface StreamResult {
  originalBytes: number;
  compressedBytes: number;
  sha256: string;
  chunkCount: number;
  maxChunkChars: number;
  peakPendingChars: number;
  sampleFrames: string[];
}

function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function AdvancedLab() {
  // Optimization benchmark
  const [optData, setOptData] = useState<{
    architecture: string;
    params: number;
    profiles: OptimizationProfile[];
    summary: string;
  } | null>(null);
  const [optLoading, setOptLoading] = useState(false);

  // Reed-Solomon GF(2^8) lab
  const [rsText, setRsText] = useState(
    "Cloud Dynasty Model Weights — systematic Reed-Solomon GF(2^8) erasure protection."
  );
  const [rsDataShards, setRsDataShards] = useState(8);
  const [rsParityShards, setRsParityShards] = useState(4);
  const [rsDropCount, setRsDropCount] = useState(4);
  const [rsResult, setRsResult] = useState<RsResult | null>(null);

  // Model Upload
  const [uploadName, setUploadName] = useState("Custom-LoRA-Adapter");
  const [uploadVersion, setUploadVersion] = useState("1.0.0");
  const [uploadStatus, setUploadStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  // Streaming encoder
  const [streamKb, setStreamKb] = useState(256);
  const [streamResult, setStreamResult] = useState<StreamResult | null>(null);

  // Devices & Relay Queue
  const [peers, setPeers] = useState<PeerDevice[]>([]);
  const [relayQueue, setRelayQueue] = useState<RelayItem[]>([]);
  const [peerName, setPeerName] = useState("Clinic Relay Node");
  const [peerRole, setPeerRole] = useState<"relay" | "receiver" | "sender">("relay");
  const [peerTransport, setPeerTransport] = useState("lora-mesh");

  // Live System Resources + SSE
  const [resources, setResources] = useState<SystemResources | null>(null);
  const [sseInfo, setSseInfo] = useState<string>("Connecting...");

  async function refreshDevicesAndSystem() {
    const [dRes, sRes] = await Promise.all([
      fetch("/api/v2/devices"),
      fetch("/api/v2/system/resources"),
    ]);
    const dData = await dRes.json();
    setPeers(dData.peers || []);
    setRelayQueue(dData.relayQueue || []);
    setResources(await sRes.json());
  }

  useEffect(() => {
    refreshDevicesAndSystem().catch(() => {});
    const es = new EventSource("/api/v2/events");
    es.addEventListener("snapshot", (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data);
        setSseInfo(
          `SSE live · ${parsed.analytics.totalTransfers} transfers (${parsed.analytics.successRatePct}% ok)`
        );
      } catch {
        setSseInfo("SSE connected");
      }
    });
    es.onerror = () => setSseInfo("SSE reconnecting...");
    return () => es.close();
  }, []);

  async function runOptimization() {
    setOptLoading(true);
    try {
      const res = await fetch("/api/v2/optimize/benchmark", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ latentDim: 8, hidden: 16, imgSize: 32 }),
      });
      setOptData(await res.json());
    } finally {
      setOptLoading(false);
    }
  }

  async function runReedSolomon() {
    const res = await fetch("/api/v2/fec/reed-solomon", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        payloadText: rsText,
        dataShards: rsDataShards,
        parityShards: rsParityShards,
        dropCount: rsDropCount,
      }),
    });
    setRsResult(await res.json());
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadStatus(null);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const bytes = new Uint8Array(reader.result as ArrayBuffer);
        let binary = "";
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        const fileBase64 = btoa(binary);
        const res = await fetch("/api/v2/registry/upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: uploadName || file.name,
            version: uploadVersion,
            fileBase64,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Upload rejected");
        setUploadStatus({
          ok: true,
          msg: `Registered ${data.name} v${data.version} (${data.format}, ${fmtBytes(data.rawBytes)} -> ${fmtBytes(data.compressedBytes)} compressed, ${data.estimatedSmsPackets} SMS est.)`,
        });
      } catch (err) {
        setUploadStatus({
          ok: false,
          msg: err instanceof Error ? err.message : "Upload failed",
        });
      }
    };
    reader.readAsArrayBuffer(file);
  }

  async function runStreamTest() {
    const res = await fetch("/api/v2/streaming/encode", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sizeKb: streamKb }),
    });
    setStreamResult(await res.json());
  }

  async function handleAddPeer() {
    const res = await fetch("/api/v2/devices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: peerName, role: peerRole, preferredTransport: peerTransport }),
    });
    if (res.ok) await refreshDevicesAndSystem();
  }

  async function handleQueueRelay() {
    const res = await fetch("/api/v2/devices/relay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        modelId: "mdl_tiny_lora_v1_2",
        transport: peerTransport,
        priority: "high",
      }),
    });
    if (res.ok) await refreshDevicesAndSystem();
  }

  return (
    <div className="space-y-6">
      {/* Top Row: Optimization Center */}
      <section className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/85 p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.2em] text-[#C8A96B] uppercase">
              <Sparkles className="h-3.5 w-3.5" />
              AI Model Optimization Center
            </div>
            <h2 className="mt-1 text-2xl font-medium text-[#D9E0E8]">
              FP32 vs Int8 vs Magnitude Pruning Benchmark
            </h2>
          </div>
          <button
            onClick={runOptimization}
            disabled={optLoading}
            className="inline-flex items-center gap-2 rounded bg-[#C8A96B] px-4 py-2 text-xs font-semibold text-[#030509] hover:bg-[#d6ba80] disabled:opacity-50"
          >
            {optLoading ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Cpu className="h-3.5 w-3.5" />
            )}
            Run Live Optimization
          </button>
        </div>

        {optData && (
          <div className="mt-5 space-y-3">
            <p className="text-xs text-emerald-300">{optData.summary}</p>
            <div className="overflow-x-auto rounded border border-[#D9E0E8]/10 bg-[#030509]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#D9E0E8]/10 font-mono text-[10px] text-[#D9E0E8]/55 uppercase">
                  <tr>
                    <th className="px-4 py-2">Profile</th>
                    <th className="px-4 py-2">Sparsity</th>
                    <th className="px-4 py-2">Raw / zlib-9</th>
                    <th className="px-4 py-2">SMS Count</th>
                    <th className="px-4 py-2">Latency</th>
                    <th className="px-4 py-2">PSNR / MSE</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D9E0E8]/6 font-mono text-[11px]">
                  {optData.profiles.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-2.5 font-sans font-medium text-[#D9E0E8]">
                        {p.label}
                      </td>
                      <td className="px-4 py-2.5 text-[#8AB4F8]">{p.sparsityPct}%</td>
                      <td className="px-4 py-2.5">
                        {fmtBytes(p.rawBytes)} /{" "}
                        <span className="text-emerald-400">{fmtBytes(p.compressedBytes)}</span>
                      </td>
                      <td className="px-4 py-2.5 text-[#C8A96B]">{p.smsCount}</td>
                      <td className="px-4 py-2.5">{p.inferenceMs} ms</td>
                      <td className="px-4 py-2.5">
                        {p.psnrDb === null ? "∞ dB" : `${p.psnrDb} dB`} ({p.mseVsBaseline})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Middle Grid: Reed-Solomon GF(2^8) + Safe Upload + Streaming */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-[#6550A0]/35 bg-[#080F1D]/85 p-5">
          <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.2em] text-[#C4B5FD] uppercase">
            <ShieldCheck className="h-3.5 w-3.5" />
            Reed-Solomon GF(2⁸) Erasure Codec
          </div>
          <h3 className="mt-1 text-xl font-medium text-[#D9E0E8]">Systematic RS(k, k+p) Lab</h3>

          <textarea
            rows={2}
            value={rsText}
            onChange={(e) => setRsText(e.target.value)}
            className="mt-3 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] p-2.5 font-mono text-xs"
          />

          <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
            <label>
              <span className="text-[10px] text-[#D9E0E8]/60">Data Shards (k)</span>
              <input
                type="number"
                min={2}
                max={20}
                value={rsDataShards}
                onChange={(e) => setRsDataShards(Number(e.target.value))}
                className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] px-2 py-1 font-mono"
              />
            </label>
            <label>
              <span className="text-[10px] text-[#D9E0E8]/60">Parity Shards (p)</span>
              <input
                type="number"
                min={1}
                max={12}
                value={rsParityShards}
                onChange={(e) => setRsParityShards(Number(e.target.value))}
                className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] px-2 py-1 font-mono"
              />
            </label>
            <label>
              <span className="text-[10px] text-[#D9E0E8]/60">Drop Shards</span>
              <input
                type="number"
                min={0}
                max={rsDataShards + rsParityShards}
                value={rsDropCount}
                onChange={(e) => setRsDropCount(Number(e.target.value))}
                className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] px-2 py-1 font-mono"
              />
            </label>
          </div>

          <button
            onClick={runReedSolomon}
            className="mt-3 rounded bg-[#C8A96B] px-3.5 py-1.5 text-xs font-semibold text-[#030509]"
          >
            Encode, Erase &amp; Repair
          </button>

          {rsResult && (
            <div
              className={`mt-3 rounded border p-3 font-mono text-[11px] ${
                rsResult.success
                  ? "border-emerald-500/30 bg-[#030509] text-emerald-300"
                  : "border-red-500/40 bg-red-950/25 text-red-300"
              }`}
            >
              {rsResult.success ? (
                <>
                  <div>
                    RS({rsResult.dataShards},{rsResult.totalShards}) repaired shards [
                    {rsResult.repairedIndices?.join(", ")}] using {rsResult.usedParityCount} parity
                    shard(s) · Exact match: {String(rsResult.exactMatch)}
                  </div>
                  <div className="mt-1 text-[#D9E0E8]/75">{rsResult.recoveredPreview}</div>
                </>
              ) : (
                <div>{rsResult.error}</div>
              )}
            </div>
          )}
        </section>

        <section className="space-y-5 rounded-lg border border-[#315D91]/35 bg-[#080F1D]/85 p-5">
          {/* Upload Model */}
          <div>
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.2em] text-[#8AB4F8] uppercase">
              <Upload className="h-3.5 w-3.5" />
              Upload Model Artifact (Screened)
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <input
                value={uploadName}
                onChange={(e) => setUploadName(e.target.value)}
                placeholder="Artifact name"
                className="flex-1 rounded border border-[#D9E0E8]/15 bg-[#030509] px-2.5 py-1.5 text-xs"
              />
              <input
                value={uploadVersion}
                onChange={(e) => setUploadVersion(e.target.value)}
                className="w-20 rounded border border-[#D9E0E8]/15 bg-[#030509] px-2.5 py-1.5 font-mono text-xs"
              />
            </div>
            <input
              type="file"
              onChange={handleFileUpload}
              className="mt-2.5 block w-full text-xs text-[#D9E0E8]/75 file:mr-3 file:rounded file:border-0 file:bg-[#315D91]/35 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-[#D9E0E8]"
            />
            {uploadStatus && (
              <div
                className={`mt-2 flex items-center gap-1.5 text-xs ${
                  uploadStatus.ok ? "text-emerald-400" : "text-red-400"
                }`}
              >
                {uploadStatus.ok ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{uploadStatus.msg}</span>
              </div>
            )}
          </div>

          {/* Streaming Encoder */}
          <div className="border-t border-[#D9E0E8]/10 pt-4">
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.2em] text-[#C8A96B] uppercase">
              <Waves className="h-3.5 w-3.5" />
              Streaming Chunk Encoder
            </div>
            <div className="mt-2 flex items-center gap-3">
              <input
                type="number"
                min={16}
                max={2048}
                value={streamKb}
                onChange={(e) => setStreamKb(Number(e.target.value))}
                className="w-24 rounded border border-[#D9E0E8]/15 bg-[#030509] px-2.5 py-1 font-mono text-xs"
              />
              <span className="text-xs text-[#D9E0E8]/60">KB streamed</span>
              <button
                onClick={runStreamTest}
                className="rounded border border-[#315D91]/60 bg-[#315D91]/25 px-3 py-1 text-xs font-medium"
              >
                Run Stream Check
              </button>
            </div>
            {streamResult && (
              <div className="mt-2 rounded bg-[#030509] p-2.5 font-mono text-[10px] text-[#D9E0E8]/75">
                {fmtBytes(streamResult.originalBytes)} → {fmtBytes(streamResult.compressedBytes)} |{" "}
                {streamResult.chunkCount} SMS (max {streamResult.maxChunkChars}c) | peak buffer:{" "}
                {streamResult.peakPendingChars} chars
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Device Manager, Relay Queue & Live Resources */}
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/85 p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.2em] text-[#C8A96B] uppercase">
              <Smartphone className="h-3.5 w-3.5" />
              Peer Devices &amp; Store-and-Forward Queue
            </div>
            <button
              onClick={handleQueueRelay}
              className="rounded border border-[#C8A96B]/60 bg-[#C8A96B]/15 px-2.5 py-1 text-[11px] font-medium text-[#C8A96B]"
            >
              Queue Multi-Hop Relay
            </button>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <input
              value={peerName}
              onChange={(e) => setPeerName(e.target.value)}
              className="flex-1 rounded border border-[#D9E0E8]/15 bg-[#030509] px-2.5 py-1.5 text-xs"
            />
            <select
              value={peerRole}
              onChange={(e) => setPeerRole(e.target.value as "relay" | "receiver" | "sender")}
              className="rounded border border-[#D9E0E8]/15 bg-[#030509] px-2 py-1.5 text-xs"
            >
              <option value="relay">Relay</option>
              <option value="receiver">Receiver</option>
              <option value="sender">Sender</option>
            </select>
            <select
              value={peerTransport}
              onChange={(e) => setPeerTransport(e.target.value)}
              className="rounded border border-[#D9E0E8]/15 bg-[#030509] px-2 py-1.5 text-xs"
            >
              <option value="lora-mesh">LoRa Mesh</option>
              <option value="ble-mesh">BLE Mesh</option>
              <option value="wifi-direct">Wi-Fi Direct</option>
              <option value="sms">SMS</option>
            </select>
            <button
              onClick={handleAddPeer}
              className="inline-flex items-center gap-1 rounded bg-[#C8A96B] px-3 py-1.5 text-xs font-semibold text-[#030509]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Peer
            </button>
          </div>

          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {peers.map((p) => (
              <div key={p.id} className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-2.5 font-mono text-[10px]">
                <div className="flex items-center justify-between">
                  <span className="font-sans text-xs font-medium text-[#D9E0E8]">{p.name}</span>
                  <span className="text-emerald-400">Trust {p.trustScore}/100</span>
                </div>
                <div className="mt-1 text-[#D9E0E8]/55">
                  {p.role} · {p.preferredTransport} · Ed25519:{p.signingFingerprint.slice(0, 8)}
                </div>
              </div>
            ))}
          </div>

          {relayQueue.length > 0 && (
            <div className="mt-3 space-y-1 font-mono text-[10px]">
              <div className="text-[#8AB4F8]">RELAY QUEUE ({relayQueue.length})</div>
              {relayQueue.slice(0, 3).map((q) => (
                <div key={q.id} className="rounded bg-[#030509] px-2.5 py-1.5 text-[#D9E0E8]/75">
                  [{q.priority}] {q.modelId} · {q.routeHops.join(" → ")} ({q.transport})
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/85 p-5">
          <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.2em] text-[#8AB4F8] uppercase">
            <Server className="h-3.5 w-3.5" />
            Runtime &amp; API Spec
          </div>
          {resources && (
            <div className="mt-3 space-y-2 font-mono text-[11px]">
              <div className="flex justify-between">
                <span className="text-[#D9E0E8]/55">Node.js</span>
                <span>{resources.nodeVersion}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#D9E0E8]/55">RSS / Heap</span>
                <span>
                  {resources.rssMb} / {resources.heapUsedMb} MB
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#D9E0E8]/55">CPUs / Load (1m)</span>
                <span>
                  {resources.cpuCount} / {resources.loadAvg1m}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#D9E0E8]/55">Uptime</span>
                <span>{resources.uptimeSec}s</span>
              </div>
            </div>
          )}
          <div className="mt-3 flex items-center gap-1.5 rounded bg-[#030509] px-2.5 py-1.5 font-mono text-[10px] text-emerald-400">
            <Activity className="h-3 w-3 shrink-0" />
            <span className="truncate">{sseInfo}</span>
          </div>
          <a
            href="/api/v2/openapi.json"
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded border border-[#315D91]/60 bg-[#315D91]/20 px-3 py-1.5 text-xs font-medium text-[#D9E0E8] hover:border-[#C8A96B]"
          >
            <HardDrive className="h-3.5 w-3.5" />
            View OpenAPI 3.1 JSON
          </a>
        </section>
      </div>

      <DeploymentPanel />
    </div>
  );
}
