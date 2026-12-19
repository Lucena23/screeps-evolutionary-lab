import type {
  AksurimMemoryState,
  ColonyPolicyConfig,
} from "../policy/types.js";
import { recordTelemetryEvent } from "../colony/telemetry-writer.js";

const SAFE_RECYCLE_IDLE_TICKS = 150;

/**
 * Defender: elimina invasores prioritários. Quando a sala fica segura por mais de
 * 150 ticks sem hostis, retorna ao Spawn e se recicla (spawn.recycleCreep) para
 * devolver sua energia restante à economia da colônia.
 */
export function runDefenderRole(
  creep: Creep,
  priorityTarget: Creep | null,
  policy: ColonyPolicyConfig,
  state: AksurimMemoryState,
): void {
  if (priorityTarget) {
    const res = creep.attack(priorityTarget);
    if (res === ERR_NOT_IN_RANGE) {
      creep.moveTo(priorityTarget, { reusePath: 2 });
    }
    return;
  }

  const spawn = creep.room.find(FIND_MY_SPAWNS)[0];
  if (!spawn) {
    return;
  }

  const ticksSinceHostile = Game.time - state.lastHostileSeenTick;
  if (ticksSinceHostile >= SAFE_RECYCLE_IDLE_TICKS) {
    const recycleRes = spawn.recycleCreep(creep);
    if (recycleRes === ERR_NOT_IN_RANGE) {
      creep.moveTo(spawn, { reusePath: policy.reusePathTicks });
    } else if (recycleRes === OK) {
      recordTelemetryEvent(state, creep.room.name, "CREEP_RECYCLED", {
        creepName: creep.name,
        role: "defender",
        ticksToLive: creep.ticksToLive ?? 0,
        reason: "room_safe_energy_recovery",
      });
    }
    return;
  }

  // Período de alerta pós-combate (< 150 ticks): patrulha próximo ao Spawn
  if (creep.pos.getRangeTo(spawn.pos) > 4) {
    creep.moveTo(spawn, { reusePath: policy.reusePathTicks });
  }
}
