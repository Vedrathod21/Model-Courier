import { useEffect, useState } from "react";
import {
  Database,
  Download,
  KeyRound,
  Plus,
  RadioTower,
  Shield,
  Trash2,
} from "lucide-react";

interface DeploymentStatus {
  storage: {
    mode: string;
    location: string;
    writable: boolean;
    lastSavedAt: string | null;
    sections: string[];
  };
  keystore: {
    senderSource: string;
    receiverSource: string;
    senderFingerprint: string;
    receiverFingerprint: string;
  };
  authGuardEnabled: boolean;
  rateLimit: {
    windowMs: number;
    maxPerMinute: number;
  };
  bridgesCount: number;
  trustProxy: boolean;
  environment: string;
}

interface TransportBridge {
  id: string;
  name: string;
  transport: string;
  endpointUrl: string;
  maxFrameBytes: number;
  status: string;
  createdAt: string;
  notes: string;
}

export default function DeploymentPanel() {
  const [status, setStatus] = useState<DeploymentStatus | null>(null);
  const [bridges, setBridges] = useState<TransportBridge[]>([]);
  const [bridgeName, setBridgeName] = useState("Village-SMS-Gateway");
  const [bridgeTransport, setBridgeTransport] = useState("sms-gateway");
  const [bridgeUrl, setBridgeUrl] = useState("https://gateway.local/v1/dispatch");
  const [bridgeError, setBridgeError] = useState<string | null>(null);
  const [envelopePreview, setEnvelopePreview] = useState<string | null>(null);

  async function refresh() {
    try {
      const [stRes, brRes] = await Promise.all([
        fetch("/api/v2/deployment/status"),
        fetch("/api/v2/bridges"),
      ]);
      if (stRes.ok) setStatus(await stRes.json());
      if (brRes.ok) {
        const data = await brRes.json();
        setBridges(Array.isArray(data.bridges) ? data.bridges : []);
      }
    } catch {
      // ignore transient load error
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function handleAddBridge() {
    setBridgeError(null);
    try {
      const res = await fetch("/api/v2/bridges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: bridgeName,
          transport: bridgeTransport,
          endpointUrl: bridgeUrl,
          maxFrameBytes: bridgeTransport === "sms-gateway" ? 160 : 240,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to register bridge");
      setBridgeName("");
      await refresh();
    } catch (err) {
      setBridgeError(err instanceof Error ? err.message : "Failed to register bridge");
    }
  }

  async function handleRemoveBridge(id: string) {
    try {
      const res = await fetch(`/api/v2/bridges/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.ok) await refresh();
    } catch {
      // ignore
    }
  }

  async function handlePreviewEnvelope() {
    setBridgeError(null);
    try {
      const res = await fetch("/api/v2/bridges/envelope", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transport: bridgeTransport,
          modelId: "mdl_tiny_lora_v1_2",
          frames: ["CD|00001/00002|9E9ADE62|eJxLtDK2qs60MrKq"],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to build envelope");
      setEnvelopePreview(JSON.stringify(data, null, 2));
    } catch (err) {
      setBridgeError(err instanceof Error ? err.message : "Failed to build envelope");
    }
  }

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-2">
      {/* Persistence, Keystore & Operational Hardening */}
      <section className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/85 p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.2em] text-[#C8A96B] uppercase">
            <Database className="h-3.5 w-3.5" />
            Deployment Readiness
          </div>
          <a
            href="/api/v2/state/export"
            className="inline-flex items-center gap-1.5 rounded border border-[#C8A96B]/50 bg-[#C8A96B]/15 px-2.5 py-1 text-[11px] font-medium text-[#C8A96B] hover:bg-[#C8A96B]/25"
          >
            <Download className="h-3 w-3" />
            Backup JSON
          </a>
        </div>

        <p className="mt-1.5 text-xs text-[#D9E0E8]/60">
          Atomic local persistence, persistent Ed25519/X25519 keystore, rate limiting, and optional
          Bearer token auth guard for production deployments.
        </p>

        {status && (
          <div className="mt-4 grid gap-2.5 font-mono text-[11px] sm:grid-cols-2">
            <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
              <div className="text-[10px] text-[#D9E0E8]/50">STORAGE DRIVER</div>
              <div className="mt-1 text-emerald-400">
                {status.storage.mode} {status.storage.writable ? "· writable" : "· read-only"}
              </div>
              <div className="mt-0.5 truncate text-[10px] text-[#D9E0E8]/45">
                {status.storage.location}
              </div>
            </div>
            <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
              <div className="flex items-center gap-1 text-[10px] text-[#D9E0E8]/50">
                <KeyRound className="h-3 w-3" />
                KEYSTORE SOURCE
              </div>
              <div className="mt-1 text-[#8AB4F8]">{status.keystore.senderSource}</div>
              <div className="mt-0.5 truncate text-[10px] text-[#D9E0E8]/45">
                Sender {status.keystore.senderFingerprint.slice(0, 12)}…
              </div>
            </div>
            <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
              <div className="flex items-center gap-1 text-[10px] text-[#D9E0E8]/50">
                <Shield className="h-3 w-3" />
                WRITE AUTH GUARD
              </div>
              <div
                className={`mt-1 ${
                  status.authGuardEnabled ? "text-emerald-400" : "text-amber-300"
                }`}
              >
                {status.authGuardEnabled ? "Bearer Required" : "Open (Dev Mode)"}
              </div>
              <div className="mt-0.5 text-[10px] text-[#D9E0E8]/45">
                Set COURIER_API_TOKEN in prod
              </div>
            </div>
            <div className="rounded border border-[#D9E0E8]/10 bg-[#030509] p-3">
              <div className="text-[10px] text-[#D9E0E8]/50">RATE LIMIT</div>
              <div className="mt-1 text-[#D9E0E8]">
                {status.rateLimit.maxPerMinute} req / min
              </div>
              <div className="mt-0.5 text-[10px] text-[#D9E0E8]/45">
                {status.storage.sections.length} persisted section(s)
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Pluggable Hardware Transport Bridges SDK */}
      <section className="rounded-lg border border-[#D9E0E8]/12 bg-[#080F1D]/85 p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.2em] text-[#A78BFA] uppercase">
            <RadioTower className="h-3.5 w-3.5" />
            Hardware Bridge SDK
          </div>
          <button
            onClick={handlePreviewEnvelope}
            className="rounded border border-[#315D91]/60 bg-[#315D91]/20 px-2.5 py-1 text-[11px] font-medium text-[#D9E0E8] hover:border-[#C8A96B]"
          >
            Preview Signed Envelope
          </button>
        </div>

        <p className="mt-1.5 text-xs text-[#D9E0E8]/60">
          Register external Android SMS, LoRa/Meshtastic, BLE, or Satellite gateway endpoints
          consuming Ed25519-signed <code className="text-[#C8A96B]">cdmc-bridge-dispatch/v1</code>{" "}
          envelopes.
        </p>

        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <input
            value={bridgeName}
            onChange={(e) => setBridgeName(e.target.value)}
            placeholder="Gateway name"
            className="rounded border border-[#D9E0E8]/15 bg-[#030509] px-2.5 py-1.5 text-xs"
          />
          <select
            value={bridgeTransport}
            onChange={(e) => setBridgeTransport(e.target.value)}
            className="rounded border border-[#D9E0E8]/15 bg-[#030509] px-2 py-1.5 text-xs"
          >
            <option value="sms-gateway">SMS Gateway</option>
            <option value="lora-meshtastic">LoRa / Meshtastic</option>
            <option value="ble-relay">BLE Relay</option>
            <option value="wifi-direct">Wi-Fi Direct</option>
            <option value="satellite-uplink">Satellite Uplink</option>
          </select>
          <button
            onClick={handleAddBridge}
            className="inline-flex items-center justify-center gap-1 rounded bg-[#C8A96B] px-3 py-1.5 text-xs font-semibold text-[#030509]"
          >
            <Plus className="h-3.5 w-3.5" />
            Register Bridge
          </button>
        </div>
        <input
          value={bridgeUrl}
          onChange={(e) => setBridgeUrl(e.target.value)}
          placeholder="https://gateway.example/v1/dispatch"
          className="mt-2 w-full rounded border border-[#D9E0E8]/15 bg-[#030509] px-2.5 py-1.5 font-mono text-[11px]"
        />

        {bridgeError && (
          <div className="mt-2 rounded border border-red-500/40 bg-red-950/30 px-2.5 py-1.5 font-mono text-[11px] text-red-300">
            {bridgeError}
          </div>
        )}

        <div className="mt-3 space-y-1.5">
          {bridges.length === 0 ? (
            <div className="rounded border border-dashed border-[#D9E0E8]/12 bg-[#030509]/70 px-3 py-2.5 font-mono text-[10px] text-[#D9E0E8]/45">
              No external bridges registered yet (container has no physical radio hardware).
            </div>
          ) : (
            bridges.map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-between gap-2 rounded border border-[#D9E0E8]/10 bg-[#030509] px-3 py-2 font-mono text-[10px]"
              >
                <div className="min-w-0">
                  <div className="font-sans text-xs font-medium text-[#D9E0E8]">
                    {b.name}{" "}
                    <span className="font-mono text-[10px] text-amber-300">({b.status})</span>
                  </div>
                  <div className="truncate text-[#D9E0E8]/50">
                    {b.transport} · max {b.maxFrameBytes} B · {b.endpointUrl}
                  </div>
                </div>
                <button
                  onClick={() => handleRemoveBridge(b.id)}
                  className="shrink-0 rounded p-1 text-[#D9E0E8]/45 hover:bg-red-950/40 hover:text-red-300"
                  title="Remove bridge"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>

        {envelopePreview && (
          <pre className="mt-3 max-h-44 overflow-auto rounded border border-[#315D91]/40 bg-[#030509] p-2.5 font-mono text-[10px] text-[#D9E0E8]/80">
            {envelopePreview}
          </pre>
        )}
      </section>
    </div>
  );
}
