import { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowUpRight,
  BarChart3,
  Box,
  CheckCircle2,
  Compass,
  Cpu,
  Download,
  FileCheck,
  Layers,
  Lock,
  Play,
  Radio,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  XCircle,
} from "lucide-react";
import SlowSpeedMission from "./components/SlowSpeedMission.tsx";
import {
  AnalyticsAndAudit,
  RegistryAndOptimizer,
  SecurityCenter,
} from "./components/PlatformHub.tsx";
import AdvancedLab from "./components/AdvancedLab.tsx";
import DynastyEmblem from "./components/DynastyEmblem.tsx";
import DynastyBrandView from "./components/DynastyBrandView.tsx";

type TabId =
  | "mission"
  | "registry"
  | "security"
  | "analytics"
  | "lab"
  | "demo"
  | "create"
  | "chunk"
  | "reassemble"
  | "tests"
  | "brand";

interface SerializedChunk {
  seq: number;
  total: number;
  crcHex: string;
  payload: string;
  rawSms: string;
  length: number;
}

interface PreviewChunks {
  head: SerializedChunk[];
  tail: SerializedChunk[];
  omitted: number;
}

interface DemoReport {
  brand: string;
  tagline: string;
  model: {
    sizeBytes: number;
    sha256: string;
    architecture: string;
    latentDim: number;
    hidden: number;
    imgSize: number;
    params: number;
  };
  transfer: {
    totalChunks: number;
    compressedSize: number;
    compressionRatio: number;
    receivedBeforeFallback: number;
    lostChunks: number;
    received: number;
    lossRateSimulated: number;
    recoveredWithFallback: boolean;
    integrity: boolean;
    sha256Match: boolean;
    sha256: string;
  };
  smsEstimate: SmsEstimate;
}

interface DemoResponse {
  sessionId: string;
  report: DemoReport;
  steps: Array<{ step: string; title: string; output: string }>;
  preview: PreviewChunks;
  originalPngDataUrl: string;
  recoveredPngDataUrl: string;
}

interface SmsEstimate {
  originalBytes: number;
  estCompressed: number;
  estB64: number;
  smsCount: number;
  estTimeHoursAt1SmsPerSec: number;
  note: string;
}

interface CreateResponse {
  sessionId: string;
  metadata: DemoReport["model"];
  samplePngDataUrl: string;
  estimate: SmsEstimate;
}

interface ChunkResponse {
  sessionId: string;
  manifest: {
    modelId: string;
    originalSize: number;
    compressedSize: number;
    sha256: string;
    totalChunks: number;
    compression: string;
    encoding: string;
    version: string;
    brand: string;
  };
  compressionRatio: number;
  firstSmsLength: number;
  maxSmsChars: number;
  preview: PreviewChunks;
  parityCount: number;
  parityPreview: SerializedChunk[];
  allSmsInline: string | null;
}

interface ReassembleResponse {
  success: boolean;
  parseErrors?: number;
  stats?: {
    receivedChunks: number;
    totalChunks: number;
    originalSize: number;
    sha256: string;
  };
  sha256Match?: boolean | null;
  isModel?: boolean;
  modelMeta?: { latentDim: number; hidden: number; imgSize: number; params: number } | null;
  recoveredPngDataUrl?: string | null;
  decodedTextPreview?: string | null;
  error?: string;
}

interface TestSuiteSummary {
  total: number;
  passed: number;
  failed: number;
  durationMs: number;
  results: Array<{
    name: string;
    passed: boolean;
    durationMs: number;
    detail: string;
  }>;
}

interface ArchiveResponse {
  available: boolean;
  report: {
    brand?: string;
    model_size?: number;
    chunks?: number;
    integrity?: boolean;
    sha256?: string;
  } | null;
  sampleChunks: Array<{ file: string; rawSms: string; length: number; crcHex: string | null }>;
  originalSamplePng: string | null;
  recoveredSamplePng: string | null;
}

const TABS: Array<{ id: TabId; label: string; icon: typeof Play }> = [
  { id: "mission", label: "Slow-Speed SMS & 10MB", icon: Radio },
  { id: "registry", label: "Registry & Optimizer", icon: Cpu },
  { id: "security", label: "Security & Recovery", icon: Lock },
  { id: "analytics", label: "Analytics & Audit", icon: BarChart3 },
  { id: "lab", label: "Optimize, RS & Devices", icon: SlidersHorizontal },
  { id: "demo", label: "End-to-End Demo", icon: Play },
  { id: "chunk", label: "Chunk to SMS", icon: Layers },
  { id: "reassemble", label: "Reassemble & Verify", icon: ShieldCheck },
  { id: "tests", label: "Tests (35)", icon: Terminal },
  { id: "brand", label: "Dynasty Brand", icon: Compass },
];

const PRIMARY_NAV: Array<{ id: TabId; label: string }> = [
  { id: "mission", label: "Mission" },
  { id: "registry", label: "Registry" },
  { id: "security", label: "Security" },
  { id: "lab", label: "Lab" },
  { id: "brand", label: "Brand" },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function SmsPacketList({ preview }: { preview: PreviewChunks }) {
  return (
    <div className="space-y-1.5 font-mono text-xs">
      {preview.head.map((c) => (
        <div
          key={`h-${c.seq}`}
          className="flex items-start justify-between gap-3 rounded border border-[#315D91]/25 bg-[#030509] px-3 py-2"
        >
          <span className="break-all text-[#D9E0E8]/90">
            <span className="text-[#C8A96B]">CD|</span>
            <span className="text-[#8AB4F8]">
              {String(c.seq).padStart(5, "0")}/{String(c.total).padStart(5, "0")}
            </span>
            <span className="text-[#C8A96B]">|</span>
            <span className="text-[#A78BFA]">{c.crcHex}</span>
            <span className="text-[#C8A96B]">|</span>
            <span className="text-[#D9E0E8]/75">{c.payload}</span>
          </span>
          <span className="shrink-0 text-[11px] text-[#D9E0E8]/45">{c.length}c</span>
        </div>
      ))}
      {preview.omitted > 0 && (
        <div className="py-1 text-center text-[11px] text-[#D9E0E8]/45">
          ··· {preview.omitted.toLocaleString()} packets omitted from preview ···
        </div>
      )}
      {preview.tail.map((c) => (
        <div
          key={`t-${c.seq}`}
          className="flex items-start justify-between gap-3 rounded border border-[#315D91]/25 bg-[#030509] px-3 py-2"
        >
          <span className="break-all text-[#D9E0E8]/90">
            <span className="text-[#C8A96B]">CD|</span>
            <span className="text-[#8AB4F8]">
              {String(c.seq).padStart(5, "0")}/{String(c.total).padStart(5, "0")}
            </span>
            <span className="text-[#C8A96B]">|</span>
            <span className="text-[#A78BFA]">{c.crcHex}</span>
            <span className="text-[#C8A96B]">|</span>
            <span className="text-[#D9E0E8]/75">{c.payload}</span>
          </span>
          <span className="shrink-0 text-[11px] text-[#D9E0E8]/45">{c.length}c</span>
        </div>
      ))}
    </div>
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>("mission");
  const [scrollProgress, setScrollProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      if (docHeight <= 0) {
        setScrollProgress(0);
        return;
      }
      setScrollProgress(Math.min(1, Math.max(0, window.scrollY / docHeight)));
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Active session shared between Create -> Chunk -> Reassemble
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeSha256, setActiveSha256] = useState<string>("");

  // Demo tab state
  const [demoLatent, setDemoLatent] = useState(8);
  const [demoHidden, setDemoHidden] = useState(16);
  const [demoLossRate, setDemoLossRate] = useState(0);
  const [demoSeed, setDemoSeed] = useState(42);
  const [demoResult, setDemoResult] = useState<DemoResponse | null>(null);
  const [archive, setArchive] = useState<ArchiveResponse | null>(null);

  // Create tab state
  const [createLatent, setCreateLatent] = useState(16);
  const [createHidden, setCreateHidden] = useState(32);
  const [createSeed, setCreateSeed] = useState(123);
  const [createResult, setCreateResult] = useState<CreateResponse | null>(null);
  const [regenSeed, setRegenSeed] = useState(999);
  const [regenPng, setRegenPng] = useState<string | null>(null);

  // Chunk tab state
  const [chunkSource, setChunkSource] = useState<"session" | "text">("text");
  const [chunkModelId, setChunkModelId] = useState("dynasty-tiny-v1");
  const [chunkText, setChunkText] = useState(
    "Cloud Dynasty Model Weights Test — offline AI distribution over 160-char SMS packets."
  );
  const [includeParity, setIncludeParity] = useState(true);
  const [chunkResult, setChunkResult] = useState<ChunkResponse | null>(null);

  // Reassemble tab state
  const [reassembleMode, setReassembleMode] = useState<"session" | "paste">("paste");
  const [pasteSms, setPasteSms] = useState("");
  const [expectedSha, setExpectedSha] = useState("");
  const [dropSeq, setDropSeq] = useState(0);
  const [corruptSeq, setCorruptSeq] = useState(0);
  const [reassembleResult, setReassembleResult] = useState<ReassembleResponse | null>(null);

  // Estimator state
  const [estSizeKb, setEstSizeKb] = useState(840);
  const [estRatio, setEstRatio] = useState(0.6);
  const [estimate, setEstimate] = useState<SmsEstimate | null>(null);

  // Test suite state
  const [testSuite, setTestSuite] = useState<TestSuiteSummary | null>(null);

  useEffect(() => {
    fetch("/api/demo-archive")
      .then((r) => r.json())
      .then((data: ArchiveResponse) => setArchive(data))
      .catch(() => {});
  }, []);

  async function runDemo() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          latentDim: demoLatent,
          hidden: demoHidden,
          lossRate: demoLossRate,
          sampleSeed: demoSeed,
          seed: 42,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Demo failed");
      setDemoResult(data);
      setActiveSessionId(data.sessionId);
      setActiveSha256(data.report.model.sha256);
      setExpectedSha(data.report.model.sha256);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Demo failed");
    } finally {
      setLoading(false);
    }
  }

  async function runCreate() {
    setLoading(true);
    setError(null);
    setRegenPng(null);
    try {
      const res = await fetch("/api/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          latentDim: createLatent,
          hidden: createHidden,
          sampleSeed: createSeed,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Model creation failed");
      setCreateResult(data);
      setActiveSessionId(data.sessionId);
      setActiveSha256(data.metadata.sha256);
      setExpectedSha(data.metadata.sha256);
      setChunkSource("session");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Model creation failed");
    } finally {
      setLoading(false);
    }
  }

  async function runRegenerate() {
    if (!createResult) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: createResult.sessionId, seed: regenSeed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Inference failed");
      setRegenPng(data.pngDataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Inference failed");
    } finally {
      setLoading(false);
    }
  }

  async function runChunk() {
    setLoading(true);
    setError(null);
    try {
      const payload =
        chunkSource === "session" && activeSessionId
          ? { sessionId: activeSessionId, modelId: chunkModelId, includeParity }
          : { payloadText: chunkText, modelId: chunkModelId, includeParity };
      const res = await fetch("/api/chunk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Chunking failed");
      setChunkResult(data);
      setActiveSessionId(data.sessionId);
      setActiveSha256(data.manifest.sha256);
      setExpectedSha(data.manifest.sha256);
      if (data.allSmsInline) {
        setPasteSms(data.allSmsInline);
        setReassembleMode("paste");
      } else {
        setReassembleMode("session");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Chunking failed");
    } finally {
      setLoading(false);
    }
  }

  async function runReassemble() {
    setLoading(true);
    setError(null);
    try {
      const payload =
        reassembleMode === "session" && activeSessionId
          ? {
              sessionId: activeSessionId,
              expectedSha256: expectedSha,
              dropSeq,
              corruptSeq,
              inferenceSeed: 42,
            }
          : {
              smsText: pasteSms,
              expectedSha256: expectedSha,
              inferenceSeed: 42,
            };
      const res = await fetch("/api/reassemble", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data: ReassembleResponse = await res.json();
      setReassembleResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reassembly failed");
    } finally {
      setLoading(false);
    }
  }

  async function runEstimate() {
    try {
      const res = await fetch("/api/estimate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileSizeBytes: estSizeKb * 1024, compressionRatio: estRatio }),
      });
      const data = await res.json();
      setEstimate(data);
    } catch {
      // ignore
    }
  }

  async function runTests() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/tests", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Test execution failed");
      setTestSuite(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Test execution failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#030509] text-[#D9E0E8]">
      {/* Celestial hairline scroll progress indicator (compositor-only scaleX) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed top-0 right-0 left-0 z-50 h-[2px] origin-left bg-[linear-gradient(90deg,#315D91,#AAB7C8,#C8A96B)]"
        style={{ transform: `scaleX(${scrollProgress})` }}
      />

      {/* Subtle atmospheric cosmic backdrop */}
      <div className="cd-cosmic-backdrop pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(49,93,145,0.18),_transparent_56%),radial-gradient(ellipse_at_bottom_right,_rgba(101,80,160,0.12),_transparent_50%)]" />

      {/* Transparent Midnight Glass Top Bar — Clean 3-Zone Contract */}
      <header className="cd-glass-header sticky top-0 z-40">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-10">
          {/* Zone 1: Custom Silver-White Wordmark & Emblem */}
          <button
            onClick={() => {
              setActiveTab("mission");
              setError(null);
            }}
            className="group flex shrink-0 items-center gap-3 whitespace-nowrap"
          >
            <DynastyEmblem size={28} />
            <span className="font-display text-lg font-medium tracking-[0.22em] text-[#F4F3EF] uppercase whitespace-nowrap">
              Cloud Dynasty
            </span>
          </button>

          {/* Zone 2: Minimal Editorial Navigation (Space Grotesk) */}
          <nav className="hidden items-center gap-7 md:flex">
            {PRIMARY_NAV.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  data-active={isActive}
                  onClick={() => {
                    setActiveTab(item.id);
                    setError(null);
                  }}
                  className={`cd-nav-link shrink-0 text-[13px] tracking-[0.06em] whitespace-nowrap ${
                    isActive ? "text-[#F4F3EF]" : "text-[#AAB7C8] hover:text-[#F4F3EF]"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Metallic Outline Action */}
          <button
            onClick={() => {
              setActiveTab("tests");
              setError(null);
            }}
            className="cd-btn-metallic shrink-0 rounded-[10px] px-4 py-2 font-nav text-xs font-medium tracking-[0.08em] whitespace-nowrap"
          >
            Run Tests
          </button>
        </div>
      </header>

      <div className="relative mx-auto max-w-[1440px] px-4 py-10 sm:px-6 lg:px-10">
        {/* Editorial Entrance Masthead */}
        <section className="cd-fade-in mb-8 border-b border-[#252F3D] pb-7">
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
            <div>
              <p className="font-mono text-[11px] tracking-[0.24em] text-[#C8A96B] uppercase">
                Cloud Dynasty · Model Courier
              </p>
              <h1 className="mt-2 font-display text-4xl leading-[1.08] font-medium tracking-tight text-[#F4F3EF] sm:text-5xl">
                Beyond Boundaries, Beyond Time.
              </h1>
              <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-[#929CAB]">
                <span className="font-editorial text-lg text-[#D9E0E8] italic">
                  Infinite Possibilities, One Eternal Dynasty.
                </span>{" "}
                Compress, authenticate, split into ≤160-character SMS packets, verify integrity,
                and run offline AI inference.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-[#929CAB]">
              <span>CD| v1</span>
              <span aria-hidden="true">·</span>
              <span>CF| LT Fountain</span>
              <span aria-hidden="true">·</span>
              <span>CD2| v2</span>
              <span aria-hidden="true">·</span>
              <span>RS GF(2⁸)</span>
              {activeSessionId && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#C8A96B]">SHA {activeSha256.slice(0, 10)}…</span>
                </>
              )}
            </div>
          </div>

          {/* Workspace Underline Tabs (Clean Typography — Zero Pill Clutter) */}
          <nav
            aria-label="Model Courier workspace"
            className="mt-7 flex flex-wrap gap-x-6 gap-y-2 border-t border-[#252F3D]/70 pt-4"
          >
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  data-active={isActive}
                  onClick={() => {
                    setActiveTab(tab.id);
                    setError(null);
                  }}
                  className={`cd-nav-link pb-1.5 text-xs tracking-[0.04em] whitespace-nowrap ${
                    isActive
                      ? "font-medium text-[#C8A96B]"
                      : "text-[#929CAB] hover:text-[#F4F3EF]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </section>

        {error && (
          <div className="mb-6 flex items-start gap-2.5 rounded-[12px] border border-red-500/40 bg-red-950/30 px-4 py-3 text-sm text-red-200">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <span>{error}</span>
          </div>
        )}

        {/* WORKSPACE & BRAND VIEWS */}
        <div className="cd-fade-in">
          {activeTab === "mission" && <SlowSpeedMission />}
          {activeTab === "registry" && <RegistryAndOptimizer />}
          {activeTab === "security" && <SecurityCenter />}
          {activeTab === "analytics" && <AnalyticsAndAudit />}
          {activeTab === "lab" && <AdvancedLab />}
          {activeTab === "brand" && (
            <DynastyBrandView
              onNavigate={(target) => {
                setActiveTab(target);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            />
          )}
        </div>

        {/* TAB 1: END-TO-END DEMO */}
        {activeTab === "demo" && (
          <div className="space-y-6">
            <section className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/80 p-5 sm:p-6">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-2xl font-medium text-[#D9E0E8]">
                    6-Step End-to-End Pipeline
                  </h2>
                  <p className="mt-1 text-xs text-[#D9E0E8]/60">
                    Equivalent to <code className="text-[#C8A96B]">courier_cli.py demo</code>:
                    create → estimate → chunk → simulate loss → reassemble → inference.
                  </p>
                </div>
                <button
                  onClick={runDemo}
                  disabled={loading}
                  className="inline-flex items-center justify-center gap-2 rounded-md border border-[#C8A96B] bg-[#C8A96B] px-4 py-2 text-xs font-semibold tracking-wide text-[#030509] transition hover:bg-[#d6ba80] disabled:opacity-50"
                >
                  {loading ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  Run Full Demo
                </button>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                <label className="block">
                  <span className="text-[11px] font-medium text-[#D9E0E8]/65">Latent Dim</span>
                  <input
                    type="number"
                    min={2}
                    max={32}
                    value={demoLatent}
                    onChange={(e) => setDemoLatent(Number(e.target.value))}
                    className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] px-3 py-1.5 font-mono text-xs text-[#D9E0E8] focus:border-[#C8A96B] focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-medium text-[#D9E0E8]/65">Hidden Units</span>
                  <input
                    type="number"
                    min={4}
                    max={64}
                    value={demoHidden}
                    onChange={(e) => setDemoHidden(Number(e.target.value))}
                    className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] px-3 py-1.5 font-mono text-xs text-[#D9E0E8] focus:border-[#C8A96B] focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-medium text-[#D9E0E8]/65">
                    Simulated Loss ({Math.round(demoLossRate * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={0.5}
                    step={0.05}
                    value={demoLossRate}
                    onChange={(e) => setDemoLossRate(Number(e.target.value))}
                    className="mt-2.5 w-full accent-[#C8A96B]"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-medium text-[#D9E0E8]/65">Inference Seed</span>
                  <input
                    type="number"
                    value={demoSeed}
                    onChange={(e) => setDemoSeed(Number(e.target.value))}
                    className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] px-3 py-1.5 font-mono text-xs text-[#D9E0E8] focus:border-[#C8A96B] focus:outline-none"
                  />
                </label>
              </div>
            </section>

            {demoResult && (
              <>
                {/* Metrics */}
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  <div className="rounded-lg border border-[#D9E0E8]/10 bg-[#080F1D]/70 p-4">
                    <div className="text-[11px] text-[#D9E0E8]/55">Model Size</div>
                    <div className="mt-1 font-mono text-lg font-medium text-[#D9E0E8]">
                      {formatBytes(demoResult.report.model.sizeBytes)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#D9E0E8]/45">
                      {demoResult.report.model.params.toLocaleString()} params
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#D9E0E8]/10 bg-[#080F1D]/70 p-4">
                    <div className="text-[11px] text-[#D9E0E8]/55">SMS Packets</div>
                    <div className="mt-1 font-mono text-lg font-medium text-[#C8A96B]">
                      {demoResult.report.transfer.totalChunks.toLocaleString()}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#D9E0E8]/45">
                      Ratio {(demoResult.report.transfer.compressionRatio * 100).toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#D9E0E8]/10 bg-[#080F1D]/70 p-4">
                    <div className="text-[11px] text-[#D9E0E8]/55">SHA-256 Integrity</div>
                    <div className="mt-1 flex items-center gap-1.5 font-mono text-lg font-medium text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" />
                      {demoResult.report.transfer.integrity ? "PASS" : "FAIL"}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-[#D9E0E8]/45">
                      {demoResult.report.transfer.sha256.slice(0, 12)}…
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#D9E0E8]/10 bg-[#080F1D]/70 p-4">
                    <div className="text-[11px] text-[#D9E0E8]/55">Est. Time @ 1 SMS/s</div>
                    <div className="mt-1 font-mono text-lg font-medium text-[#D9E0E8]">
                      {(demoResult.report.transfer.totalChunks / 60).toFixed(1)} min
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#D9E0E8]/45">
                      {(demoResult.report.transfer.totalChunks / 3600).toFixed(2)} hours
                    </div>
                  </div>
                </div>

                <div className="grid gap-6 lg:grid-cols-3">
                  {/* Steps log */}
                  <div className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/80 p-5 lg:col-span-2">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-xl font-medium text-[#D9E0E8]">Execution Trace</h3>
                      <a
                        href={`/api/sessions/${demoResult.sessionId}/sms`}
                        className="inline-flex items-center gap-1.5 rounded border border-[#315D91]/50 bg-[#315D91]/20 px-2.5 py-1 text-[11px] font-medium text-[#D9E0E8] hover:border-[#C8A96B]/60"
                      >
                        <Download className="h-3 w-3" />
                        Download all_sms.txt
                      </a>
                    </div>
                    <div className="space-y-2.5">
                      {demoResult.steps.map((s) => (
                        <div
                          key={s.step}
                          className="rounded border border-[#D9E0E8]/8 bg-[#030509] px-3.5 py-2.5"
                        >
                          <div className="flex items-center gap-2 text-xs font-medium text-[#C8A96B]">
                            <span className="font-mono">[{s.step}]</span>
                            <span className="text-[#D9E0E8]">{s.title}</span>
                          </div>
                          <p className="mt-1 font-mono text-[11px] text-[#D9E0E8]/70">{s.output}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Original vs Recovered Image */}
                  <div className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/80 p-5">
                    <h3 className="mb-3 text-xl font-medium text-[#D9E0E8]">Inference Check</h3>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <img
                          src={demoResult.originalPngDataUrl}
                          alt="Original model output"
                          className="pixelated aspect-square w-full rounded border border-[#D9E0E8]/15"
                        />
                        <p className="mt-1.5 text-center font-mono text-[10px] text-[#D9E0E8]/60">
                          ORIGINAL (64×64)
                        </p>
                      </div>
                      <div>
                        <img
                          src={demoResult.recoveredPngDataUrl}
                          alt="Recovered model output"
                          className="pixelated aspect-square w-full rounded border border-[#C8A96B]/40"
                        />
                        <p className="mt-1.5 text-center font-mono text-[10px] text-[#C8A96B]">
                          RECOVERED (64×64)
                        </p>
                      </div>
                    </div>
                    <p className="mt-3 text-xs text-[#D9E0E8]/60">
                      Identical pixel output confirms lossless weight transmission across the
                      simulated SMS channel.
                    </p>
                  </div>
                </div>

                {/* SMS Packet Preview */}
                <section className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/80 p-5">
                  <h3 className="mb-3 text-xl font-medium text-[#D9E0E8]">SMS Packet Preview</h3>
                  <SmsPacketList preview={demoResult.preview} />
                </section>
              </>
            )}

            {/* Imported repository demo_run archive */}
            {archive?.available && (
              <section className="rounded-lg border border-[#6550A0]/30 bg-[#080F1D]/60 p-5">
                <div className="mb-3 flex items-center gap-2">
                  <Archive className="h-4 w-4 text-[#C8A96B]" />
                  <h3 className="text-xl font-medium text-[#D9E0E8]">
                    Imported Repository Snapshot (<span className="font-mono text-sm">demo_run/</span>)
                  </h3>
                </div>
                {archive.report && (
                  <div className="mb-4 grid grid-cols-2 gap-3 font-mono text-xs sm:grid-cols-4">
                    <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
                      <div className="text-[10px] text-[#D9E0E8]/50">MODEL SIZE</div>
                      <div className="mt-1 text-[#D9E0E8]">
                        {archive.report.model_size?.toLocaleString()} B
                      </div>
                    </div>
                    <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
                      <div className="text-[10px] text-[#D9E0E8]/50">TOTAL CHUNKS</div>
                      <div className="mt-1 text-[#C8A96B]">
                        {archive.report.chunks?.toLocaleString()} SMS
                      </div>
                    </div>
                    <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
                      <div className="text-[10px] text-[#D9E0E8]/50">INTEGRITY</div>
                      <div className="mt-1 text-emerald-400">
                        {archive.report.integrity ? "VERIFIED" : "FAILED"}
                      </div>
                    </div>
                    <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
                      <div className="text-[10px] text-[#D9E0E8]/50">SHA-256</div>
                      <div className="mt-1 truncate text-[#D9E0E8]/80">
                        {archive.report.sha256}
                      </div>
                    </div>
                  </div>
                )}
                {archive.sampleChunks.length > 0 && (
                  <div className="space-y-1.5 font-mono text-xs">
                    {archive.sampleChunks.map((c) => (
                      <div
                        key={c.file}
                        className="flex flex-col justify-between gap-1 rounded border border-[#D9E0E8]/10 bg-[#030509] px-3 py-2 sm:flex-row sm:items-center"
                      >
                        <span className="break-all text-[#D9E0E8]/80">{c.rawSms}</span>
                        <span className="shrink-0 text-[10px] text-[#D9E0E8]/45">
                          {c.file} ({c.length}c)
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {/* TAB 2: CREATE MODEL */}
        {activeTab === "create" && (
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/80 p-6">
              <h2 className="text-2xl font-medium text-[#D9E0E8]">Create TinyImageGen Model</h2>
              <p className="mt-1 text-xs text-[#D9E0E8]/60">
                Equivalent to <code className="text-[#C8A96B]">courier_cli.py create</code>.
                Builds a seeded Xavier-initialized MLP mapping latent vector → 64×64 RGB image.
              </p>

              <div className="mt-5 grid grid-cols-3 gap-3">
                <label className="block">
                  <span className="text-[11px] text-[#D9E0E8]/65">Latent Dim</span>
                  <input
                    type="number"
                    min={2}
                    max={64}
                    value={createLatent}
                    onChange={(e) => setCreateLatent(Number(e.target.value))}
                    className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] px-3 py-1.5 font-mono text-xs text-[#D9E0E8]"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#D9E0E8]/65">Hidden Dim</span>
                  <input
                    type="number"
                    min={4}
                    max={128}
                    value={createHidden}
                    onChange={(e) => setCreateHidden(Number(e.target.value))}
                    className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] px-3 py-1.5 font-mono text-xs text-[#D9E0E8]"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#D9E0E8]/65">Sample Seed</span>
                  <input
                    type="number"
                    value={createSeed}
                    onChange={(e) => setCreateSeed(Number(e.target.value))}
                    className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] px-3 py-1.5 font-mono text-xs text-[#D9E0E8]"
                  />
                </label>
              </div>

              <button
                onClick={runCreate}
                disabled={loading}
                className="mt-5 inline-flex items-center gap-2 rounded-md border border-[#C8A96B] bg-[#C8A96B] px-4 py-2 text-xs font-semibold text-[#030509] hover:bg-[#d6ba80] disabled:opacity-50"
              >
                <Box className="h-3.5 w-3.5" />
                Generate Weights
              </button>

              {createResult && (
                <div className="mt-6 space-y-4">
                  <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-4 font-mono text-xs">
                    <div className="grid grid-cols-2 gap-y-2">
                      <span className="text-[#D9E0E8]/50">Architecture:</span>
                      <span>{createResult.metadata.architecture}</span>
                      <span className="text-[#D9E0E8]/50">Parameters:</span>
                      <span>{createResult.metadata.params.toLocaleString()}</span>
                      <span className="text-[#D9E0E8]/50">Serialized Size:</span>
                      <span>{formatBytes(createResult.metadata.sizeBytes)}</span>
                      <span className="text-[#D9E0E8]/50">Est. SMS Count:</span>
                      <span className="text-[#C8A96B]">
                        ~{createResult.estimate.smsCount.toLocaleString()}
                      </span>
                      <span className="text-[#D9E0E8]/50">SHA-256:</span>
                      <span className="break-all text-[11px]">{createResult.metadata.sha256}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4">
                    <div>
                      <img
                        src={createResult.samplePngDataUrl}
                        alt="Generated sample"
                        className="pixelated h-28 w-28 rounded border border-[#D9E0E8]/15"
                      />
                      <div className="mt-1 text-center font-mono text-[10px] text-[#D9E0E8]/55">
                        seed={createSeed}
                      </div>
                    </div>
                    {regenPng && (
                      <div>
                        <img
                          src={regenPng}
                          alt="Regenerated sample"
                          className="pixelated h-28 w-28 rounded border border-[#C8A96B]/40"
                        />
                        <div className="mt-1 text-center font-mono text-[10px] text-[#C8A96B]">
                          seed={regenSeed}
                        </div>
                      </div>
                    )}
                    <div className="flex flex-col gap-2">
                      <label className="text-[11px] text-[#D9E0E8]/60">
                        Test another seed:
                        <input
                          type="number"
                          value={regenSeed}
                          onChange={(e) => setRegenSeed(Number(e.target.value))}
                          className="ml-2 w-20 rounded border border-[#D9E0E8]/15 bg-[#030509] px-2 py-1 font-mono text-xs"
                        />
                      </label>
                      <button
                        onClick={runRegenerate}
                        className="rounded border border-[#315D91]/60 bg-[#315D91]/20 px-3 py-1.5 text-xs font-medium text-[#D9E0E8] hover:border-[#C8A96B]/60"
                      >
                        Run Inference
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* SMS Bandwidth Estimator */}
            <section className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/80 p-6">
              <h2 className="text-2xl font-medium text-[#D9E0E8]">SMS Transfer Estimator</h2>
              <p className="mt-1 text-xs text-[#D9E0E8]/60">
                Compute theoretical message count and transmit time at 1 SMS/second for any model
                checkpoint size.
              </p>

              <div className="mt-5 grid grid-cols-2 gap-4">
                <label className="block">
                  <span className="text-[11px] text-[#D9E0E8]/65">File Size (KB)</span>
                  <input
                    type="number"
                    min={1}
                    value={estSizeKb}
                    onChange={(e) => setEstSizeKb(Number(e.target.value))}
                    className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] px-3 py-1.5 font-mono text-xs text-[#D9E0E8]"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#D9E0E8]/65">
                    Compression Ratio ({Math.round(estRatio * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0.1}
                    max={1.0}
                    step={0.05}
                    value={estRatio}
                    onChange={(e) => setEstRatio(Number(e.target.value))}
                    className="mt-2.5 w-full accent-[#C8A96B]"
                  />
                </label>
              </div>

              <button
                onClick={runEstimate}
                className="mt-5 inline-flex items-center gap-2 rounded-md border border-[#315D91]/70 bg-[#315D91]/25 px-4 py-2 text-xs font-medium text-[#D9E0E8] hover:border-[#C8A96B]/70"
              >
                <Activity className="h-3.5 w-3.5" />
                Calculate Estimate
              </button>

              {estimate && (
                <div className="mt-6 rounded border border-[#D9E0E8]/10 bg-[#030509] p-4 font-mono text-xs">
                  <div className="grid grid-cols-2 gap-y-2.5">
                    <span className="text-[#D9E0E8]/50">Original Bytes:</span>
                    <span>{estimate.originalBytes.toLocaleString()} B</span>
                    <span className="text-[#D9E0E8]/50">Est. Compressed:</span>
                    <span>{estimate.estCompressed.toLocaleString()} B</span>
                    <span className="text-[#D9E0E8]/50">Est. Base64 Length:</span>
                    <span>{estimate.estB64.toLocaleString()} chars</span>
                    <span className="text-[#D9E0E8]/50">SMS Packets Required:</span>
                    <span className="text-[#C8A96B]">{estimate.smsCount.toLocaleString()}</span>
                    <span className="text-[#D9E0E8]/50">Time @ 1 SMS/sec:</span>
                    <span>{estimate.estTimeHoursAt1SmsPerSec.toFixed(2)} hours</span>
                  </div>
                  <p className="mt-3 border-t border-[#D9E0E8]/10 pt-2.5 font-sans text-[11px] text-[#D9E0E8]/55">
                    {estimate.note}
                  </p>
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 3: CHUNK TO SMS */}
        {activeTab === "chunk" && (
          <div className="space-y-6">
            <section className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/80 p-6">
              <h2 className="text-2xl font-medium text-[#D9E0E8]">Chunk Data into SMS Packets</h2>
              <p className="mt-1 text-xs text-[#D9E0E8]/60">
                Equivalent to <code className="text-[#C8A96B]">courier_cli.py chunk</code>. zlib
                level-9 compression, Base64 encoding, 128-char payload ceiling, IEEE CRC-32 per
                packet.
              </p>

              <div className="mt-5 flex flex-wrap gap-3">
                <button
                  onClick={() => setChunkSource("text")}
                  className={`rounded border px-3 py-1.5 text-xs ${
                    chunkSource === "text"
                      ? "border-[#C8A96B] bg-[#C8A96B]/15 text-[#C8A96B]"
                      : "border-[#D9E0E8]/15 text-[#D9E0E8]/70"
                  }`}
                >
                  Custom Text / Weights Payload
                </button>
                <button
                  onClick={() => setChunkSource("session")}
                  disabled={!activeSessionId}
                  className={`rounded border px-3 py-1.5 text-xs disabled:opacity-40 ${
                    chunkSource === "session"
                      ? "border-[#C8A96B] bg-[#C8A96B]/15 text-[#C8A96B]"
                      : "border-[#D9E0E8]/15 text-[#D9E0E8]/70"
                  }`}
                >
                  Active Model Session {activeSessionId ? `(${activeSha256.slice(0, 8)}…)` : ""}
                </button>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="text-[11px] text-[#D9E0E8]/65">Model ID</span>
                  <input
                    type="text"
                    value={chunkModelId}
                    onChange={(e) => setChunkModelId(e.target.value)}
                    className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] px-3 py-1.5 font-mono text-xs text-[#D9E0E8]"
                  />
                </label>
                <label className="flex items-center gap-2 pt-5 text-xs text-[#D9E0E8]/80">
                  <input
                    type="checkbox"
                    checked={includeParity}
                    onChange={(e) => setIncludeParity(e.target.checked)}
                    className="accent-[#C8A96B]"
                  />
                  Generate XOR parity demonstration packets (10% ratio)
                </label>
              </div>

              {chunkSource === "text" && (
                <label className="mt-4 block">
                  <span className="text-[11px] text-[#D9E0E8]/65">Payload Text</span>
                  <textarea
                    rows={4}
                    value={chunkText}
                    onChange={(e) => setChunkText(e.target.value)}
                    className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] p-3 font-mono text-xs text-[#D9E0E8] focus:border-[#C8A96B] focus:outline-none"
                  />
                </label>
              )}

              <button
                onClick={runChunk}
                disabled={loading}
                className="mt-5 inline-flex items-center gap-2 rounded-md border border-[#C8A96B] bg-[#C8A96B] px-4 py-2 text-xs font-semibold text-[#030509] hover:bg-[#d6ba80] disabled:opacity-50"
              >
                <Layers className="h-3.5 w-3.5" />
                Encode &amp; Chunk
              </button>
            </section>

            {chunkResult && (
              <section className="space-y-4 rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/80 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xl font-medium text-[#D9E0E8]">
                      Transfer Manifest · {chunkResult.manifest.totalChunks.toLocaleString()} Packets
                    </h3>
                    <p className="font-mono text-[11px] text-[#D9E0E8]/55">
                      {formatBytes(chunkResult.manifest.originalSize)} →{" "}
                      {formatBytes(chunkResult.manifest.compressedSize)} compressed (
                      {(chunkResult.compressionRatio * 100).toFixed(1)}%) · SHA-256:{" "}
                      {chunkResult.manifest.sha256.slice(0, 20)}…
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <a
                      href={`/api/sessions/${chunkResult.sessionId}/sms`}
                      className="inline-flex items-center gap-1.5 rounded border border-[#315D91]/60 bg-[#315D91]/20 px-3 py-1.5 text-xs font-medium text-[#D9E0E8]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      all_sms.txt
                    </a>
                    <button
                      onClick={() => setActiveTab("reassemble")}
                      className="rounded border border-[#C8A96B]/70 bg-[#C8A96B]/15 px-3 py-1.5 text-xs font-medium text-[#C8A96B]"
                    >
                      Send to Reassembler →
                    </button>
                  </div>
                </div>

                <SmsPacketList preview={chunkResult.preview} />

                {chunkResult.parityPreview.length > 0 && (
                  <div className="pt-2">
                    <h4 className="mb-2 text-xs font-medium text-[#A78BFA]">
                      XOR Parity Packets ({chunkResult.parityCount} generated, seq ≥ 100001)
                    </h4>
                    <SmsPacketList
                      preview={{ head: chunkResult.parityPreview, tail: [], omitted: 0 }}
                    />
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {/* TAB 4: REASSEMBLE & VERIFY */}
        {activeTab === "reassemble" && (
          <div className="space-y-6">
            <section className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/80 p-6">
              <h2 className="text-2xl font-medium text-[#D9E0E8]">
                Reassemble &amp; Verify Integrity
              </h2>
              <p className="mt-1 text-xs text-[#D9E0E8]/60">
                Equivalent to <code className="text-[#C8A96B]">courier_cli.py reassemble</code>.
                Validates sequence completeness, per-chunk CRC-32, zlib decompression, and SHA-256.
              </p>

              <div className="mt-5 flex flex-wrap gap-3">
                <button
                  onClick={() => setReassembleMode("paste")}
                  className={`rounded border px-3 py-1.5 text-xs ${
                    reassembleMode === "paste"
                      ? "border-[#C8A96B] bg-[#C8A96B]/15 text-[#C8A96B]"
                      : "border-[#D9E0E8]/15 text-[#D9E0E8]/70"
                  }`}
                >
                  Paste SMS Lines
                </button>
                <button
                  onClick={() => setReassembleMode("session")}
                  disabled={!activeSessionId}
                  className={`rounded border px-3 py-1.5 text-xs disabled:opacity-40 ${
                    reassembleMode === "session"
                      ? "border-[#C8A96B] bg-[#C8A96B]/15 text-[#C8A96B]"
                      : "border-[#D9E0E8]/15 text-[#D9E0E8]/70"
                  }`}
                >
                  Use Active Session Stream
                </button>
              </div>

              <label className="mt-4 block">
                <span className="text-[11px] text-[#D9E0E8]/65">Expected SHA-256 (optional)</span>
                <input
                  type="text"
                  value={expectedSha}
                  onChange={(e) => setExpectedSha(e.target.value)}
                  placeholder="Hex digest for cryptographic comparison"
                  className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] px-3 py-1.5 font-mono text-xs text-[#D9E0E8]"
                />
              </label>

              {reassembleMode === "paste" ? (
                <label className="mt-4 block">
                  <span className="text-[11px] text-[#D9E0E8]/65">
                    SMS Packets (one <code>CD|seq/total|CRC32|payload</code> per line)
                  </span>
                  <textarea
                    rows={6}
                    value={pasteSms}
                    onChange={(e) => setPasteSms(e.target.value)}
                    placeholder="CD|00001/00001|A1B2C3D4|..."
                    className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] p-3 font-mono text-xs text-[#D9E0E8] focus:border-[#C8A96B] focus:outline-none"
                  />
                </label>
              ) : (
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-[11px] text-[#D9E0E8]/65">
                      Fault Test: Drop Chunk Seq # (0 = none)
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={dropSeq}
                      onChange={(e) => setDropSeq(Number(e.target.value))}
                      className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] px-3 py-1.5 font-mono text-xs text-[#D9E0E8]"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-[#D9E0E8]/65">
                      Fault Test: Corrupt CRC Payload Seq # (0 = none)
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={corruptSeq}
                      onChange={(e) => setCorruptSeq(Number(e.target.value))}
                      className="mt-1 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] px-3 py-1.5 font-mono text-xs text-[#D9E0E8]"
                    />
                  </label>
                </div>
              )}

              <button
                onClick={runReassemble}
                disabled={loading}
                className="mt-5 inline-flex items-center gap-2 rounded-md border border-[#C8A96B] bg-[#C8A96B] px-4 py-2 text-xs font-semibold text-[#030509] hover:bg-[#d6ba80] disabled:opacity-50"
              >
                <FileCheck className="h-3.5 w-3.5" />
                Reassemble &amp; Verify
              </button>
            </section>

            {reassembleResult && (
              <section
                className={`rounded-lg border p-6 ${
                  reassembleResult.success
                    ? "border-emerald-500/40 bg-[#080F1D]/80"
                    : "border-red-500/40 bg-red-950/20"
                }`}
              >
                {!reassembleResult.success ? (
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
                    <div>
                      <h3 className="text-xl font-medium text-red-300">Reassembly Rejected</h3>
                      <p className="mt-1 font-mono text-xs text-red-200/85">
                        {reassembleResult.error}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 text-emerald-400">
                      <CheckCircle2 className="h-5 w-5" />
                      <h3 className="text-xl font-medium text-[#D9E0E8]">
                        Reassembly Verified
                      </h3>
                    </div>

                    <div className="grid gap-3 font-mono text-xs sm:grid-cols-4">
                      <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
                        <div className="text-[10px] text-[#D9E0E8]/50">CHUNKS</div>
                        <div className="mt-1">
                          {reassembleResult.stats?.receivedChunks} /{" "}
                          {reassembleResult.stats?.totalChunks}
                        </div>
                      </div>
                      <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
                        <div className="text-[10px] text-[#D9E0E8]/50">RECOVERED SIZE</div>
                        <div className="mt-1">
                          {formatBytes(reassembleResult.stats?.originalSize ?? 0)}
                        </div>
                      </div>
                      <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
                        <div className="text-[10px] text-[#D9E0E8]/50">SHA-256 MATCH</div>
                        <div
                          className={`mt-1 ${
                            reassembleResult.sha256Match === false
                              ? "text-red-400"
                              : "text-emerald-400"
                          }`}
                        >
                          {reassembleResult.sha256Match === null
                            ? "NO REF"
                            : reassembleResult.sha256Match
                              ? "MATCH"
                              : "MISMATCH"}
                        </div>
                      </div>
                      <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
                        <div className="text-[10px] text-[#D9E0E8]/50">PAYLOAD TYPE</div>
                        <div className="mt-1 text-[#C8A96B]">
                          {reassembleResult.isModel ? "TinyImageGen" : "Raw Bytes / Text"}
                        </div>
                      </div>
                    </div>

                    {reassembleResult.recoveredPngDataUrl && (
                      <div className="flex items-center gap-4 pt-2">
                        <img
                          src={reassembleResult.recoveredPngDataUrl}
                          alt="Recovered inference"
                          className="pixelated h-24 w-24 rounded border border-[#C8A96B]/40"
                        />
                        <div className="font-mono text-xs text-[#D9E0E8]/75">
                          <div>Loaded recovered weights into TinyImageGen</div>
                          {reassembleResult.modelMeta && (
                            <div className="mt-1 text-[#D9E0E8]/55">
                              latent={reassembleResult.modelMeta.latentDim}, hidden=
                              {reassembleResult.modelMeta.hidden}, params=
                              {reassembleResult.modelMeta.params.toLocaleString()}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {reassembleResult.decodedTextPreview !== null &&
                      !reassembleResult.isModel && (
                        <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3 font-mono text-xs text-[#D9E0E8]/85">
                          {reassembleResult.decodedTextPreview}
                        </div>
                      )}
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {/* TAB 5: PROTOCOL TEST SUITE */}
        {activeTab === "tests" && (
          <section className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/80 p-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-2xl font-medium text-[#D9E0E8]">
                  Protocol &amp; Model Test Suite
                </h2>
                <p className="mt-1 text-xs text-[#D9E0E8]/60">
                  Runs all 35 automated tests covering v1/v2 protocols, LT Fountain Codes,
                  Reed-Solomon GF(2⁸), delta compression, Int8 quantization, magnitude pruning,
                  streaming SMS framing, Ed25519, AES-256-GCM, replay/tamper rejection, durable
                  storage, persistent keystore, hardware bridge SDK, Bearer auth guard, and OpenAPI
                  3.1 readiness.
                </p>
              </div>
              <button
                onClick={runTests}
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-md border border-[#C8A96B] bg-[#C8A96B] px-4 py-2 text-xs font-semibold text-[#030509] hover:bg-[#d6ba80] disabled:opacity-50"
              >
                {loading ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Terminal className="h-3.5 w-3.5" />
                )}
                Run All 35 Tests
              </button>
            </div>

            {testSuite && (
              <div className="mt-6 space-y-4">
                <div className="flex flex-wrap items-center gap-4 font-mono text-xs">
                  <span className="text-emerald-400">
                    {testSuite.passed} / {testSuite.total} PASSED
                  </span>
                  {testSuite.failed > 0 && (
                    <span className="text-red-400">{testSuite.failed} FAILED</span>
                  )}
                  <span className="text-[#D9E0E8]/50">Duration: {testSuite.durationMs} ms</span>
                </div>

                <div className="divide-y divide-[#D9E0E8]/8 rounded border border-[#D9E0E8]/10 bg-[#030509]">
                  {testSuite.results.map((t) => (
                    <div
                      key={t.name}
                      className="flex flex-col justify-between gap-2 px-4 py-3 sm:flex-row sm:items-center"
                    >
                      <div className="flex items-start gap-2.5">
                        {t.passed ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                        ) : (
                          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                        )}
                        <div>
                          <div className="font-mono text-xs font-medium text-[#D9E0E8]">
                            {t.name}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-[#D9E0E8]/55">
                            {t.detail}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-[#D9E0E8]/45">
                        {t.durationMs} ms
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Signature Light Realm Contrast Band (shown across workspace views) */}
        {activeTab !== "brand" && (
          <section className="mt-16 overflow-hidden rounded-[16px] border border-[#D9E0E8]/60 bg-[#F4F3EF] px-6 py-12 text-[#080F1D] shadow-[0_20px_60px_#00000055] sm:px-12">
            <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
              <div className="max-w-2xl">
                <p className="font-mono text-[11px] tracking-[0.24em] text-[#315D91] uppercase">
                  A Different Dimension · 05
                </p>
                <h2 className="mt-2 font-display text-3xl font-medium text-[#030509] sm:text-4xl">
                  Not everything extraordinary lives in darkness.{" "}
                  <span className="font-editorial text-[#315D91] italic">
                    Some things are born in light.
                  </span>
                </h2>
                <p className="mt-2 text-sm text-[#080F1D]/70">
                  Explore the Seven Pillars, Celestial Sovereignty palette, permanent design tokens,
                  and the founding manifesto of Cloud Dynasty.
                </p>
              </div>
              <button
                onClick={() => {
                  setActiveTab("brand");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="inline-flex shrink-0 items-center gap-2 rounded-[10px] border border-[#080F1D] bg-[#080F1D] px-5 py-2.5 font-nav text-xs font-medium tracking-[0.12em] text-[#F4F3EF] uppercase transition hover:border-[#315D91] hover:bg-[#315D91] whitespace-nowrap"
              >
                Discover the Vision
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </section>
        )}

        {/* Monumental Cloud Dynasty Footer */}
        <footer className="mt-16 border-t border-[#252F3D] pt-14 pb-10">
          <div className="flex flex-col items-center text-center">
            <div className="group mb-5">
              <DynastyEmblem size={44} />
            </div>
            <div className="font-display text-4xl font-medium tracking-[0.22em] text-[#F4F3EF] uppercase sm:text-6xl">
              Cloud Dynasty
            </div>
            <p className="font-editorial mt-2 text-xl text-[#C8A96B] italic">
              Beyond Boundaries. Beyond Time.
            </p>
            <p className="mt-3 font-nav text-[11px] tracking-[0.2em] text-[#929CAB] uppercase">
              Built on Vision · United by Purpose · Defined by Infinity
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-x-8 gap-y-2 border-t border-[#252F3D]/70 pt-6 font-nav text-xs text-[#AAB7C8]">
              <button
                onClick={() => {
                  setActiveTab("mission");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="transition hover:text-[#F4F3EF]"
              >
                Model Courier
              </button>
              <button
                onClick={() => {
                  setActiveTab("security");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="transition hover:text-[#F4F3EF]"
              >
                Security &amp; Trust
              </button>
              <button
                onClick={() => {
                  setActiveTab("lab");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="transition hover:text-[#F4F3EF]"
              >
                Deployment Readiness
              </button>
              <button
                onClick={() => {
                  setActiveTab("brand");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="transition hover:text-[#F4F3EF]"
              >
                Brand Architecture
              </button>
              <a
                href="/api/v2/openapi.json"
                target="_blank"
                rel="noreferrer"
                className="transition hover:text-[#F4F3EF]"
              >
                OpenAPI 3.1
              </a>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
