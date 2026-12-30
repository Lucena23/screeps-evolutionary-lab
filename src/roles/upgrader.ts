import type { ColonyPolicyConfig } from "../policy/types.js";
import {
  acquireEnergy,
  updateWorkingState,
  upgradeRoomController,
} from "./shared.js";

const ORION_ROOM_SIGN = "Lucena · Peaceful colony";

export function runUpgraderRole(
  creep: Creep,
  policy: ColonyPolicyConfig,
): void {
  const controller = creep.room.controller;
  if (
    controller &&
    controller.my &&
    controller.sign?.text !== ORION_ROOM_SIGN
  ) {
    if (creep.pos.getRangeTo(controller) > 1) {
      creep.moveTo(controller, { reusePath: policy.reusePathTicks });
    } else {
      creep.signController(controller, ORION_ROOM_SIGN);
    }
    return;
  }

  const working = updateWorkingState(creep);
  const reusePath = policy.reusePathTicks;

  if (!working) {
    acquireEnergy(creep, reusePath);
    return;
  }

  // Modo Bombeiro sob ataque: se alguma Tower estiver crítica (< 200 E), abastece imediatamente
  if (creep.room.find(FIND_HOSTILE_CREEPS).length > 0) {
    const criticalTower = creep.pos.findClosestByPath<StructureTower>(
      FIND_MY_STRUCTURES,
      {
        filter: (s) =>
          s.structureType === STRUCTURE_TOWER &&
          s.store.getUsedCapacity(RESOURCE_ENERGY) < 200,
      },
    );
    if (criticalTower) {
      if (creep.transfer(criticalTower, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
        creep.moveTo(criticalTower, { reusePath: 2 });
      }
      return;
    }
  }

  upgradeRoomController(creep, reusePath);
}
