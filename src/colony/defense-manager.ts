import type { AksurimMemoryState } from "../policy/types.js";
import { findCriticalRepairTarget } from "../roles/builder.js";
import { recordTelemetryEvent } from "./telemetry-writer.js";

/**
 * Seleciona o hostil mais perigoso: primeiro HEAL, depois ATTACK/RANGED_ATTACK,
 * desempatando pelo mais próximo do Spawn.
 */
export function selectPriorityHostile(
  room: Room,
  hostiles: Creep[],
): Creep | null {
  if (hostiles.length === 0) {
    return null;
  }

  const spawn = room.find(FIND_MY_SPAWNS)[0];

  const scored = hostiles.map((creep) => {
    const hasHeal = creep.getActiveBodyparts(HEAL) > 0 ? 100 : 0;
    const hasCombat =
      creep.getActiveBodyparts(ATTACK) > 0 ||
      creep.getActiveBodyparts(RANGED_ATTACK) > 0
        ? 50
        : 0;
    const distPenalty = spawn ? spawn.pos.getRangeTo(creep.pos) : 0;
    return { creep, priority: hasHeal + hasCombat - distPenalty };
  });

  scored.sort((a, b) => b.priority - a.priority);
  return scored[0].creep;
}

/**
 * Executa defesa da sala (Towers + ativação automática de Safe Mode sob ameaça real ao Spawn).
 */
export function runRoomDefense(
  room: Room,
  hostiles: Creep[],
  state: AksurimMemoryState,
): Creep | null {
  const towers = room.find<StructureTower>(FIND_MY_STRUCTURES, {
    filter: (structure) => structure.structureType === STRUCTURE_TOWER,
  });

  const priorityTarget = selectPriorityHostile(room, hostiles);

  if (priorityTarget && towers.length > 0) {
    // Prioridade 1: abater hostis imediatamente
    for (const tower of towers) {
      tower.attack(priorityTarget);
    }
  } else if (towers.length > 0) {
    // Prioridade 2: curar creeps aliados feridos (ex.: defender após combate)
    const injuredAllies = room.find(FIND_MY_CREEPS, {
      filter: (creep) => creep.hits < creep.hitsMax,
    });
    if (injuredAllies.length > 0) {
      injuredAllies.sort((a, b) => a.hits / a.hitsMax - b.hits / b.hitsMax);
      const mostInjured = injuredAllies[0];
      for (const tower of towers) {
        if (tower.store.getUsedCapacity(RESOURCE_ENERGY) >= 10) {
          tower.heal(mostInjured);
        }
      }
    } else {
      // Prioridade 3: manutenção de estruturas críticas e Ramparts mantendo reserva de 70% p/ combate
      const repairTarget = findCriticalRepairTarget(room, 0.55);
      if (repairTarget) {
        for (const tower of towers) {
          if (tower.store.getUsedCapacity(RESOURCE_ENERGY) > 700) {
            tower.repair(repairTarget);
          }
        }
      }
    }
  }

  // Trava final de sobrevivência: Safe Mode automático se o Spawn sofrer dano real
  // ou hostil armado encostar no Spawn sem Tower disponível
  const controller = room.controller;
  const spawn = room.find(FIND_MY_SPAWNS)[0];

  if (
    priorityTarget &&
    controller &&
    controller.my &&
    spawn &&
    controller.safeModeAvailable > 0 &&
    !controller.safeMode &&
    !controller.safeModeCooldown
  ) {
    const spawnDamaged = spawn.hits < spawn.hitsMax * 0.9;
    const isArmedHostile =
      priorityTarget.getActiveBodyparts(ATTACK) > 0 ||
      priorityTarget.getActiveBodyparts(RANGED_ATTACK) > 0;
    const hasArmedTower = towers.some(
      (t) => t.store.getUsedCapacity(RESOURCE_ENERGY) >= 10,
    );
    const hasActiveDefender =
      room.find(FIND_MY_CREEPS, {
        filter: (c) => c.memory.role === "defender",
      }).length > 0;
    const dangerCloseUnarmed =
      isArmedHostile &&
      spawn.pos.getRangeTo(priorityTarget.pos) <= 6 &&
      !hasArmedTower &&
      !hasActiveDefender;

    if (spawnDamaged || dangerCloseUnarmed) {
      const res = controller.activateSafeMode();
      if (res === OK) {
        recordTelemetryEvent(state, room.name, "SAFE_MODE_ACTIVATED", {
          reason: spawnDamaged
            ? "spawn_damaged"
            : "hostile_near_spawn_towers_empty",
          hostileOwner: priorityTarget.owner.username,
          spawnHits: spawn.hits,
        });
      }
    }
  }

  return priorityTarget;
}
