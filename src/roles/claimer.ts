import type {
  AksurimMemoryState,
  ColonyPolicyConfig,
} from "../policy/types.js";
import { recordTelemetryEvent } from "../colony/telemetry-writer.js";

/**
 * Claimer (GCL 2+): atravessa até a sala marcada pela Flag CLAIM_<ROOM>,
 * reivindica o Controller (claimController) e planta automaticamente o Spawn
 * exatamente na posição da Flag CLAIM_<ROOM>.
 */
export function runClaimerRole(
  creep: Creep,
  policy: ColonyPolicyConfig,
  state: AksurimMemoryState,
): void {
  const targetRoom = creep.memory.targetRoom;
  if (!targetRoom) {
    return;
  }

  const claimFlag = Game.flags[`CLAIM_${targetRoom}`];

  if (creep.room.name !== targetRoom) {
    const dest = claimFlag
      ? claimFlag.pos
      : new RoomPosition(25, 25, targetRoom);
    creep.moveTo(dest, { reusePath: policy.reusePathTicks });
    return;
  }

  const controller = creep.room.controller;
  if (!controller) {
    return;
  }

  if (!controller.my) {
    const res = creep.claimController(controller);
    if (res === ERR_NOT_IN_RANGE) {
      creep.moveTo(controller, { reusePath: policy.reusePathTicks });
    } else if (res === OK) {
      recordTelemetryEvent(state, targetRoom, "ROOM_CLAIMED", {
        creepName: creep.name,
        targetRoom,
        gclLevel: Game.gcl.level,
      });
    }
    return;
  }

  // Sala já é nossa! Planta automaticamente o Spawn na posição da Flag CLAIM_<ROOM>
  if (claimFlag && claimFlag.pos.roomName === targetRoom) {
    const hasSpawn = creep.room.find(FIND_MY_SPAWNS).length > 0;
    const hasSpawnSite =
      creep.room.find(FIND_MY_CONSTRUCTION_SITES, {
        filter: (s) => s.structureType === STRUCTURE_SPAWN,
      }).length > 0;

    if (!hasSpawn && !hasSpawnSite) {
      const siteRes = creep.room.createConstructionSite(
        claimFlag.pos.x,
        claimFlag.pos.y,
        STRUCTURE_SPAWN,
      );
      if (siteRes === OK) {
        recordTelemetryEvent(state, targetRoom, "CONSTRUCTION_PLANNED", {
          structureType: STRUCTURE_SPAWN,
          x: claimFlag.pos.x,
          y: claimFlag.pos.y,
          rcl: controller.level,
        });
      }
    }
  }
}
