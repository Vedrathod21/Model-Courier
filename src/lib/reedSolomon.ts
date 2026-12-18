/**
 * CLOUD DYNASTY · MODEL COURIER
 * Systematic Reed-Solomon Erasure Codec over GF(2^8)
 *
 * Uses the standard AES / QR-code primitive polynomial:
 *   p(x) = x^8 + x^4 + x^3 + x^2 + 1  (0x11D)
 *
 * Encodes K data shards into (K + P) shards using a systematic Cauchy matrix
 * over GF(2^8) so that ANY K surviving shards out of (K + P) reconstruct the
 * exact original data via Gaussian elimination over GF(2^8).
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

export function gfAdd(a: number, b: number): number {
  return (a ^ b) & 0xff;
}

export function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

export function gfInv(a: number): number {
  if (a === 0) throw new Error("Division by zero in GF(2^8)");
  return GF_EXP[255 - GF_LOG[a]];
}

export function gfDiv(a: number, b: number): number {
  if (b === 0) throw new Error("Division by zero in GF(2^8)");
  if (a === 0) return 0;
  return GF_EXP[(GF_LOG[a] + 255 - GF_LOG[b]) % 255];
}

/**
 * Builds an (n x k) systematic matrix:
 *   Top k rows: Identity matrix I_k
 *   Bottom p rows: Cauchy matrix C_{r,c} = 1 / (x_r ^ y_c) with distinct x_r, y_c
 * Any k x k submatrix of a Cauchy-extended identity matrix is guaranteed invertible!
 */
function buildSystematicMatrix(k: number, parityCount: number): Uint8Array[] {
  const n = k + parityCount;
  if (n > 255) {
    throw new Error(`RS(k=${k}, n=${n}) exceeds GF(2^8) maximum of 255 shards`);
  }
  const rows: Uint8Array[] = [];
  for (let r = 0; r < k; r++) {
    const row = new Uint8Array(k);
    row[r] = 1;
    rows.push(row);
  }
  for (let r = 0; r < parityCount; r++) {
    const row = new Uint8Array(k);
    const xr = k + r;
    for (let c = 0; c < k; c++) {
      row[c] = gfInv(xr ^ c);
    }
    rows.push(row);
  }
  return rows;
}

function invertMatrixGf256(matrix: Uint8Array[]): Uint8Array[] {
  const k = matrix.length;
  const aug = matrix.map((row, r) => {
    const ext = new Uint8Array(k * 2);
    ext.set(row, 0);
    ext[k + r] = 1;
    return ext;
  });

  for (let col = 0; col < k; col++) {
    let pivot = -1;
    for (let row = col; row < k; row++) {
      if (aug[row][col] !== 0) {
        pivot = row;
        break;
      }
    }
    if (pivot === -1) {
      throw new Error("Singular matrix during GF(2^8) Reed-Solomon inversion");
    }
    if (pivot !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivot];
      aug[pivot] = tmp;
    }
    const invPivot = gfInv(aug[col][col]);
    for (let j = 0; j < k * 2; j++) {
      aug[col][j] = gfMul(aug[col][j], invPivot);
    }
    for (let row = 0; row < k; row++) {
      if (row === col) continue;
      const factor = aug[row][col];
      if (factor === 0) continue;
      for (let j = 0; j < k * 2; j++) {
        aug[row][j] ^= gfMul(factor, aug[col][j]);
      }
    }
  }

  return aug.map((row) => row.slice(k));
}

export interface RsShard {
  index: number; // 0..k-1 data, k..n-1 parity
  isParity: boolean;
  data: Buffer;
}

export interface RsEncodedSet {
  dataShards: number;
  parityShards: number;
  totalShards: number;
  shardSize: number;
  originalLength: number;
  shards: RsShard[];
}

export function rsEncode(data: Buffer, dataShards = 8, parityShards = 4): RsEncodedSet {
  if (dataShards < 1 || parityShards < 1 || dataShards + parityShards > 255) {
    throw new Error("Invalid RS shard configuration (require 1 <= k, p and k + p <= 255)");
  }
  const shardSize = Math.max(1, Math.ceil(data.length / dataShards));
  const padded = Buffer.alloc(shardSize * dataShards);
  data.copy(padded, 0);

  const dataBufs: Buffer[] = [];
  for (let i = 0; i < dataShards; i++) {
    dataBufs.push(Buffer.from(padded.subarray(i * shardSize, (i + 1) * shardSize)));
  }

  const matrix = buildSystematicMatrix(dataShards, parityShards);
  const shards: RsShard[] = dataBufs.map((buf, index) => ({
    index,
    isParity: false,
    data: buf,
  }));

  for (let p = 0; p < parityShards; p++) {
    const row = matrix[dataShards + p];
    const parityBuf = Buffer.alloc(shardSize);
    for (let byteIdx = 0; byteIdx < shardSize; byteIdx++) {
      let acc = 0;
      for (let c = 0; c < dataShards; c++) {
        acc ^= gfMul(row[c], dataBufs[c][byteIdx]);
      }
      parityBuf[byteIdx] = acc;
    }
    shards.push({
      index: dataShards + p,
      isParity: true,
      data: parityBuf,
    });
  }

  return {
    dataShards,
    parityShards,
    totalShards: dataShards + parityShards,
    shardSize,
    originalLength: data.length,
    shards,
  };
}

export function rsDecode(
  availableShards: RsShard[],
  dataShards: number,
  parityShards: number,
  originalLength: number
): { recovered: Buffer; repairedIndices: number[]; usedParityCount: number } {
  const unique = new Map<number, RsShard>();
  for (const s of availableShards) {
    if (s.index >= 0 && s.index < dataShards + parityShards && !unique.has(s.index)) {
      unique.set(s.index, s);
    }
  }
  if (unique.size < dataShards) {
    throw new Error(
      `Reed-Solomon recovery failed: need at least ${dataShards} shards, only ${unique.size} available`
    );
  }

  const shardSize = availableShards[0].data.length;
  const fullMatrix = buildSystematicMatrix(dataShards, parityShards);

  // Pick k surviving shards (preferring original data shards first for minimal work)
  const chosen = Array.from(unique.values())
    .sort((a, b) => a.index - b.index)
    .slice(0, dataShards);

  const repairedIndices: number[] = [];
  const chosenSet = new Set(chosen.map((s) => s.index));
  for (let i = 0; i < dataShards; i++) {
    if (!chosenSet.has(i)) repairedIndices.push(i);
  }
  const usedParityCount = chosen.filter((s) => s.isParity).length;

  let dataOut: Buffer[];
  if (repairedIndices.length === 0) {
    // Fast path: all original data shards arrived intact
    dataOut = chosen.map((s) => Buffer.from(s.data));
  } else {
    const subMatrix = chosen.map((s) => fullMatrix[s.index]);
    const inv = invertMatrixGf256(subMatrix);
    dataOut = [];
    for (let r = 0; r < dataShards; r++) {
      const recoveredShard = Buffer.alloc(shardSize);
      const invRow = inv[r];
      for (let byteIdx = 0; byteIdx < shardSize; byteIdx++) {
        let acc = 0;
        for (let c = 0; c < dataShards; c++) {
          acc ^= gfMul(invRow[c], chosen[c].data[byteIdx]);
        }
        recoveredShard[byteIdx] = acc;
      }
      dataOut.push(recoveredShard);
    }
  }

  const merged = Buffer.concat(dataOut).subarray(0, originalLength);
  return {
    recovered: Buffer.from(merged),
    repairedIndices,
    usedParityCount,
  };
}
