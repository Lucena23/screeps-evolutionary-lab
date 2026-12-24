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
  const hasRanged = creep.getActiveBodyparts(RANGED_ATTACK) > 0;
  const hasHeal = creep.getActiveBodyparts(HEAL) > 0;

  if (priorityTarget) {
    if (hasRanged) {
      if (hasHeal && creep.hits < creep.hitsMax) {
        creep.heal(creep);
      }

      // Defesa tática F6.2: se existir Rampart própria a alcance de tiro (<= 3), atira protegido
      const combatRampart = priorityTarget.pos.findInRange<StructureRampart>(
        FIND_MY_STRUCTURES,
        3,
        {
          filter: (s) => s.structureType === STRUCTURE_RAMPART,
        },
      )[0];

      const range = creep.pos.getRangeTo(priorityTarget.pos);
      if (range === 1) {
        creep.rangedMassAttack();
      } else if (range <= 3) {
        creep.rangedAttack(priorityTarget);
      }

      if (combatRampart) {
        if (!creep.pos.isEqualTo(combatRampart.pos)) {
          creep.moveTo(combatRampart.pos, { reusePath: 2 });
        }
        return;
      }

      const enemyIsMelee = priorityTarget.getActiveBodyparts(ATTACK) > 0;
      if (enemyIsMelee && range <= 2) {
        const spawn = creep.room.find(FIND_MY_SPAWNS)[0];
        if (spawn) {
          creep.moveTo(spawn, { reusePath: 1 });
        }
      } else if (range > 2) {
        creep.moveTo(priorityTarget, { reusePath: 2 });
      }
      return;
    }

    // Fallback melee para creeps antigos ainda vivos
    const combatRampart = priorityTarget.pos.findInRange<StructureRampart>(
      FIND_MY_STRUCTURES,
      1,
      {
        filter: (s) => s.structureType === STRUCTURE_RAMPART,
      },
    )[0];

    if (combatRampart) {
      if (!creep.pos.isEqualTo(combatRampart.pos)) {
        creep.moveTo(combatRampart.pos, { reusePath: 2 });
      }
      creep.attack(priorityTarget);
      return;
    }

    // Se estiver gravemente ferido (< 50% HP), recua para a Rampart mais próxima para receber cura da Tower
    if (creep.hits < creep.hitsMax * 0.5) {
      const safeRampart = creep.pos.findClosestByPath<StructureRampart>(
        FIND_MY_STRUCTURES,
        {
          filter: (s) => s.structureType === STRUCTURE_RAMPART,
        },
      );
      if (safeRampart) {
        if (!creep.pos.isEqualTo(safeRampart.pos)) {
          creep.moveTo(safeRampart.pos, { reusePath: 2 });
        }
        if (creep.pos.isNearTo(priorityTarget.pos)) {
          creep.attack(priorityTarget);
        }
        return;
      }
    }

    const res = creep.attack(priorityTarget);
    if (res === ERR_NOT_IN_RANGE) {
      creep.moveTo(priorityTarget, { reusePath: 2 });
    }
    return;
  }

  if (hasHeal && creep.hits < creep.hitsMax) {
    creep.heal(creep);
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
