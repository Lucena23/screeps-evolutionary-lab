import type { ColonyPolicyConfig } from "../policy/types.js";

/**
 * Mineral Miner (RCL 6+):
 * Extrai o mineral nativo da sala (ex.: Utrium U em W3S57) quando o Extractor está pronto
 * e deposita diretamente no Terminal (ou Storage como fallback).
 */
export function runMineralMinerRole(
  creep: Creep,
  policy: ColonyPolicyConfig,
): void {
  const mineral = creep.room.find(FIND_MINERALS)[0];
  if (!mineral) {
    return;
  }

  const resourceType = mineral.mineralType;
  const carryingMineral = creep.store.getUsedCapacity(resourceType);
  const freeCap = creep.store.getFreeCapacity();

  // Entrega quando cheio, quando o depósito zerou ou quando está perto de morrer (não perder carga)
  const shouldDeliver =
    freeCap === 0 ||
    (carryingMineral > 0 &&
      (mineral.mineralAmount === 0 || (creep.ticksToLive ?? 1500) < 45));

  if (shouldDeliver && carryingMineral > 0) {
    const target: StructureTerminal | StructureStorage | undefined =
      creep.room.terminal &&
      creep.room.terminal.store.getFreeCapacity(resourceType) > 0
        ? creep.room.terminal
        : creep.room.storage &&
            creep.room.storage.store.getFreeCapacity(resourceType) > 0
          ? creep.room.storage
          : undefined;

    if (target) {
      if (creep.transfer(target, resourceType) === ERR_NOT_IN_RANGE) {
        creep.moveTo(target, { reusePath: policy.reusePathTicks });
      }
    }
    return;
  }

  // Se o depósito secou e o creep já está vazio, recicla no Spawn para recuperar energia
  if (mineral.mineralAmount === 0 && carryingMineral === 0) {
    const spawn = creep.room.find(FIND_MY_SPAWNS)[0];
    if (spawn) {
      if (creep.pos.getRangeTo(spawn) <= 1) {
        spawn.recycleCreep(creep);
      } else {
        creep.moveTo(spawn, { reusePath: policy.reusePathTicks });
      }
    }
    return;
  }

  if (creep.pos.getRangeTo(mineral) > 1) {
    creep.moveTo(mineral, { reusePath: policy.reusePathTicks });
    return;
  }

  const extractor = mineral.pos
    .lookFor(LOOK_STRUCTURES)
    .find((s) => s.structureType === STRUCTURE_EXTRACTOR) as
    | StructureExtractor
    | undefined;

  if (!extractor || extractor.cooldown > 0) {
    return;
  }

  creep.harvest(mineral);
}
