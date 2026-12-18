/**
 * CLOUD DYNASTY · MODEL COURIER
 * Pluggable Durable Persistence Layer
 *
 * Defaults to atomic file-backed JSON snapshots under `COURIER_DATA_DIR` (./data)
 * so registered models, peers, relay queues, analytics, audit logs, and hardware
 * bridge configs survive server restarts.
 *
 * Set `COURIER_STORAGE=memory` to run purely in-memory (e.g. stateless tests).
 * Swap `StorageDriver` with a PostgreSQL / Firestore / SQLite implementation for
 * multi-node cloud deployments without changing calling modules.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type StorageMode = "file-json" | "memory";

export interface StorageDriver {
  readonly mode: StorageMode;
  readonly location: string;
  isWritable(): boolean;
  loadAll(): Record<string, unknown>;
  saveAll(state: Record<string, unknown>): void;
}

class MemoryStorageDriver implements StorageDriver {
  readonly mode: StorageMode = "memory";
  readonly location = "in-memory";
  private data: Record<string, unknown> = {};

  isWritable(): boolean {
    return true;
  }

  loadAll(): Record<string, unknown> {
    return structuredClone(this.data);
  }

  saveAll(state: Record<string, unknown>): void {
    this.data = structuredClone(state);
  }
}

class FileStorageDriver implements StorageDriver {
  readonly mode: StorageMode = "file-json";
  readonly location: string;
  private readonly dir: string;
  private readonly filePath: string;
  private readonly tempPath: string;

  constructor(dataDir: string, filename = "courier-state.json") {
    this.dir = path.resolve(dataDir);
    this.filePath = path.join(this.dir, filename);
    this.tempPath = path.join(this.dir, `.${filename}.tmp`);
    this.location = this.filePath;
    this.ensureDir();
  }

  private ensureDir(): void {
    if (!fs.existsSync(this.dir)) {
      fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    }
  }

  isWritable(): boolean {
    try {
      this.ensureDir();
      fs.accessSync(this.dir, fs.constants.W_OK | fs.constants.R_OK);
      return true;
    } catch {
      return false;
    }
  }

  loadAll(): Record<string, unknown> {
    try {
      if (!fs.existsSync(this.filePath)) return {};
      const raw = fs.readFileSync(this.filePath, "utf-8");
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      return {};
    } catch {
      return {};
    }
  }

  saveAll(state: Record<string, unknown>): void {
    this.ensureDir();
    const payload = JSON.stringify(
      {
        schemaVersion: 1,
        updatedAt: new Date().toISOString(),
        ...state,
      },
      null,
      2
    );
    fs.writeFileSync(this.tempPath, payload, { encoding: "utf-8", mode: 0o600 });
    fs.renameSync(this.tempPath, this.filePath);
  }
}

export function getDataDir(): string {
  if (process.env.COURIER_DATA_DIR) {
    return path.resolve(process.env.COURIER_DATA_DIR);
  }
  if (process.env.VERCEL === "1") {
    return path.join(os.tmpdir(), "cloud-dynasty-model-courier");
  }
  return path.resolve(path.join(process.cwd(), "data"));
}

function createDefaultDriver(): StorageDriver {
  const modeEnv = (process.env.COURIER_STORAGE || "file").toLowerCase();
  if (modeEnv === "memory") {
    return new MemoryStorageDriver();
  }
  const driver = new FileStorageDriver(getDataDir());
  if (!driver.isWritable()) {
    return new MemoryStorageDriver();
  }
  return driver;
}

const activeDriver: StorageDriver = createDefaultDriver();
let stateCache: Record<string, unknown> = activeDriver.loadAll();
let lastSavedAt: string | null =
  typeof stateCache.updatedAt === "string" ? stateCache.updatedAt : null;

export function createFileStorageDriver(dir: string, filename = "courier-state.json"): StorageDriver {
  return new FileStorageDriver(dir, filename);
}

export function createMemoryStorageDriver(): StorageDriver {
  return new MemoryStorageDriver();
}

export function getStorageStatus() {
  return {
    mode: activeDriver.mode,
    location: activeDriver.mode === "file-json" ? path.relative(process.cwd(), activeDriver.location) || activeDriver.location : "in-memory",
    writable: activeDriver.isWritable(),
    lastSavedAt,
    sections: Object.keys(stateCache).filter((k) => k !== "schemaVersion" && k !== "updatedAt"),
  };
}

export function loadSnapshotSection<T>(section: string): T | null {
  const value = stateCache[section];
  if (value === undefined) return null;
  return structuredClone(value) as T;
}

export function saveSnapshotSection<T>(section: string, data: T): void {
  try {
    stateCache[section] = structuredClone(data);
    lastSavedAt = new Date().toISOString();
    activeDriver.saveAll(stateCache);
  } catch {
    // Non-fatal in read-only sandboxes; runtime continues in memory
  }
}

export function flushStorage(): void {
  try {
    activeDriver.saveAll(stateCache);
    lastSavedAt = new Date().toISOString();
  } catch {
    // ignore shutdown flush failure
  }
}

export function exportFullSnapshot(): Record<string, unknown> {
  return {
    exportedAt: new Date().toISOString(),
    schemaVersion: 1,
    storageMode: activeDriver.mode,
    state: structuredClone(stateCache),
  };
}

/**
 * Persists or loads custom binary model artifacts safely under `<dataDir>/artifacts/`
 * so large Base64 blobs don't bloat the main JSON state snapshot.
 */
export function saveArtifactBytes(modelId: string, bytes: Buffer): boolean {
  if (activeDriver.mode !== "file-json") return false;
  try {
    const safeId = modelId.replace(/[^a-zA-Z0-9_-]/g, "");
    if (!safeId) return false;
    const dir = path.join(getDataDir(), "artifacts");
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const target = path.join(dir, `${safeId}.bin`);
    const tmp = path.join(dir, `.${safeId}.bin.tmp`);
    fs.writeFileSync(tmp, bytes, { mode: 0o600 });
    fs.renameSync(tmp, target);
    return true;
  } catch {
    return false;
  }
}

export function loadArtifactBytes(modelId: string): Buffer | null {
  if (activeDriver.mode !== "file-json") return null;
  try {
    const safeId = modelId.replace(/[^a-zA-Z0-9_-]/g, "");
    if (!safeId) return null;
    const target = path.join(getDataDir(), "artifacts", `${safeId}.bin`);
    if (!fs.existsSync(target)) return null;
    return fs.readFileSync(target);
  } catch {
    return null;
  }
}

export function deleteArtifactBytes(modelId: string): void {
  if (activeDriver.mode !== "file-json") return;
  try {
    const safeId = modelId.replace(/[^a-zA-Z0-9_-]/g, "");
    if (!safeId) return;
    const target = path.join(getDataDir(), "artifacts", `${safeId}.bin`);
    if (fs.existsSync(target)) fs.unlinkSync(target);
  } catch {
    // ignore cleanup errors
  }
}
