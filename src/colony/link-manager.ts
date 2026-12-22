/**
 * Gerenciador de Links (RCL 5+): teletransporta energia do Link próximo ao Storage
 * diretamente para o Link próximo ao Controller, reduzindo drasticamente o tempo de
 * viagem dos upgraders e o consumo de CPU.
 */
export function runRoomLinks(room: Room): void {
  const controller = room.controller;
  const storage = room.storage;
  if (!controller || !controller.my || controller.level < 5 || !storage) {
    return;
  }

  const links = room.find<StructureLink>(FIND_MY_STRUCTURES, {
    filter: (s) => s.structureType === STRUCTURE_LINK,
  });
  if (links.length < 2) {
    return;
  }

  const storageLink = links.find((l) => l.pos.inRangeTo(storage.pos, 2));
  const controllerLink = links.find(
    (l) => l.id !== storageLink?.id && l.pos.inRangeTo(controller.pos, 3),
  );

  if (!storageLink || !controllerLink) {
    return;
  }

  if (
    storageLink.cooldown === 0 &&
    storageLink.store.getUsedCapacity(RESOURCE_ENERGY) >= 400 &&
    controllerLink.store.getFreeCapacity(RESOURCE_ENERGY) >= 400
  ) {
    storageLink.transferEnergy(controllerLink);
  }
}
