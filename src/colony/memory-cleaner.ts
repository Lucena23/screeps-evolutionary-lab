import type { AksurimMemoryState } from "../policy/types.js";

export function ensureAksurimMemory(): AksurimMemoryState {
  if (!Memory.aksurim) {
    Memory.aksurim = {
      streamEpoch: Game.time,
      lastSeq: 0,
      eventsBuffer: [],
      lastHostileAlertTick: -1000,
      lastHostileSeenTick: -1000,
      lastBucketAlertTick: -1000,
      lastSnapshotTick: -1000,
      activeAction: "BALANCED_FLOW",
      decisionCounter: 0,
      pendingDecision: null,
      estimates: {},
    };
    return Memory.aksurim;
  }

  // Migração segura de memória v0.1 (B0) -> v0.2 (L1) sem reiniciar a colônia
  if (!Memory.aksurim.activeAction) {
    Memory.aksurim.activeAction = "BALANCED_FLOW";
  }
  if (typeof Memory.aksurim.decisionCounter !== "number") {
    Memory.aksurim.decisionCounter = 0;
  }
  if (Memory.aksurim.pendingDecision === undefined) {
    Memory.aksurim.pendingDecision = null;
  }
  if (!Memory.aksurim.estimates) {
    Memory.aksurim.estimates = {};
  }
  if (!Memory.aksurim.pendingDecisionsByRoom) {
    Memory.aksurim.pendingDecisionsByRoom = {};
    if (Memory.aksurim.pendingDecision) {
      Memory.aksurim.pendingDecisionsByRoom[Memory.aksurim.pendingDecision.room] =
        Memory.aksurim.pendingDecision;
    }
  }
  if (!Memory.aksurim.activeActionByRoom) {
    Memory.aksurim.activeActionByRoom = {};
  }
  if (typeof Memory.aksurim.lastHostileSeenTick !== "number") {
    Memory.aksurim.lastHostileSeenTick = -1000;
  }

  return Memory.aksurim;
}

export function cleanDeadCreepsMemory(): number {
  let removed = 0;
  for (const name in Memory.creeps) {
    if (!Game.creeps[name]) {
      delete Memory.creeps[name];
      removed += 1;
    }
  }
  return removed;
}
