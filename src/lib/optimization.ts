/**
 * CLOUD DYNASTY · MODEL COURIER
 * AI Model Optimization Center — Magnitude Pruning, Quantization & Benchmarking
 */

import zlib from "node:zlib";
import {
  TinyImageGen,
  loadModelFromBytes,
  serializeModelInt8,
} from "./tinyModel.ts";

export interface OptimizationProfileReport {
  id: string;
  label: string;
  format: "CDMC" | "CDQ8";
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

/**
 * Unstructured global magnitude pruning: zeroes out the smallest `sparsityRatio`
 * fraction of weights across linear weight matrices (`w0`, `w2`, `w4`).
 */
export function pruneModelWeights(
  source: TinyImageGen,
  sparsityRatio: number
): { model: TinyImageGen; zeroedParams: number; totalWeightParams: number; threshold: number } {
  const ratio = Math.max(0, Math.min(0.9, sparsityRatio));
  const clone = new TinyImageGen(source.latentDim, source.hidden, source.imgSize);
  clone.w0 = new Float32Array(source.w0);
  clone.b0 = new Float32Array(source.b0);
  clone.w2 = new Float32Array(source.w2);
  clone.b2 = new Float32Array(source.b2);
  clone.w4 = new Float32Array(source.w4);
  clone.b4 = new Float32Array(source.b4);

  const allAbs: number[] = [];
  for (const w of [clone.w0, clone.w2, clone.w4]) {
    for (let i = 0; i < w.length; i++) allAbs.push(Math.abs(w[i]));
  }
  allAbs.sort((a, b) => a - b);

  const cutoffIndex = Math.floor(allAbs.length * ratio);
  const threshold = ratio > 0 && cutoffIndex < allAbs.length ? allAbs[cutoffIndex] : 0;

  let zeroedParams = 0;
  for (const w of [clone.w0, clone.w2, clone.w4]) {
    for (let i = 0; i < w.length; i++) {
      if (Math.abs(w[i]) <= threshold && ratio > 0) {
        w[i] = 0;
        zeroedParams++;
      }
    }
  }

  return {
    model: clone,
    zeroedParams,
    totalWeightParams: allAbs.length,
    threshold,
  };
}

function measureRgbMse(a: Uint8Array, b: Uint8Array): { mse: number; psnrDb: number | null } {
  const len = Math.min(a.length, b.length);
  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    const d = a[i] - b[i];
    sumSq += d * d;
  }
  const mse = len > 0 ? sumSq / len : 0;
  const psnrDb = mse > 0 ? Number((10 * Math.log10((255 * 255) / mse)).toFixed(2)) : null;
  return { mse: Number(mse.toFixed(4)), psnrDb };
}

function computeActualSparsityPct(model: TinyImageGen): number {
  let zeros = 0;
  let total = 0;
  for (const w of [model.w0, model.w2, model.w4]) {
    total += w.length;
    for (let i = 0; i < w.length; i++) {
      if (w[i] === 0) zeros++;
    }
  }
  return total > 0 ? Number(((zeros / total) * 100).toFixed(1)) : 0;
}

export function runOptimizationBenchmark(latentDim = 8, hidden = 16, imgSize: 32 | 64 = 32): {
  architecture: string;
  params: number;
  profiles: OptimizationProfileReport[];
  recommendedProfileId: string;
  summary: string;
} {
  const safeLatent = Math.max(2, Math.min(32, Math.floor(latentDim)));
  const safeHidden = Math.max(4, Math.min(64, Math.floor(hidden)));
  const base = new TinyImageGen(safeLatent, safeHidden, imgSize);
  const baseRgb = base.generateRgb(42);

  const measureProfile = (
    id: string,
    label: string,
    model: TinyImageGen,
    int8: boolean,
    recommendation: string
  ): OptimizationProfileReport => {
    const rawBuf = int8 ? serializeModelInt8(model) : model.serialize();
    const compBuf = zlib.deflateSync(rawBuf, { level: 9 });
    const smsCount = Math.max(1, Math.ceil(Math.ceil((compBuf.length * 4) / 3) / 116));

    const reloaded = loadModelFromBytes(rawBuf);
    const t0 = performance.now();
    const rgb = reloaded.generateRgb(42);
    const inferenceMs = Number((performance.now() - t0).toFixed(2));
    const { mse, psnrDb } = measureRgbMse(baseRgb, rgb);

    return {
      id,
      label,
      format: int8 ? "CDQ8" : "CDMC",
      sparsityPct: computeActualSparsityPct(model),
      rawBytes: rawBuf.length,
      compressedBytes: compBuf.length,
      smsCount,
      inferenceMs,
      mseVsBaseline: mse,
      psnrDb,
      ramEstimateMb: Number(((rawBuf.length * 2.5) / (1024 * 1024)).toFixed(2)),
      recommendation,
    };
  };

  const pruned30 = pruneModelWeights(base, 0.3).model;
  const pruned50 = pruneModelWeights(base, 0.5).model;

  const profiles: OptimizationProfileReport[] = [
    measureProfile("fp32", "FP32 Baseline", base, false, "Reference accuracy; heaviest for SMS"),
    measureProfile("int8", "Int8 Quantized", base, true, "Best balanced 4× size cut with high PSNR"),
    measureProfile(
      "pruned30-int8",
      "30% Pruned + Int8",
      pruned30,
      true,
      "Strong SMS savings with mild output drift"
    ),
    measureProfile(
      "pruned50-int8",
      "50% Pruned + Int8",
      pruned50,
      true,
      "Ultra-compact profile for extreme low-bandwidth links"
    ),
  ];

  const baseSms = profiles[0].smsCount;
  const best = profiles[2];
  const savedPct = Math.round((1 - best.smsCount / Math.max(1, baseSms)) * 100);

  return {
    architecture: `${safeLatent}→${safeHidden}→${safeHidden}→${imgSize}×${imgSize}×3`,
    params: base.paramCount,
    profiles,
    recommendedProfileId: "pruned30-int8",
    summary: `30% magnitude pruning + Int8 quantization cuts SMS frames from ${baseSms} to ${best.smsCount} (-${savedPct}%) with PSNR ${best.psnrDb ?? "∞"} dB.`,
  };
}
