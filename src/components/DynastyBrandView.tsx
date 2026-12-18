import { useState } from "react";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import DynastyEmblem from "./DynastyEmblem.tsx";

interface BrandViewProps {
  onNavigate: (tab: "mission" | "registry" | "security" | "lab" | "tests") => void;
}

const PALETTE = [
  { name: "Infinite Black", hex: "#030509", role: "Primary Canvas", lightText: true },
  { name: "Midnight Navy", hex: "#080F1D", role: "Elevated Glass", lightText: true },
  { name: "Cloud Silver", hex: "#D9E0E8", role: "Intelligence", lightText: false },
  { name: "Eternal Ivory", hex: "#F4F3EF", role: "Light Realm", lightText: false },
  { name: "Royal Platinum", hex: "#AAB7C8", role: "Borders & Lines", lightText: false },
  { name: "Dynasty Gold", hex: "#C8A96B", role: "Prestige Accent", lightText: false },
  { name: "Cosmic Blue", hex: "#315D91", role: "Infinity Accent", lightText: true },
  { name: "Nebula Violet", hex: "#6550A0", role: "Atmospheric Depth", lightText: true },
];

const PILLARS = [
  {
    num: "01",
    title: "The Entrance",
    subtitle: "The Dynasty Begins",
    detail: "Monumental presence, celestial horizon, and sovereign entry into Model Courier.",
    target: "mission" as const,
  },
  {
    num: "02",
    title: "The Identity",
    subtitle: "The DNA of a Dynasty",
    detail: "Eternal, Celestial, Sovereign, and Intelligent — built beyond fleeting trends.",
    target: "mission" as const,
  },
  {
    num: "03",
    title: "The Empire",
    subtitle: "The Ecosystem",
    detail: "Model Registry, Quantization, LoRA Deltas, Multi-Transport & Hardware Bridge SDK.",
    target: "registry" as const,
  },
  {
    num: "04",
    title: "The Creation",
    subtitle: "Ideas Into Reality",
    detail: "Protocols v1/v2, LT Fountain Codes, Reed-Solomon GF(2⁸), and streaming SMS framing.",
    target: "lab" as const,
  },
  {
    num: "05",
    title: "The Vision",
    subtitle: "Beyond the Horizon",
    detail: "Offline AI distribution for communities where SMS reaches even without internet.",
    target: "mission" as const,
  },
  {
    num: "06",
    title: "The Legacy",
    subtitle: "Stories That Remain",
    detail: "Verified cryptographic integrity, 35/35 automated tests, and durable architecture.",
    target: "tests" as const,
  },
  {
    num: "07",
    title: "The Connection",
    subtitle: "Enter the Dynasty",
    detail: "Security, keystore trust, backup exports, OpenAPI 3.1, and field deployment.",
    target: "security" as const,
  },
];

const CONSTITUTION = [
  "No generic templates.",
  "No unnecessary visual clutter.",
  "No excessive gradients.",
  "No random colour additions.",
  "No trend-dependent identity.",
  "No inconsistent typography.",
  "No distracting animations.",
  "No compromise on accessibility.",
  "No compromise on performance.",
  "Every digital experience must feel like Cloud Dynasty.",
];

const CSS_TOKENS_BLOCK = `:root {
  --cd-black: #030509;
  --cd-midnight: #080F1D;
  --cd-surface: #101827;
  --cd-ivory: #F4F3EF;
  --cd-muted: #929CAB;
  --cd-silver: #D9E0E8;
  --cd-platinum: #AAB7C8;
  --cd-gold: #C8A96B;
  --cd-blue: #315D91;
  --cd-violet: #6550A0;
  --cd-border: #252F3D;
  --cd-heading: "Cormorant Garamond", serif;
  --cd-display: "Instrument Serif", serif;
  --cd-body: "Manrope", sans-serif;
  --cd-label: "IBM Plex Mono", monospace;
  --cd-radius: 14px;
  --cd-section-space: 120px;
  --cd-container: 1440px;
  --cd-transition: 400ms ease;
  --cd-shadow: 0 20px 60px #00000055;
}`;

export default function DynastyBrandView({ onNavigate }: BrandViewProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1600);
    } catch {
      // clipboard unavailable in restricted iframe
    }
  }

  return (
    <div className="cd-fade-in space-y-16">
      {/* 01 · THE ENTRANCE */}
      <section className="cd-glass-card relative overflow-hidden px-6 py-12 text-center sm:px-12 sm:py-20">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(49,93,145,0.22),_transparent_60%)]" />
        <div className="relative mx-auto flex max-w-3xl flex-col items-center">
          <div className="group mb-6">
            <DynastyEmblem size={68} />
          </div>
          <p className="font-mono text-[11px] tracking-[0.28em] text-[#C8A96B] uppercase">
            Cloud Dynasty · Founding Philosophy
          </p>
          <h2 className="mt-5 text-4xl leading-[1.08] font-medium tracking-tight text-[#F4F3EF] sm:text-6xl">
            We Were Never Made to Fit the Sky.
          </h2>
          <p className="font-editorial mt-3 text-2xl text-[#D9E0E8]/90 italic sm:text-3xl">
            We were made to redefine infinity.
          </p>
          <p className="mt-5 max-w-xl text-sm leading-relaxed text-[#929CAB]">
            Royal in presence. Futuristic in execution. Eternal in identity. Every interface,
            protocol, and model courier artifact carries one sovereign architectural language.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
            <button
              onClick={() => onNavigate("mission")}
              className="cd-btn-metallic inline-flex items-center gap-2 rounded-[10px] px-6 py-2.5 text-xs font-medium tracking-[0.14em] uppercase"
            >
              Launch Model Courier
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => copyText("tokens", CSS_TOKENS_BLOCK)}
              className="inline-flex items-center gap-2 border-b border-[#AAB7C8]/40 px-2 py-2 text-xs text-[#D9E0E8] transition hover:border-[#C8A96B] hover:text-[#F4F3EF]"
            >
              {copiedKey === "tokens" ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#C8A96B]" />
                  Tokens Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Design Tokens
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* 02 · THE IDENTITY */}
      <section className="space-y-6">
        <div className="flex flex-col justify-between gap-2 border-b border-[#252F3D] pb-4 sm:flex-row sm:items-end">
          <div>
            <p className="font-mono text-[11px] tracking-[0.22em] text-[#C8A96B] uppercase">
              02 · The Identity
            </p>
            <h3 className="mt-1 text-3xl font-medium text-[#F4F3EF]">The DNA of a Dynasty</h3>
          </div>
          <p className="font-editorial text-lg text-[#AAB7C8] italic">
            Infinite Possibilities, One Eternal Dynasty.
          </p>
        </div>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              term: "Eternal",
              desc: "Timeless architectural calm — never dependent on temporary visual trends.",
            },
            {
              term: "Celestial",
              desc: "Infinite midnight depth, restrained atmospheric light, and cosmic clarity.",
            },
            {
              term: "Sovereign",
              desc: "Cryptographic authority, self-custodied keys, and unmistakable identity.",
            },
            {
              term: "Intelligent",
              desc: "Precision typography, zero clutter, and offline-first technical execution.",
            },
          ].map((item) => (
            <div key={item.term} className="cd-glass-card p-6">
              <h4 className="font-display text-2xl font-medium text-[#F4F3EF]">{item.term}</h4>
              <p className="mt-2 text-xs leading-relaxed text-[#929CAB]">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 03 · THE SEVEN PILLARS */}
      <section className="space-y-6">
        <div className="border-b border-[#252F3D] pb-4">
          <p className="font-mono text-[11px] tracking-[0.22em] text-[#C8A96B] uppercase">
            03 · The Seven Pillars
          </p>
          <h3 className="mt-1 text-3xl font-medium text-[#F4F3EF]">Permanent Architecture</h3>
        </div>
        <div className="divide-y divide-[#252F3D]/80 rounded-[14px] border border-[#252F3D] bg-[#080F1D]/70">
          {PILLARS.map((p) => (
            <div
              key={p.num}
              className="flex flex-col justify-between gap-4 px-6 py-5 transition hover:bg-[#101827]/70 sm:flex-row sm:items-center"
            >
              <div className="flex items-baseline gap-6">
                <span className="font-display text-3xl font-light text-[#C8A96B]/85 tabular-nums">
                  {p.num}
                </span>
                <div>
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h4 className="font-display text-2xl font-medium text-[#F4F3EF]">{p.title}</h4>
                    <span className="font-editorial text-base text-[#AAB7C8] italic">
                      {p.subtitle}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#929CAB]">{p.detail}</p>
                </div>
              </div>
              <button
                onClick={() => onNavigate(p.target)}
                className="inline-flex shrink-0 items-center gap-1.5 font-nav text-xs tracking-wide text-[#D9E0E8] transition hover:text-[#C8A96B] whitespace-nowrap"
              >
                Explore
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* 04 · THE CELESTIAL SOVEREIGNTY PALETTE */}
      <section className="space-y-6">
        <div className="border-b border-[#252F3D] pb-4">
          <p className="font-mono text-[11px] tracking-[0.22em] text-[#C8A96B] uppercase">
            04 · Signature Palette &amp; Typography
          </p>
          <h3 className="mt-1 text-3xl font-medium text-[#F4F3EF]">
            The Celestial Sovereignty Palette
          </h3>
          <p className="mt-1 text-xs text-[#929CAB]">
            Gold represents prestige · Silver represents intelligence · Blue represents infinity.
            Click any swatch to copy its HEX token.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {PALETTE.map((swatch) => (
            <button
              key={swatch.hex}
              onClick={() => copyText(swatch.hex, swatch.hex)}
              className="group overflow-hidden rounded-[12px] border border-[#252F3D] text-left transition hover:border-[#C8A96B]/60"
            >
              <div
                className="flex h-24 items-end justify-between p-3.5"
                style={{ backgroundColor: swatch.hex }}
              >
                <span
                  className={`font-mono text-xs ${
                    swatch.lightText ? "text-[#F4F3EF]" : "text-[#030509]"
                  }`}
                >
                  {copiedKey === swatch.hex ? "COPIED" : swatch.hex}
                </span>
              </div>
              <div className="bg-[#080F1D] px-3.5 py-3">
                <div className="text-sm font-medium text-[#F4F3EF]">{swatch.name}</div>
                <div className="mt-0.5 text-[11px] text-[#929CAB]">{swatch.role}</div>
              </div>
            </button>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[
            { role: "Primary Headings", font: "Cormorant Garamond", cls: "font-display text-2xl", sample: "Eternal Vision" },
            { role: "Secondary Display", font: "Instrument Serif", cls: "font-editorial text-2xl italic", sample: "Beyond Time" },
            { role: "Body Prose", font: "Manrope", cls: "font-sans text-base", sample: "Clear offline delivery" },
            { role: "Navigation", font: "Space Grotesk", cls: "font-nav text-sm tracking-wide", sample: "Mission · Security" },
            { role: "Technical Labels", font: "IBM Plex Mono", cls: "font-mono text-xs", sample: "SHA256 · CD2|" },
          ].map((t) => (
            <div key={t.role} className="cd-glass-card p-5">
              <div className="font-mono text-[10px] tracking-[0.18em] text-[#929CAB] uppercase">
                {t.role}
              </div>
              <div className={`mt-2 text-[#F4F3EF] ${t.cls}`}>{t.sample}</div>
              <div className="mt-2 text-[11px] text-[#C8A96B]">{t.font}</div>
            </div>
          ))}
        </div>
      </section>

      {/* 05 · THE LIGHT REALM */}
      <section className="overflow-hidden rounded-[16px] border border-[#D9E0E8]/60 bg-[#F4F3EF] px-6 py-14 text-[#080F1D] shadow-[0_20px_60px_#00000055] sm:px-14 sm:py-20">
        <div className="mx-auto max-w-3xl text-center">
          <p className="font-mono text-[11px] tracking-[0.26em] text-[#315D91] uppercase">
            A Different Dimension · 05
          </p>
          <h3 className="mt-4 font-display text-4xl leading-[1.12] font-medium text-[#030509] sm:text-5xl">
            Not everything extraordinary lives in darkness.
          </h3>
          <p className="font-editorial mt-2 text-2xl text-[#315D91] italic sm:text-3xl">
            Some things are born in light.
          </p>
          <p className="mx-auto mt-5 max-w-xl text-sm leading-relaxed text-[#080F1D]/75">
            A space dedicated to clarity, imagination, and the limitless possibilities of creation —
            bringing sovereign offline AI knowledge to communities beyond the ceiling of bandwidth.
          </p>
          <button
            onClick={() => onNavigate("mission")}
            className="mt-8 inline-flex items-center gap-2 rounded-[10px] border border-[#080F1D] bg-[#080F1D] px-6 py-2.5 font-nav text-xs font-medium tracking-[0.14em] text-[#F4F3EF] uppercase transition hover:bg-[#315D91] hover:border-[#315D91]"
          >
            Discover the Vision
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      {/* 06 & 07 · ETERNAL DESIGN CONSTITUTION & MANIFESTO */}
      <section className="grid gap-6 lg:grid-cols-2">
        <div className="cd-glass-card p-7">
          <p className="font-mono text-[11px] tracking-[0.22em] text-[#C8A96B] uppercase">
            10 · Eternal Design Constitution
          </p>
          <h3 className="mt-1 text-3xl font-medium text-[#F4F3EF]">Uncompromising Rules</h3>
          <ol className="mt-5 grid gap-2.5 sm:grid-cols-2">
            {CONSTITUTION.map((rule, idx) => (
              <li
                key={rule}
                className="flex items-baseline gap-2.5 border-b border-[#252F3D]/60 pb-2 text-xs text-[#D9E0E8]/85"
              >
                <span className="font-mono text-[11px] text-[#C8A96B] tabular-nums">
                  {String(idx + 1).padStart(2, "0")}
                </span>
                <span>{rule}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="cd-glass-card flex flex-col justify-between p-7">
          <div>
            <p className="font-mono text-[11px] tracking-[0.22em] text-[#C8A96B] uppercase">
              08 · The Dynasty Manifesto
            </p>
            <h3 className="mt-3 text-4xl font-semibold tracking-tight text-[#F4F3EF]">
              CLOUD DYNASTY
            </h3>
            <p className="font-editorial mt-1 text-2xl text-[#C8A96B] italic">
              Beyond Boundaries. Beyond Time.
            </p>
            <p className="mt-4 font-nav text-xs tracking-[0.16em] text-[#D9E0E8] uppercase">
              Built on Vision. United by Purpose. Defined by Infinity.
            </p>
          </div>
          <div className="mt-8 grid gap-1.5 border-t border-[#252F3D] pt-5 text-xs text-[#929CAB]">
            <div>The Future Has No Ceiling.</div>
            <div>An Empire of Infinite Possibilities.</div>
            <div>Where Vision Becomes Legacy.</div>
            <div>Born Beyond the Ordinary.</div>
          </div>
        </div>
      </section>
    </div>
  );
}
