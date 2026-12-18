export function updateWorkingState(creep: Creep): boolean {
  if (creep.memory.working && creep.store[RESOURCE_ENERGY] === 0) {
    creep.memory.working = false;
  } else if (
    !creep.memory.working &&
    creep.store.getFreeCapacity(RESOURCE_ENERGY) === 0
  ) {
    creep.memory.working = true;
  }
  return Boolean(creep.memory.working);
}

/**
 * Coleta energia priorizando recursos caídos (evita decaimento),
 * depois containers/storage com saldo e por fim a Source mais próxima.
 */
export function acquireEnergy(creep: Creep, reusePath: number): void {
  const dropped = creep.pos.findClosestByPath(FIND_DROPPED_RESOURCES, {
    filter: (res) => res.resourceType === RESOURCE_ENERGY && res.amount >= 30,
  });

  if (dropped) {
    if (creep.pickup(dropped) === ERR_NOT_IN_RANGE) {
      creep.moveTo(dropped, { reusePath });
    }
    return;
  }

  const container = creep.pos.findClosestByPath(FIND_STRUCTURES, {
    filter: (structure) =>
      (structure.structureType === STRUCTURE_CONTAINER ||
        structure.structureType === STRUCTURE_STORAGE) &&
      structure.store.getUsedCapacity(RESOURCE_ENERGY) >= 50,
  });

  if (container) {
    if (creep.withdraw(container, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
      creep.moveTo(container, { reusePath });
    }
    return;
  }

  const source =
    creep.pos.findClosestByPath(FIND_SOURCES_ACTIVE) ??
    creep.room.find(FIND_SOURCES)[0];

  if (source) {
    if (creep.harvest(source) === ERR_NOT_IN_RANGE) {
      creep.moveTo(source, { reusePath });
    }
  }
}

export function upgradeRoomController(creep: Creep, reusePath: number): void {
  const controller = creep.room.controller;
  if (!controller) {
    return;
  }
  if (creep.upgradeController(controller) === ERR_NOT_IN_RANGE) {
    creep.moveTo(controller, { reusePath });
  }
}
