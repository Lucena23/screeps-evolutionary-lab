import type { AksurimMemoryState } from "../policy/types.js";

export function ensureAksurimMemory(): AksurimMemoryState {
  if (!Memory.aksurim) {
    Memory.aksurim = {
      streamEpoch: Game.time,
      lastSeq: 0,
      eventsBuffer: [],
      lastHostileAlertTick: -1000,
      lastBucketAlertTick: -1000,
      lastSnapshotTick: -1000,
    };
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
