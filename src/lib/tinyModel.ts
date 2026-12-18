/**
 * CLOUD DYNASTY · MODEL COURIER
 * TinyImageGen MLP Model & PNG Encoder (TypeScript port of src/tiny_model.py)
 *
 * Maps a latent vector -> 64x64 RGB image via:
 *   Linear(latent -> hidden) -> ReLU -> Linear(hidden -> hidden) -> ReLU -> Linear(hidden -> imgSize*imgSize*3) -> Tanh
 * Output mapped from [-1, 1] to [0, 1] and encoded to lossless PNG using Node's built-in zlib.
 */

import crypto from "node:crypto";
import zlib from "node:zlib";
import { computeCrc } from "./protocol.ts";
import { dequantizeWeightsInt8, quantizeWeightsInt8 } from "./fountain.ts";

const MAGIC = Buffer.from("CDMC", "ascii"); // Cloud Dynasty Model Courier
const MAGIC_INT8 = Buffer.from("CDQ8", "ascii"); // Cloud Dynasty Quantized Int8
const FORMAT_VERSION = 1;
const HEADER_SIZE = 20; // 4 magic + 4 version + 4 latentDim + 4 hidden + 4 imgSize

function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nextGaussian(rand: () => number): number {
  let u1 = 0;
  let u2 = 0;
  while (u1 === 0) u1 = rand();
  while (u2 === 0) u2 = rand();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

function xavierUniform(inFeatures: number, outFeatures: number, rand: () => number): Float32Array {
  const limit = Math.sqrt(6.0 / (inFeatures + outFeatures));
  const weights = new Float32Array(outFeatures * inFeatures);
  for (let i = 0; i < weights.length; i++) {
    weights[i] = (rand() * 2.0 - 1.0) * limit;
  }
  return weights;
}

function linearForward(
  input: Float32Array,
  weight: Float32Array,
  bias: Float32Array,
  inFeatures: number,
  outFeatures: number
): Float32Array {
  const out = new Float32Array(outFeatures);
  for (let o = 0; o < outFeatures; o++) {
    let sum = bias[o];
    const rowOffset = o * inFeatures;
    for (let i = 0; i < inFeatures; i++) {
      sum += weight[rowOffset + i] * input[i];
    }
    out[o] = sum;
  }
  return out;
}

function reluInPlace(vec: Float32Array): void {
  for (let i = 0; i < vec.length; i++) {
    if (vec[i] < 0) vec[i] = 0;
  }
}

function tanhToUnitInPlace(vec: Float32Array): void {
  for (let i = 0; i < vec.length; i++) {
    vec[i] = (Math.tanh(vec[i]) + 1.0) * 0.5;
  }
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(computeCrc(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbPng(width: number, height: number, rgb: Uint8Array): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.writeUInt8(8, 8); // bit depth
  ihdr.writeUInt8(2, 9); // truecolor RGB
  ihdr.writeUInt8(0, 10); // compression
  ihdr.writeUInt8(0, 11); // filter
  ihdr.writeUInt8(0, 12); // interlace

  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rawRowStart = y * (stride + 1);
    raw[rawRowStart] = 0; // filter type None
    const rgbRowStart = y * stride;
    for (let x = 0; x < stride; x++) {
      raw[rawRowStart + 1 + x] = rgb[rgbRowStart + x];
    }
  }
  const idat = zlib.deflateSync(raw, { level: 6 });

  return Buffer.concat([
    signature,
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", idat),
    makePngChunk("IEND", Buffer.alloc(0)),
  ]);
}

export interface ModelMetadata {
  sizeBytes: number;
  sha256: string;
  architecture: string;
  latentDim: number;
  hidden: number;
  imgSize: number;
  params: number;
}

export class TinyImageGen {
  readonly latentDim: number;
  readonly hidden: number;
  readonly imgSize: number;

  w0: Float32Array;
  b0: Float32Array;
  w2: Float32Array;
  b2: Float32Array;
  w4: Float32Array;
  b4: Float32Array;

  constructor(latentDim = 32, hidden = 128, imgSize = 64) {
    this.latentDim = latentDim;
    this.hidden = hidden;
    this.imgSize = imgSize;

    const outDim = imgSize * imgSize * 3;
    const rand = createPrng(42);
    this.w0 = xavierUniform(latentDim, hidden, rand);
    this.b0 = new Float32Array(hidden);
    this.w2 = xavierUniform(hidden, hidden, rand);
    this.b2 = new Float32Array(hidden);
    this.w4 = xavierUniform(hidden, outDim, rand);
    this.b4 = new Float32Array(outDim);
  }

  get paramCount(): number {
    return (
      this.w0.length +
      this.b0.length +
      this.w2.length +
      this.b2.length +
      this.w4.length +
      this.b4.length
    );
  }

  forward(z: Float32Array): Float32Array {
    const outDim = this.imgSize * this.imgSize * 3;
    const h1 = linearForward(z, this.w0, this.b0, this.latentDim, this.hidden);
    reluInPlace(h1);
    const h2 = linearForward(h1, this.w2, this.b2, this.hidden, this.hidden);
    reluInPlace(h2);
    const out = linearForward(h2, this.w4, this.b4, this.hidden, outDim);
    tanhToUnitInPlace(out);
    return out;
  }

  generateRgb(seed = 0): Uint8Array {
    const rand = createPrng(seed);
    const z = new Float32Array(this.latentDim);
    for (let i = 0; i < this.latentDim; i++) {
      z[i] = nextGaussian(rand);
    }

    const out = this.forward(z); // CHW layout matching PyTorch view(-1, 3, H, W)
    const plane = this.imgSize * this.imgSize;
    const rgb = new Uint8Array(plane * 3);
    for (let i = 0; i < plane; i++) {
      const r = Math.min(255, Math.max(0, Math.floor(out[i] * 255)));
      const g = Math.min(255, Math.max(0, Math.floor(out[plane + i] * 255)));
      const b = Math.min(255, Math.max(0, Math.floor(out[plane * 2 + i] * 255)));
      rgb[i * 3] = r;
      rgb[i * 3 + 1] = g;
      rgb[i * 3 + 2] = b;
    }
    return rgb;
  }

  generatePng(seed = 0): Buffer {
    const rgb = this.generateRgb(seed);
    return encodeRgbPng(this.imgSize, this.imgSize, rgb);
  }

  generatePngDataUrl(seed = 0): string {
    return `data:image/png;base64,${this.generatePng(seed).toString("base64")}`;
  }

  serialize(): Buffer {
    const tensors = [this.w0, this.b0, this.w2, this.b2, this.w4, this.b4];
    const totalFloats = tensors.reduce((acc, t) => acc + t.length, 0);
    const buf = Buffer.alloc(HEADER_SIZE + totalFloats * 4);

    MAGIC.copy(buf, 0);
    buf.writeUInt32LE(FORMAT_VERSION, 4);
    buf.writeUInt32LE(this.latentDim, 8);
    buf.writeUInt32LE(this.hidden, 12);
    buf.writeUInt32LE(this.imgSize, 16);

    let offset = HEADER_SIZE;
    for (const tensor of tensors) {
      const bytes = Buffer.from(tensor.buffer, tensor.byteOffset, tensor.byteLength);
      bytes.copy(buf, offset);
      offset += bytes.length;
    }
    return buf;
  }
}

export function createAndSaveModel(
  latentDim = 32,
  hidden = 128,
  imgSize = 64,
  sampleSeed = 123
): { model: TinyImageGen; data: Buffer; metadata: ModelMetadata; samplePngDataUrl: string } {
  const safeLatent = Math.max(2, Math.min(64, Math.floor(latentDim)));
  const safeHidden = Math.max(4, Math.min(256, Math.floor(hidden)));
  const safeImgSize = imgSize === 32 || imgSize === 64 ? imgSize : 64;

  const model = new TinyImageGen(safeLatent, safeHidden, safeImgSize);
  const data = model.serialize();
  const sha256 = crypto.createHash("sha256").update(data).digest("hex");
  const samplePngDataUrl = model.generatePngDataUrl(sampleSeed);

  return {
    model,
    data,
    samplePngDataUrl,
    metadata: {
      sizeBytes: data.length,
      sha256,
      architecture: "TinyImageGen",
      latentDim: safeLatent,
      hidden: safeHidden,
      imgSize: safeImgSize,
      params: model.paramCount,
    },
  };
}

export function isModelBuffer(data: Buffer): boolean {
  if (data.length < HEADER_SIZE) return false;
  const header = data.subarray(0, 4);
  const ver = data.readUInt32LE(4);
  return (header.equals(MAGIC) || header.equals(MAGIC_INT8)) && ver === FORMAT_VERSION;
}

export function isQuantizedModelBuffer(data: Buffer): boolean {
  if (data.length < HEADER_SIZE) return false;
  return data.subarray(0, 4).equals(MAGIC_INT8) && data.readUInt32LE(4) === FORMAT_VERSION;
}

export function serializeModelInt8(model: TinyImageGen, fixedScales?: number[]): Buffer {
  const tensors = [model.w0, model.b0, model.w2, model.b2, model.w4, model.b4];
  const header = Buffer.alloc(HEADER_SIZE);
  MAGIC_INT8.copy(header, 0);
  header.writeUInt32LE(FORMAT_VERSION, 4);
  header.writeUInt32LE(model.latentDim, 8);
  header.writeUInt32LE(model.hidden, 12);
  header.writeUInt32LE(model.imgSize, 16);

  const chunks: Buffer[] = [header];
  for (let i = 0; i < tensors.length; i++) {
    chunks.push(quantizeWeightsInt8(tensors[i], fixedScales?.[i]).quantized);
  }
  return Buffer.concat(chunks);
}

export function getModelInt8Scales(data: Buffer): number[] {
  const scales: number[] = [];
  let offset = HEADER_SIZE;
  while (offset + 8 <= data.length) {
    scales.push(data.readFloatLE(offset));
    const count = data.readUInt32LE(offset + 4);
    offset += 8 + count;
  }
  return scales;
}

export function loadModelFromInt8Bytes(data: Buffer): TinyImageGen {
  if (!isQuantizedModelBuffer(data)) {
    throw new Error("Invalid quantized model format (missing CDQ8 header)");
  }
  const latentDim = data.readUInt32LE(8);
  const hidden = data.readUInt32LE(12);
  const imgSize = data.readUInt32LE(16);
  const model = new TinyImageGen(latentDim, hidden, imgSize);

  let offset = HEADER_SIZE;
  const readQuantized = (expectedLen: number): Float32Array => {
    const count = data.readUInt32LE(offset + 4);
    if (count !== expectedLen) {
      throw new Error(`Tensor length mismatch: expected ${expectedLen}, got ${count}`);
    }
    const byteLen = 8 + count;
    const arr = dequantizeWeightsInt8(data.subarray(offset, offset + byteLen));
    offset += byteLen;
    return arr;
  };

  model.w0 = readQuantized(model.w0.length);
  model.b0 = readQuantized(model.b0.length);
  model.w2 = readQuantized(model.w2.length);
  model.b2 = readQuantized(model.b2.length);
  model.w4 = readQuantized(model.w4.length);
  model.b4 = readQuantized(model.b4.length);
  return model;
}

export function loadModelFromBytes(data: Buffer): TinyImageGen {
  if (isQuantizedModelBuffer(data)) {
    return loadModelFromInt8Bytes(data);
  }
  if (!isModelBuffer(data)) {
    throw new Error("Invalid model format (missing CDMC/CDQ8 header)");
  }
  const latentDim = data.readUInt32LE(8);
  const hidden = data.readUInt32LE(12);
  const imgSize = data.readUInt32LE(16);
  const outDim = imgSize * imgSize * 3;
  const expectedFloats =
    latentDim * hidden + hidden + hidden * hidden + hidden + hidden * outDim + outDim;
  const expectedSize = HEADER_SIZE + expectedFloats * 4;
  if (data.length !== expectedSize) {
    throw new Error(`Model byte length mismatch: expected ${expectedSize}, got ${data.length}`);
  }

  const model = new TinyImageGen(latentDim, hidden, imgSize);
  let offset = HEADER_SIZE;
  const readTensor = (target: Float32Array) => {
    const byteLen = target.byteLength;
    const slice = data.subarray(offset, offset + byteLen);
    Buffer.from(slice).copy(Buffer.from(target.buffer, target.byteOffset, byteLen));
    offset += byteLen;
  };

  readTensor(model.w0);
  readTensor(model.b0);
  readTensor(model.w2);
  readTensor(model.b2);
  readTensor(model.w4);
  readTensor(model.b4);

  return model;
}

export function verifyModelIntegrity(originalData: Buffer, recoveredData: Buffer): boolean {
  const hashA = crypto.createHash("sha256").update(originalData).digest();
  const hashB = crypto.createHash("sha256").update(recoveredData).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}
