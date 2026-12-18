import type { ColonyPolicyConfig } from "../policy/types.js";
import {
  acquireEnergy,
  updateWorkingState,
  upgradeRoomController,
} from "./shared.js";

export function runHarvesterRole(
  creep: Creep,
  policy: ColonyPolicyConfig,
): void {
  const working = updateWorkingState(creep);
  const reusePath = policy.reusePathTicks;

  if (!working) {
    acquireEnergy(creep, reusePath);
    return;
  }

  // Prioridade 1: Spawn e Extensions
  const spawnOrExt = creep.pos.findClosestByPath(FIND_MY_STRUCTURES, {
    filter: (structure) =>
      (structure.structureType === STRUCTURE_SPAWN ||
        structure.structureType === STRUCTURE_EXTENSION) &&
      structure.store.getFreeCapacity(RESOURCE_ENERGY) > 0,
  });

  if (spawnOrExt) {
    if (creep.transfer(spawnOrExt, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
      creep.moveTo(spawnOrExt, { reusePath });
    }
    return;
  }

  // Prioridade 2: Tower abaixo de 80%
  const tower = creep.pos.findClosestByPath(FIND_MY_STRUCTURES, {
    filter: (structure) =>
      structure.structureType === STRUCTURE_TOWER &&
      structure.store.getUsedCapacity(RESOURCE_ENERGY) <
        structure.store.getCapacity(RESOURCE_ENERGY) * 0.8,
  });

  if (tower) {
    if (creep.transfer(tower, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
      creep.moveTo(tower, { reusePath });
    }
    return;
  }

  // Fallback produtivo (zero ociosidade): ajudar a construir ou fazer upgrade
  const site = creep.pos.findClosestByPath(FIND_CONSTRUCTION_SITES);
  if (site) {
    if (creep.build(site) === ERR_NOT_IN_RANGE) {
      creep.moveTo(site, { reusePath });
    }
    return;
  }

  upgradeRoomController(creep, reusePath);
}
