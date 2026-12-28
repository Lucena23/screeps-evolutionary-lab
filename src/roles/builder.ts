import type { ColonyPolicyConfig } from "../policy/types.js";
import {
  acquireEnergy,
  updateWorkingState,
  upgradeRoomController,
} from "./shared.js";

const RAMPART_EMERGENCY_HITS = 10000;

export function getRampartTargetHits(rcl: number): number {
  if (rcl >= 5) return 500000;
  if (rcl >= 4) return 250000;
  return 100000;
}

export function findCriticalRepairTarget(
  room: Room,
  thresholdRatio: number,
): Structure | null {
  // Prioridade 1: Rampart recém-construída em risco de decair (< 10k hits)
  const emergencyRamparts = room.find(FIND_MY_STRUCTURES, {
    filter: (structure) =>
      structure.structureType === STRUCTURE_RAMPART &&
      structure.hits < RAMPART_EMERGENCY_HITS,
  });
  if (emergencyRamparts.length > 0) {
    emergencyRamparts.sort((a, b) => a.hits - b.hits);
    return emergencyRamparts[0];
  }

  // Prioridade 2: Containers e estradas abaixo do limiar configurado
  const structures = room.find(FIND_STRUCTURES, {
    filter: (structure) =>
      (structure.structureType === STRUCTURE_CONTAINER ||
        structure.structureType === STRUCTURE_ROAD) &&
      structure.hits < structure.hitsMax * thresholdRatio,
  });

  if (structures.length > 0) {
    structures.sort((a, b) => a.hits / a.hitsMax - b.hits / b.hitsMax);
    return structures[0];
  }

  return null;
}

/**
 * Fortificação gradual de Ramparts até o teto seguro do RCL atual (roda APÓS obras pendentes).
 */
export function findRampartFortifyTarget(room: Room): Structure | null {
  const rcl = room.controller?.level ?? 3;
  const targetHits = getRampartTargetHits(rcl);
  const ramparts = room.find(FIND_MY_STRUCTURES, {
    filter: (structure) =>
      structure.structureType === STRUCTURE_RAMPART &&
      structure.hits < targetHits,
  });
  if (ramparts.length > 0) {
    ramparts.sort((a, b) => a.hits - b.hits);
    return ramparts[0];
  }
  return null;
}

export function runBuilderRole(creep: Creep, policy: ColonyPolicyConfig): void {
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

  // Prioridade 1: reparar ramparts em risco, containers e estradas críticas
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

  // Prioridade 2: construir estruturas críticas primeiro, depois demais obras
  const sites = creep.room.find(FIND_CONSTRUCTION_SITES);
  if (sites.length > 0) {
    const prioritySite =
      sites.find(
        (site) =>
          site.structureType === STRUCTURE_TOWER ||
          site.structureType === STRUCTURE_LINK ||
          site.structureType === STRUCTURE_EXTENSION ||
          site.structureType === STRUCTURE_STORAGE ||
          site.structureType === STRUCTURE_TERMINAL ||
          site.structureType === STRUCTURE_CONTAINER ||
          site.structureType === STRUCTURE_RAMPART,
      ) ?? sites[0];

    if (creep.build(prioritySite) === ERR_NOT_IN_RANGE) {
      creep.moveTo(prioritySite, { reusePath });
    }
    return;
  }

  // Prioridade 3: sem obras pendentes, fortifica Ramparts até o teto do RCL
  const fortifyTarget = findRampartFortifyTarget(creep.room);
  if (fortifyTarget) {
    if (creep.repair(fortifyTarget) === ERR_NOT_IN_RANGE) {
      creep.moveTo(fortifyTarget, { reusePath });
    }
    return;
  }

  // Sem obras nem reparos/fortificações pendentes: acelera o Controller
  upgradeRoomController(creep, reusePath);
}
