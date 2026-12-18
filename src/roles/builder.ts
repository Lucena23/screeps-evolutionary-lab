import type { ColonyPolicyConfig } from "../policy/types.js";
import {
  acquireEnergy,
  updateWorkingState,
  upgradeRoomController,
} from "./shared.js";

export function findCriticalRepairTarget(
  room: Room,
  thresholdRatio: number,
): Structure | null {
  const structures = room.find(FIND_STRUCTURES, {
    filter: (structure) =>
      (structure.structureType === STRUCTURE_CONTAINER ||
        structure.structureType === STRUCTURE_ROAD) &&
      structure.hits < structure.hitsMax * thresholdRatio,
  });

  if (structures.length === 0) {
    return null;
  }

  structures.sort((a, b) => a.hits / a.hitsMax - b.hits / b.hitsMax);
  return structures[0];
}

export function runBuilderRole(creep: Creep, policy: ColonyPolicyConfig): void {
  const working = updateWorkingState(creep);
  const reusePath = policy.reusePathTicks;

  if (!working) {
    acquireEnergy(creep, reusePath);
    return;
  }

  // Prioridade 1: reparar containers e estradas críticas
  const repairTarget = findCriticalRepairTarget(
    creep.room,
    policy.repairThresholdRatio,
  );
  if (repairTarget) {
    if (creep.repair(repairTarget) === ERR_NOT_IN_RANGE) {
      creep.moveTo(repairTarget, { reusePath });
    }
    return;
  }

  // Prioridade 2: construir extensions/containers primeiro, depois demais obras
  const sites = creep.room.find(FIND_CONSTRUCTION_SITES);
  if (sites.length > 0) {
    const prioritySite =
      sites.find(
        (site) =>
          site.structureType === STRUCTURE_EXTENSION ||
          site.structureType === STRUCTURE_CONTAINER ||
          site.structureType === STRUCTURE_TOWER,
      ) ?? sites[0];

    if (creep.build(prioritySite) === ERR_NOT_IN_RANGE) {
      creep.moveTo(prioritySite, { reusePath });
    }
    return;
  }

  // Sem obras nem reparos urgentes: acelera o Controller
  upgradeRoomController(creep, reusePath);
}
