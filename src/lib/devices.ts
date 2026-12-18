/**
 * CLOUD DYNASTY · MODEL COURIER
 * Offline Device Manager, Peer Trust Scoring & Store-and-Forward Relay Queue
 *
 * Note: Because this Node.js container has no physical BLE/Wi-Fi Direct/LoRa radios,
 * peer discovery and multi-hop forwarding operate as a local registry & queue model.
 */

import crypto from "node:crypto";
import { generateDeviceIdentity, receiverIdentity, senderIdentity } from "./security.ts";
import { loadSnapshotSection, saveSnapshotSection } from "./storage.ts";

export interface PeerDevice {
  id: string;
  name: string;
  role: "sender" | "relay" | "receiver";
  signingFingerprint: string;
  kxFingerprint: string;
  preferredTransport: string;
  trustScore: number; // 0..100 computed from verified transfers vs failures
  verifiedTransfers: number;
  failedTransfers: number;
  status: "online-local" | "simulated-relay";
  addedAt: string;
}

export interface RelayQueueItem {
  id: string;
  modelId: string;
  fromPeerId: string;
  toPeerId: string;
  routeHops: string[];
  transport: string;
  priority: "high" | "normal" | "low";
  state: "queued" | "forwarded" | "delivered";
  createdAt: string;
}

const PEERS_SECTION = "peers";
const RELAY_SECTION = "relayQueue";
const peers = new Map<string, PeerDevice>();
const relayQueue: RelayQueueItem[] = [];

function persistPeers(): void {
  saveSnapshotSection(PEERS_SECTION, Array.from(peers.values()));
}

function persistRelayQueue(): void {
  saveSnapshotSection(RELAY_SECTION, relayQueue);
}

function seedPeers(): void {
  if (peers.size > 0) return;
  const savedPeers = loadSnapshotSection<PeerDevice[]>(PEERS_SECTION);
  if (Array.isArray(savedPeers) && savedPeers.length > 0) {
    for (const p of savedPeers) {
      if (p && typeof p.id === "string") peers.set(p.id, p);
    }
    const savedQueue = loadSnapshotSection<RelayQueueItem[]>(RELAY_SECTION);
    if (Array.isArray(savedQueue) && relayQueue.length === 0) {
      relayQueue.push(...savedQueue.slice(0, 50));
    }
    if (peers.size > 0) return;
  }
  peers.set(senderIdentity.deviceId, {
    id: senderIdentity.deviceId,
    name: "Dynasty Hub (Sender)",
    role: "sender",
    signingFingerprint: senderIdentity.signingFingerprint,
    kxFingerprint: senderIdentity.kxFingerprint,
    preferredTransport: "lan-http",
    trustScore: 98,
    verifiedTransfers: 1,
    failedTransfers: 0,
    status: "online-local",
    addedAt: senderIdentity.createdAt,
  });

  const relayId = generateDeviceIdentity("village-relay");
  peers.set(relayId.deviceId, {
    id: relayId.deviceId,
    name: "Village Relay Node",
    role: "relay",
    signingFingerprint: relayId.signingFingerprint,
    kxFingerprint: relayId.kxFingerprint,
    preferredTransport: "lora-mesh",
    trustScore: 85,
    verifiedTransfers: 0,
    failedTransfers: 0,
    status: "simulated-relay",
    addedAt: relayId.createdAt,
  });

  peers.set(receiverIdentity.deviceId, {
    id: receiverIdentity.deviceId,
    name: "Field Phone (Receiver)",
    role: "receiver",
    signingFingerprint: receiverIdentity.signingFingerprint,
    kxFingerprint: receiverIdentity.kxFingerprint,
    preferredTransport: "sms",
    trustScore: 92,
    verifiedTransfers: 0,
    failedTransfers: 0,
    status: "online-local",
    addedAt: receiverIdentity.createdAt,
  });
}

seedPeers();

export function listPeers(): PeerDevice[] {
  seedPeers();
  return Array.from(peers.values());
}

export function addPeer(params: {
  name: string;
  role: "sender" | "relay" | "receiver";
  preferredTransport: string;
}): PeerDevice {
  seedPeers();
  const ident = generateDeviceIdentity(params.role);
  const device: PeerDevice = {
    id: ident.deviceId,
    name: params.name.trim().slice(0, 48) || `Peer-${ident.signingFingerprint.slice(0, 4)}`,
    role: params.role,
    signingFingerprint: ident.signingFingerprint,
    kxFingerprint: ident.kxFingerprint,
    preferredTransport: params.preferredTransport || "sms",
    trustScore: 50,
    verifiedTransfers: 0,
    failedTransfers: 0,
    status: "simulated-relay",
    addedAt: new Date().toISOString(),
  };
  peers.set(device.id, device);
  persistPeers();
  return device;
}

export function recordPeerTransferOutcome(peerId: string, verified: boolean): PeerDevice | null {
  const peer = peers.get(peerId);
  if (!peer) return null;
  if (verified) {
    peer.verifiedTransfers++;
    peer.trustScore = Math.min(100, peer.trustScore + 4);
  } else {
    peer.failedTransfers++;
    peer.trustScore = Math.max(0, peer.trustScore - 10);
  }
  persistPeers();
  return peer;
}

export function enqueueRelayTransfer(params: {
  modelId: string;
  fromPeerId: string;
  toPeerId: string;
  transport: string;
  priority: "high" | "normal" | "low";
}): RelayQueueItem {
  seedPeers();
  const relayNode = Array.from(peers.values()).find((p) => p.role === "relay");
  const routeHops =
    relayNode && relayNode.id !== params.fromPeerId && relayNode.id !== params.toPeerId
      ? [params.fromPeerId, relayNode.id, params.toPeerId]
      : [params.fromPeerId, params.toPeerId];

  const item: RelayQueueItem = {
    id: `rq_${Date.now().toString(36)}_${crypto.randomBytes(2).toString("hex")}`,
    modelId: params.modelId,
    fromPeerId: params.fromPeerId,
    toPeerId: params.toPeerId,
    routeHops,
    transport: params.transport,
    priority: params.priority,
    state: "queued",
    createdAt: new Date().toISOString(),
  };
  relayQueue.unshift(item);
  if (relayQueue.length > 50) relayQueue.length = 50;
  persistRelayQueue();
  return item;
}

export function listRelayQueue(): RelayQueueItem[] {
  seedPeers();
  return relayQueue;
}
