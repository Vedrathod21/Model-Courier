import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  HardDrive,
  Pause,
  Play,
  Radio,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Square,
  WifiOff,
  XCircle,
} from "lucide-react";

type Scenario = "lora-delta" | "tiny-int8" | "tiny-fp32";
type ProtocolMode = "fountain" | "sequential";

interface MissionStartData {
  missionId: string;
  scenario: Scenario;
  protocol: ProtocolMode;
  sourceBlocks: number;
  totalPackets: number;
  maxSmsChars: number;
  compression: {
    rawFp32Bytes: number;
    payloadBytes: number;
    compressedBytes: number;
    reductionPercent: number;
  };
  expectedSha256: string;
  originalPngDataUrl: string;
  architecture: string;
  params: number;
}

interface PacketEvent {
  index: number;
  rawSms: string;
  status: "ok" | "lost" | "crc_fail";
  peeledBlocks: number[];
  length: number;
  degree?: number;
}

interface BenchmarkResult {
  modelParams: number;
  rawModelBytes: number;
  deltaSparsity: number;
  elapsedMs: number;
  stages: Array<{
    label: string;
    rawBytes: number;
    compressedBytes: number;
    smsCount: number;
    fountainDroplets: number;
    note: string;
  }>;
  fountainProof: {
    sliceBytes: number;
    sourceBlocks: number;
    generatedDroplets: number;
    sentAfter20PctLoss: number;
    recovered: boolean;
    sha256Match: boolean;
    sha256: string;
    sampleSms: string;
  };
  transports: {
    int8: Array<{
      channel: string;
      effectiveThroughput: string;
      smsEquivalentPerSec: string;
      transferTimeLabel: string;
      costOrNote: string;
    }>;
    delta: Array<{
      channel: string;
      effectiveThroughput: string;
      smsEquivalentPerSec: string;
      transferTimeLabel: string;
      costOrNote: string;
    }>;
  };
}

function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function SlowSpeedMission() {
  // Mission configuration
  const [scenario, setScenario] = useState<Scenario>("lora-delta");
  const [protocol, setProtocol] = useState<ProtocolMode>("fountain");
  const [smsPerSec, setSmsPerSec] = useState(4);
  const [lossRate, setLossRate] = useState(0.2);
  const [corruptRate, setCorruptRate] = useState(0.05);

  // Live session state
  const [mission, setMission] = useState<MissionStartData | null>(null);
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [decodedBlocks, setDecodedBlocks] = useState(0);
  const [sentCount, setSentCount] = useState(0);
  const [deliveredCount, setDeliveredCount] = useState(0);
  const [lostCount, setLostCount] = useState(0);
  const [crcRejectCount, setCrcRejectCount] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [failedReason, setFailedReason] = useState<string | null>(null);
  const [integrityOk, setIntegrityOk] = useState<boolean | null>(null);
  const [recoveredPng, setRecoveredPng] = useState<string | null>(null);
  const [packetLog, setPacketLog] = useState<PacketEvent[]>([]);
  const [solvedGrid, setSolvedGrid] = useState<boolean[]>([]);

  // Receiver phone interactive inference
  const [phoneSeed, setPhoneSeed] = useState(42);
  const [phoneInferring, setPhoneInferring] = useState(false);

  // 10 MB benchmark state
  const [deltaSparsity, setDeltaSparsity] = useState(0.03);
  const [benchLoading, setBenchLoading] = useState(false);
  const [benchmark, setBenchmark] = useState<BenchmarkResult | null>(null);
  const [benchTransportView, setBenchTransportView] = useState<"delta" | "int8">("delta");

  const tickInFlight = useRef(false);
  const stateRef = useRef({
    running: false,
    paused: false,
    completed: false,
    failedReason: null as string | null,
    missionId: "",
    smsPerSec: 4,
    lossRate: 0.2,
    corruptRate: 0.05,
  });

  stateRef.current = {
    running,
    paused,
    completed,
    failedReason,
    missionId: mission?.missionId ?? "",
    smsPerSec,
    lossRate,
    corruptRate,
  };

  useEffect(() => {
    if (!running || paused || completed || failedReason || !mission) return;

    // For realistic 1 SMS/s -> 1 packet every 1000ms; for faster -> batched smoothly
    const intervalMs = smsPerSec <= 2 ? Math.round(1000 / smsPerSec) : 250;
    const batchSize = smsPerSec <= 2 ? 1 : Math.max(1, Math.round(smsPerSec / 4));

    const timer = window.setInterval(async () => {
      const s = stateRef.current;
      if (!s.running || s.paused || s.completed || s.failedReason || tickInFlight.current) return;
      tickInFlight.current = true;
      try {
        const res = await fetch("/api/mission/tick", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            missionId: s.missionId,
            batchSize,
            lossRate: s.lossRate,
            corruptRate: s.corruptRate,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Transfer tick failed");

        setDecodedBlocks(data.decodedBlocks);
        setSentCount(data.sentCount);
        setDeliveredCount(data.deliveredCount);
        setLostCount(data.lostCount);
        setCrcRejectCount(data.crcRejectCount);

        if (Array.isArray(data.events) && data.events.length > 0) {
          setPacketLog((prev) => [...data.events.slice().reverse(), ...prev].slice(0, 14));
          setSolvedGrid((prev) => {
            const next = prev.slice();
            for (const ev of data.events as PacketEvent[]) {
              for (const b of ev.peeledBlocks) {
                if (b >= 0 && b < next.length) next[b] = true;
              }
            }
            return next;
          });
        }

        if (data.completed) {
          setCompleted(true);
          setRunning(false);
          setIntegrityOk(Boolean(data.integrityOk));
          if (data.recoveredPngDataUrl) setRecoveredPng(data.recoveredPngDataUrl);
        } else if (data.failedReason) {
          setFailedReason(data.failedReason);
          setRunning(false);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Transfer error");
        setRunning(false);
      } finally {
        tickInFlight.current = false;
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [running, paused, completed, failedReason, mission, smsPerSec]);

  async function startMission() {
    setLoading(true);
    setError(null);
    setRunning(false);
    setPaused(false);
    setCompleted(false);
    setFailedReason(null);
    setIntegrityOk(null);
    setRecoveredPng(null);
    setPacketLog([]);
    setDecodedBlocks(0);
    setSentCount(0);
    setDeliveredCount(0);
    setLostCount(0);
    setCrcRejectCount(0);
    setPhoneSeed(42);

    try {
      const res = await fetch("/api/mission/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenario, protocol, sampleSeed: 42 }),
      });
      const data: MissionStartData = await res.json();
      if (!res.ok) throw new Error((data as unknown as { error?: string }).error || "Failed to start mission");
      setMission(data);
      setSolvedGrid(new Array(data.sourceBlocks).fill(false));
      setRunning(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start mission");
    } finally {
      setLoading(false);
    }
  }

  async function runPhoneInference() {
    if (!mission || !completed) return;
    setPhoneInferring(true);
    try {
      const nextSeed = phoneSeed + 1;
      const res = await fetch("/api/mission/infer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ missionId: mission.missionId, seed: nextSeed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Inference failed");
      setPhoneSeed(nextSeed);
      setRecoveredPng(data.pngDataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Inference failed");
    } finally {
      setPhoneInferring(false);
    }
  }

  async function run10MbBenchmark() {
    setBenchLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/mission/benchmark-10mb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deltaSparsity }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Benchmark failed");
      setBenchmark(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Benchmark failed");
    } finally {
      setBenchLoading(false);
    }
  }

  const progressPct = mission
    ? Math.min(100, Math.round((decodedBlocks / Math.max(1, mission.sourceBlocks)) * 100))
    : 0;

  return (
    <div className="space-y-8">
      {/* Live Slow-Speed Transfer Control Card */}
      <section className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/85 p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div>
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.18em] text-[#C8A96B] uppercase">
              <WifiOff className="h-3.5 w-3.5" />
              Last-Mile Offline Transfer Lab
            </div>
            <h2 className="mt-1 text-2xl font-medium text-[#D9E0E8] sm:text-3xl">
              Slow-Speed SMS Transfer &amp; LT Fountain Recovery
            </h2>
            <p className="mt-1 max-w-2xl text-xs text-[#D9E0E8]/65">
              Stream real ≤160-character SMS packets from a sender node to a receiver phone over a
              lossy, noisy channel. Switch between strict Sequential packets (<code>CD|</code>) and
              erasure-coded LT Fountain droplets (<code>CF|</code>) to watch belief-propagation
              peeling recover the model without ARQ retransmissions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={startMission}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-md border border-[#C8A96B] bg-[#C8A96B] px-4 py-2 text-xs font-semibold text-[#030509] transition hover:bg-[#d6ba80] disabled:opacity-50"
            >
              {loading ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              {mission && running ? "Restart Transfer" : "Start Slow-Speed Test"}
            </button>
            {running && (
              <>
                <button
                  onClick={() => setPaused((p) => !p)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#315D91]/60 bg-[#315D91]/20 px-3 py-2 text-xs font-medium text-[#D9E0E8]"
                >
                  {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                  {paused ? "Resume" : "Pause"}
                </button>
                <button
                  onClick={() => {
                    setRunning(false);
                    setPaused(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#D9E0E8]/20 bg-[#030509] px-3 py-2 text-xs font-medium text-[#D9E0E8]/80"
                >
                  <Square className="h-3 w-3" />
                  Stop
                </button>
              </>
            )}
          </div>
        </div>

        {/* Config Grid */}
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <label className="block">
            <span className="text-[11px] font-medium text-[#D9E0E8]/65">Payload Profile</span>
            <select
              value={scenario}
              onChange={(e) => setScenario(e.target.value as Scenario)}
              className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] px-2.5 py-1.5 text-xs text-[#D9E0E8] focus:border-[#C8A96B] focus:outline-none"
            >
              <option value="lora-delta">LoRA / Delta Update (2% diff + Int8)</option>
              <option value="tiny-int8">TinyImageGen (Int8 Quantized)</option>
              <option value="tiny-fp32">TinyImageGen (Raw FP32 Baseline)</option>
            </select>
          </label>

          <label className="block">
            <span className="text-[11px] font-medium text-[#D9E0E8]/65">Error Control</span>
            <select
              value={protocol}
              onChange={(e) => setProtocol(e.target.value as ProtocolMode)}
              className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] px-2.5 py-1.5 text-xs text-[#D9E0E8] focus:border-[#C8A96B] focus:outline-none"
            >
              <option value="fountain">LT Fountain Codes (CF|, loss-tolerant)</option>
              <option value="sequential">Sequential (CD|, no loss recovery)</option>
            </select>
          </label>

          <label className="block">
            <span className="text-[11px] font-medium text-[#D9E0E8]/65">
              Channel Speed ({smsPerSec} SMS/s)
            </span>
            <input
              type="range"
              min={1}
              max={24}
              step={1}
              value={smsPerSec}
              onChange={(e) => setSmsPerSec(Number(e.target.value))}
              className="mt-2.5 w-full accent-[#C8A96B]"
            />
          </label>

          <label className="block">
            <span className="text-[11px] font-medium text-[#D9E0E8]/65">
              Packet Loss ({Math.round(lossRate * 100)}%)
            </span>
            <input
              type="range"
              min={0}
              max={0.4}
              step={0.05}
              value={lossRate}
              onChange={(e) => setLossRate(Number(e.target.value))}
              className="mt-2.5 w-full accent-[#C8A96B]"
            />
          </label>

          <label className="block">
            <span className="text-[11px] font-medium text-[#D9E0E8]/65">
              CRC Bit-Flip Noise ({Math.round(corruptRate * 100)}%)
            </span>
            <input
              type="range"
              min={0}
              max={0.2}
              step={0.05}
              value={corruptRate}
              onChange={(e) => setCorruptRate(Number(e.target.value))}
              className="mt-2.5 w-full accent-[#C8A96B]"
            />
          </label>
        </div>

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-200">
            <XCircle className="h-4 w-4 shrink-0 text-red-400" />
            {error}
          </div>
        )}
      </section>

      {/* Sender -> Channel -> Receiver Phone Live Visualization */}
      {mission && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Sender + Compression Summary */}
          <div className="space-y-4 lg:col-span-3">
            <div className="rounded-lg border border-[#315D91]/35 bg-[#080F1D]/80 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#8AB4F8]">
                <Radio className="h-4 w-4" />
                SENDER NODE
              </div>
              <div className="mt-3 space-y-2 font-mono text-[11px]">
                <div className="flex justify-between">
                  <span className="text-[#D9E0E8]/55">Raw FP32</span>
                  <span>{fmtBytes(mission.compression.rawFp32Bytes)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#D9E0E8]/55">Stage Payload</span>
                  <span>{fmtBytes(mission.compression.payloadBytes)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#D9E0E8]/55">zlib-9 Compressed</span>
                  <span className="text-[#C8A96B]">
                    {fmtBytes(mission.compression.compressedBytes)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-[#D9E0E8]/10 pt-2">
                  <span className="text-[#D9E0E8]/55">Total Reduction</span>
                  <span className="text-emerald-400">
                    -{mission.compression.reductionPercent}%
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#D9E0E8]/55">Source Blocks (K)</span>
                  <span>{mission.sourceBlocks}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#D9E0E8]/55">TX Stream Cap</span>
                  <span>{mission.totalPackets} SMS</span>
                </div>
              </div>

              <div className="mt-4 border-t border-[#D9E0E8]/10 pt-3">
                <div className="mb-1.5 text-[10px] font-mono text-[#D9E0E8]/50">
                  REFERENCE OUTPUT (seed=42)
                </div>
                <img
                  src={mission.originalPngDataUrl}
                  alt="Sender model reference output"
                  className="pixelated mx-auto h-24 w-24 rounded border border-[#D9E0E8]/15"
                />
              </div>
            </div>
          </div>

          {/* Noisy SMS Channel + Live Block Grid + Packet Feed */}
          <div className="space-y-4 lg:col-span-6">
            <div className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/80 p-4">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-semibold text-[#D9E0E8]">
                  Decoder Progress ({mission.protocol === "fountain" ? "LT Peeling" : "Sequential"})
                </span>
                <span className="font-mono text-[#C8A96B]">
                  {decodedBlocks} / {mission.sourceBlocks} blocks ({progressPct}%)
                </span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-[#030509]">
                <div
                  className={`h-full transition-all duration-200 ${
                    completed
                      ? "bg-emerald-400"
                      : failedReason
                        ? "bg-red-500"
                        : "bg-gradient-to-r from-[#315D91] via-[#6550A0] to-[#C8A96B]"
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              {/* Channel Counters */}
              <div className="mt-3 grid grid-cols-4 gap-2 font-mono text-[11px]">
                <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] px-2.5 py-1.5">
                  <div className="text-[10px] text-[#D9E0E8]/45">SENT</div>
                  <div className="text-[#D9E0E8]">{sentCount}</div>
                </div>
                <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] px-2.5 py-1.5">
                  <div className="text-[10px] text-[#D9E0E8]/45">ACCEPTED</div>
                  <div className="text-emerald-400">{deliveredCount}</div>
                </div>
                <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] px-2.5 py-1.5">
                  <div className="text-[10px] text-[#D9E0E8]/45">DROPPED</div>
                  <div className="text-amber-400">{lostCount}</div>
                </div>
                <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] px-2.5 py-1.5">
                  <div className="text-[10px] text-[#D9E0E8]/45">CRC FAIL</div>
                  <div className="text-red-400">{crcRejectCount}</div>
                </div>
              </div>

              {/* Source Block Bitmap */}
              {solvedGrid.length > 0 && solvedGrid.length <= 260 && (
                <div className="mt-4">
                  <div className="mb-1.5 text-[10px] font-mono text-[#D9E0E8]/50">
                    RECEIVER MEMORY MAP ({solvedGrid.length} SOURCE BLOCKS)
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {solvedGrid.map((solved, idx) => (
                      <div
                        key={idx}
                        title={`Block #${idx + 1}: ${solved ? "Recovered" : "Pending"}`}
                        className={`h-2.5 w-2.5 rounded-[2px] transition-colors ${
                          solved ? "bg-emerald-400" : "bg-[#D9E0E8]/12"
                        }`}
                      />
                    ))}
                  </div>
                </div>
              )}

              {failedReason && (
                <div className="mt-4 flex items-start gap-2 rounded border border-red-500/40 bg-red-950/30 p-3 text-xs text-red-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <span>{failedReason}</span>
                </div>
              )}
            </div>

            {/* Live Scrolling SMS Wire Feed */}
            <div className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/80 p-4">
              <div className="mb-2 flex items-center justify-between text-[11px] font-mono text-[#D9E0E8]/60">
                <span>LIVE SMS CHANNEL WIRE LOG (≤160 chars)</span>
                <span>{smsPerSec} SMS/s</span>
              </div>
              <div className="max-h-60 space-y-1.5 overflow-y-auto font-mono text-[10px]">
                {packetLog.length === 0 ? (
                  <div className="py-6 text-center text-[#D9E0E8]/40">
                    Waiting for first SMS frame...
                  </div>
                ) : (
                  packetLog.map((ev, i) => (
                    <div
                      key={`${ev.index}-${i}`}
                      className={`flex items-start justify-between gap-2 rounded border px-2.5 py-1.5 ${
                        ev.status === "ok"
                          ? "border-emerald-500/20 bg-[#030509] text-[#D9E0E8]/85"
                          : ev.status === "lost"
                            ? "border-amber-500/25 bg-amber-950/20 text-amber-200/75"
                            : "border-red-500/30 bg-red-950/25 text-red-200/80"
                      }`}
                    >
                      <span className="break-all">
                        <span className="mr-1.5 font-semibold">
                          [{ev.status === "ok" ? "RX" : ev.status === "lost" ? "LOST" : "CRC!"}]
                        </span>
                        {ev.rawSms.slice(0, 74)}…
                      </span>
                      <span className="shrink-0 text-[9px] text-[#D9E0E8]/50">
                        {ev.peeledBlocks.length > 0
                          ? `peel:${ev.peeledBlocks.length}`
                          : `${ev.length}c`}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Receiver Offline Phone */}
          <div className="lg:col-span-3">
            <div className="mx-auto max-w-[260px] rounded-[28px] border-2 border-[#D9E0E8]/25 bg-[#030509] p-3 shadow-2xl shadow-[#315D91]/20">
              <div className="mx-auto mb-3 h-1.5 w-14 rounded-full bg-[#D9E0E8]/15" />
              <div className="rounded-2xl border border-[#D9E0E8]/10 bg-[#080F1D] p-3.5">
                <div className="flex items-center justify-between text-[10px] font-mono text-[#D9E0E8]/55">
                  <span className="inline-flex items-center gap-1">
                    <Smartphone className="h-3 w-3 text-[#C8A96B]" />
                    NO-INTERNET
                  </span>
                  <span className="text-emerald-400">SMS ONLY</span>
                </div>

                <div className="mt-3 text-center">
                  <div className="text-xs font-medium text-[#D9E0E8]">Receiver Phone</div>
                  <div className="mt-0.5 font-mono text-[10px] text-[#D9E0E8]/50">
                    {completed
                      ? "Model Ready On-Device"
                      : failedReason
                        ? "Transfer Incomplete"
                        : `Receiving ${progressPct}%…`}
                  </div>
                </div>

                <div className="mt-3 flex aspect-square items-center justify-center rounded-lg border border-[#D9E0E8]/12 bg-[#030509] p-2">
                  {recoveredPng ? (
                    <img
                      src={recoveredPng}
                      alt="Receiver phone generated image"
                      className="pixelated h-full w-full rounded"
                    />
                  ) : (
                    <div className="text-center font-mono text-[10px] text-[#D9E0E8]/40">
                      <Cpu className="mx-auto mb-1.5 h-6 w-6 opacity-40" />
                      {failedReason
                        ? "Missing weights — cannot boot model"
                        : "Waiting for 100% SHA-256 verified weights"}
                    </div>
                  )}
                </div>

                {completed && (
                  <div className="mt-3 space-y-2">
                    <div className="flex items-center justify-center gap-1 rounded bg-emerald-950/50 py-1 font-mono text-[10px] text-emerald-300">
                      <ShieldCheck className="h-3 w-3" />
                      SHA-256 {integrityOk ? "VERIFIED" : "MISMATCH"}
                    </div>
                    <button
                      onClick={runPhoneInference}
                      disabled={phoneInferring}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-[#C8A96B]/70 bg-[#C8A96B]/15 px-3 py-1.5 text-[11px] font-medium text-[#C8A96B] hover:bg-[#C8A96B]/25 disabled:opacity-50"
                    >
                      <Sparkles className="h-3 w-3" />
                      {phoneInferring ? "Generating..." : `Run Inference (seed=${phoneSeed + 1})`}
                    </button>
                  </div>
                )}
              </div>
              <div className="mx-auto mt-3 h-1 w-16 rounded-full bg-[#D9E0E8]/15" />
            </div>
          </div>
        </div>
      )}

      {/* 10 MB Model Mission Benchmark */}
      <section className="rounded-lg border border-[#6550A0]/35 bg-[#080F1D]/85 p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.18em] text-[#A78BFA] uppercase">
              <HardDrive className="h-3.5 w-3.5" />
              10 MB Mission Benchmark
            </div>
            <h2 className="mt-1 text-2xl font-medium text-[#D9E0E8]">
              Real 10 MiB Checkpoint Compression &amp; Mesh Feasibility
            </h2>
            <p className="mt-1 max-w-2xl text-xs text-[#D9E0E8]/65">
              Allocates a real 10 MiB (2,621,440-parameter) image-gen checkpoint on the server,
              applies symmetric Int8 quantization + sparse LoRA/delta compression + zlib deflate,
              and verifies a real LT Fountain recovery slice under 20% packet loss.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <label className="text-[11px] text-[#D9E0E8]/65">
              Delta %
              <select
                value={deltaSparsity}
                onChange={(e) => setDeltaSparsity(Number(e.target.value))}
                className="ml-2 rounded border border-[#D9E0E8]/15 bg-[#030509] px-2 py-1 font-mono text-xs text-[#D9E0E8]"
              >
                <option value={0.01}>1% sparse</option>
                <option value={0.03}>3% sparse</option>
                <option value={0.05}>5% sparse</option>
                <option value={0.1}>10% sparse</option>
              </select>
            </label>
            <button
              onClick={run10MbBenchmark}
              disabled={benchLoading}
              className="inline-flex items-center gap-2 rounded-md border border-[#C8A96B] bg-[#C8A96B] px-4 py-2 text-xs font-semibold text-[#030509] hover:bg-[#d6ba80] disabled:opacity-50"
            >
              {benchLoading ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <HardDrive className="h-3.5 w-3.5" />
              )}
              Run 10 MB Benchmark
            </button>
          </div>
        </div>

        {benchmark && (
          <div className="mt-6 space-y-6">
            <div className="grid gap-4 md:grid-cols-3">
              {benchmark.stages.map((st, idx) => (
                <div
                  key={st.label}
                  className={`rounded-lg border p-4 ${
                    idx === 2
                      ? "border-[#C8A96B]/45 bg-[#C8A96B]/8"
                      : "border-[#D9E0E8]/12 bg-[#030509]"
                  }`}
                >
                  <div className="text-xs font-medium text-[#D9E0E8]">{st.label}</div>
                  <div className="mt-2 font-mono text-2xl font-medium text-[#C8A96B]">
                    {st.smsCount.toLocaleString()} SMS
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-[#D9E0E8]/65">
                    {fmtBytes(st.compressedBytes)} compressed (from {fmtBytes(st.rawBytes)})
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-[#A78BFA]">
                    ~{st.fountainDroplets.toLocaleString()} LT fountain droplets (+25% OH)
                  </div>
                  <p className="mt-2 text-[11px] text-[#D9E0E8]/55">{st.note}</p>
                </div>
              ))}
            </div>

            {/* Verified Fountain Slice Proof */}
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/15 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  Verified LT Fountain Recovery on 10 MB Model Slice (20% Packet Loss)
                </span>
                <span className="font-mono text-[11px] text-[#D9E0E8]/60">
                  Benchmarked in {benchmark.elapsedMs} ms
                </span>
              </div>
              <div className="mt-2 grid gap-2 font-mono text-[11px] text-[#D9E0E8]/75 sm:grid-cols-4">
                <div>Slice: {fmtBytes(benchmark.fountainProof.sliceBytes)}</div>
                <div>Source blocks (K): {benchmark.fountainProof.sourceBlocks}</div>
                <div>
                  After 20% drop: {benchmark.fountainProof.sentAfter20PctLoss} /{" "}
                  {benchmark.fountainProof.generatedDroplets}
                </div>
                <div className="text-emerald-400">
                  SHA-256: {benchmark.fountainProof.sha256Match ? "MATCH" : "FAIL"}
                </div>
              </div>
              <div className="mt-2 break-all rounded bg-[#030509] px-3 py-1.5 font-mono text-[10px] text-[#D9E0E8]/70">
                Sample droplet: {benchmark.fountainProof.sampleSms}
              </div>
            </div>

            {/* Transport Comparison */}
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-medium text-[#D9E0E8]">
                  Real-World Transfer Time Comparison
                </h3>
                <div className="flex gap-1.5 text-[11px]">
                  <button
                    onClick={() => setBenchTransportView("delta")}
                    className={`rounded border px-2.5 py-1 ${
                      benchTransportView === "delta"
                        ? "border-[#C8A96B] bg-[#C8A96B]/15 text-[#C8A96B]"
                        : "border-[#D9E0E8]/15 text-[#D9E0E8]/65"
                    }`}
                  >
                    LoRA / Delta ({fmtBytes(benchmark.stages[2].compressedBytes)})
                  </button>
                  <button
                    onClick={() => setBenchTransportView("int8")}
                    className={`rounded border px-2.5 py-1 ${
                      benchTransportView === "int8"
                        ? "border-[#C8A96B] bg-[#C8A96B]/15 text-[#C8A96B]"
                        : "border-[#D9E0E8]/15 text-[#D9E0E8]/65"
                    }`}
                  >
                    Full Int8 ({fmtBytes(benchmark.stages[1].compressedBytes)})
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto rounded border border-[#D9E0E8]/10 bg-[#030509]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#D9E0E8]/10 font-mono text-[10px] text-[#D9E0E8]/55 uppercase">
                    <tr>
                      <th className="px-4 py-2.5">Transport</th>
                      <th className="px-4 py-2.5">Throughput</th>
                      <th className="px-4 py-2.5">Transfer Time</th>
                      <th className="px-4 py-2.5">Field Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D9E0E8]/6">
                    {benchmark.transports[benchTransportView].map((row) => (
                      <tr key={row.channel}>
                        <td className="px-4 py-2.5 font-medium text-[#D9E0E8]">{row.channel}</td>
                        <td className="px-4 py-2.5 font-mono text-[#8AB4F8]">
                          {row.effectiveThroughput}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[#C8A96B]">
                          {row.transferTimeLabel}
                        </td>
                        <td className="px-4 py-2.5 text-[#D9E0E8]/60">{row.costOrNote}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
