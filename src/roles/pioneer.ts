import type { ColonyPolicyConfig } from "../policy/types.js";
import {
  acquireEnergy,
  updateWorkingState,
  upgradeRoomController,
} from "./shared.js";

/**
 * Pioneer (Bootstrap de 2ª colônia GCL 2+): atravessa da sala-mãe para a nova
 * sala conquistada (ex.: W4S57), colhe energia localmente e constrói com
 * prioridade absoluta o Spawn2 (e depois Containers/Extensions/Towers).
 */
export function runPioneerRole(
  creep: Creep,
  policy: ColonyPolicyConfig,
): void {
  const targetRoom = creep.memory.targetRoom;
  if (!targetRoom) {
    return;
  }

  const reusePath = policy.reusePathTicks;

  if (creep.room.name !== targetRoom) {
    const claimFlag = Game.flags[`CLAIM_${targetRoom}`];
    const dest = claimFlag
      ? claimFlag.pos
      : new RoomPosition(25, 25, targetRoom);
    creep.moveTo(dest, { reusePath });
    return;
  }

  // Modo Evasivo (Insight validado do ORION): foge de invasor armado se a sala ainda não tem Torre
  const hostiles = creep.room.find(FIND_HOSTILE_CREEPS);
  if (hostiles.length > 0) {
    const hasTower =
      creep.room.find(FIND_MY_STRUCTURES, {
        filter: (s) => s.structureType === STRUCTURE_TOWER,
      }).length > 0;
    if (!hasTower) {
      const threat = creep.pos.findClosestByRange(hostiles);
      if (threat && creep.pos.getRangeTo(threat.pos) <= 6) {
        const fleeX = Math.max(
          2,
          Math.min(47, creep.pos.x + (creep.pos.x - threat.pos.x)),
        );
        const fleeY = Math.max(
          2,
          Math.min(47, creep.pos.y + (creep.pos.y - threat.pos.y)),
        );
        creep.moveTo(fleeX, fleeY, { reusePath: 1 });
        return;
      }
    }
  }

  const working = updateWorkingState(creep);
  if (!working) {
    acquireEnergy(creep, reusePath);
    return;
  }

  // Se já existe Spawn pronto e precisando de energia, abastece primeiro
  const spawn = creep.room.find(FIND_MY_SPAWNS, {
    filter: (s) => s.store.getFreeCapacity(RESOURCE_ENERGY) > 0,
  })[0];
  if (spawn) {
    if (creep.transfer(spawn, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
      creep.moveTo(spawn, { reusePath });
    }
    return;
  }

  // Prioridade máxima: construir o Spawn2 e infraestrutura inicial
  const sites = creep.room.find(FIND_MY_CONSTRUCTION_SITES);
  if (sites.length > 0) {
    const prioritySite =
      sites.find((s) => s.structureType === STRUCTURE_SPAWN) ??
      sites.find(
        (s) =>
          s.structureType === STRUCTURE_EXTENSION ||
          s.structureType === STRUCTURE_CONTAINER ||
          s.structureType === STRUCTURE_TOWER,
      ) ??
      sites[0];

    if (creep.build(prioritySite) === ERR_NOT_IN_RANGE) {
      creep.moveTo(prioritySite, { reusePath });
    }
    return;
  }

  // Sem obras pendentes: acelera o Controller da nova colônia
  upgradeRoomController(creep, reusePath);
}
