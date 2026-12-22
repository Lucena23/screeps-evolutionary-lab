import type {
  AksurimMemoryState,
  ColonyPolicyConfig,
} from "../policy/types.js";
import { updateWorkingState } from "./shared.js";

/**
 * Remote Hauler: coleta energia extraída na sala remota (ex.: W4S57) e transporta
 * diretamente para o Storage (ou Spawn/Extensions) da sala natal (W3S57).
 */
export function runRemoteHaulerRole(
  creep: Creep,
  policy: ColonyPolicyConfig,
  state: AksurimMemoryState,
): void {
  const targetRoom = creep.memory.targetRoom;
  const homeRoom = creep.memory.homeRoom;
  if (!targetRoom || !homeRoom) {
    return;
  }

  const delivering = updateWorkingState(creep);
  const reusePath = policy.reusePathTicks;
  const remoteMeta = state.remoteRooms?.[targetRoom];

  if (!delivering) {
    // Se a sala remota teve hostis recentemente, aguarda seguro na sala natal
    if (
      remoteMeta &&
      (remoteMeta.hostileActive || Game.time - remoteMeta.lastHostileTick < 300)
    ) {
      if (creep.room.name !== homeRoom) {
        creep.moveTo(new RoomPosition(25, 25, homeRoom), { reusePath: 3 });
      }
      return;
    }

    if (creep.room.name !== targetRoom) {
      creep.moveTo(new RoomPosition(25, 25, targetRoom), { reusePath });
      return;
    }

    // Checa hostis ao entrar na sala remota
    const hostiles = creep.room.find(FIND_HOSTILE_CREEPS);
    if (hostiles.length > 0) {
      if (state.remoteRooms && state.remoteRooms[targetRoom]) {
        state.remoteRooms[targetRoom].hostileActive = true;
        state.remoteRooms[targetRoom].lastHostileTick = Game.time;
      }
      creep.moveTo(new RoomPosition(25, 25, homeRoom), { reusePath: 3 });
      return;
    }

    const assignedSource = creep.memory.sourceId
      ? Game.getObjectById(creep.memory.sourceId)
      : null;

    // Prioridade 1: energia caída no chão (filtrada pela Source dedicada quando atribuída)
    const dropped = assignedSource
      ? assignedSource.pos.findInRange(FIND_DROPPED_RESOURCES, 3, {
          filter: (r) => r.resourceType === RESOURCE_ENERGY && r.amount >= 50,
        })
      : creep.room.find(FIND_DROPPED_RESOURCES, {
          filter: (r) => r.resourceType === RESOURCE_ENERGY && r.amount >= 50,
        });
    if (dropped.length > 0) {
      dropped.sort((a, b) => b.amount - a.amount);
      if (creep.pickup(dropped[0]) === ERR_NOT_IN_RANGE) {
        creep.moveTo(dropped[0], { reusePath });
      }
      return;
    }

    // Prioridade 2: container remoto com energia (da Source dedicada quando atribuída)
    const containers = assignedSource
      ? assignedSource.pos.findInRange<StructureContainer>(FIND_STRUCTURES, 2, {
          filter: (s) =>
            s.structureType === STRUCTURE_CONTAINER &&
            s.store.getUsedCapacity(RESOURCE_ENERGY) >= 100,
        })
      : creep.room.find<StructureContainer>(FIND_STRUCTURES, {
          filter: (s) =>
            s.structureType === STRUCTURE_CONTAINER &&
            s.store.getUsedCapacity(RESOURCE_ENERGY) >= 100,
        });
    if (containers.length > 0) {
      containers.sort(
        (a, b) =>
          b.store.getUsedCapacity(RESOURCE_ENERGY) -
          a.store.getUsedCapacity(RESOURCE_ENERGY),
      );
      if (creep.withdraw(containers[0], RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
        creep.moveTo(containers[0], { reusePath });
      }
      return;
    }

    // Sem energia pronta ainda: aguarda próximo à sua Source dedicada (evita ping-pong de borda e disputa)
    const activeMiner = creep.room.find(FIND_MY_CREEPS, {
      filter: (c) =>
        c.memory.role === "remoteMiner" &&
        (!creep.memory.sourceId || c.memory.sourceId === creep.memory.sourceId),
    })[0];
    const waitTarget =
      assignedSource ?? activeMiner ?? creep.room.find(FIND_SOURCES)[0];
    if (waitTarget && creep.pos.getRangeTo(waitTarget.pos) > 2) {
      creep.moveTo(waitTarget, { reusePath, range: 2 });
    } else if (
      creep.pos.x === 0 ||
      creep.pos.x === 49 ||
      creep.pos.y === 0 ||
      creep.pos.y === 49
    ) {
      creep.moveTo(new RoomPosition(25, 25, targetRoom), { reusePath });
    }
    return;
  }

  // Entregando na sala natal
  if (creep.room.name !== homeRoom) {
    creep.moveTo(new RoomPosition(25, 25, homeRoom), { reusePath });
    return;
  }

  // Prioridade 1: Storage (pulmão central)
  const storage = creep.room.storage;
  if (storage && storage.store.getFreeCapacity(RESOURCE_ENERGY) > 0) {
    if (creep.transfer(storage, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
      creep.moveTo(storage, { reusePath });
    }
    return;
  }

  // Fallback: Spawn/Extensions ou Tower
  const target = creep.pos.findClosestByPath(FIND_MY_STRUCTURES, {
    filter: (s) =>
      (s.structureType === STRUCTURE_SPAWN ||
        s.structureType === STRUCTURE_EXTENSION ||
        s.structureType === STRUCTURE_TOWER) &&
      s.store.getFreeCapacity(RESOURCE_ENERGY) > 0,
  });
  if (target) {
    if (creep.transfer(target, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
      creep.moveTo(target, { reusePath });
    }
  }
}
