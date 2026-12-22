import type {
  AksurimMemoryState,
  ColonyPolicyConfig,
} from "../policy/types.js";
import { recordTelemetryEvent } from "../colony/telemetry-writer.js";

/**
 * Remote Miner: desloca-se até uma sala vizinha reservada (ex.: W4S57),
 * registra os IDs das fontes e extrai 10 energia/tick continuamente.
 * Se detectar hostis na sala remota, registra alerta e recua para a sala natal.
 */
export function runRemoteMinerRole(
  creep: Creep,
  policy: ColonyPolicyConfig,
  state: AksurimMemoryState,
): void {
  const targetRoom = creep.memory.targetRoom;
  const homeRoom = creep.memory.homeRoom;
  if (!targetRoom || !homeRoom) {
    return;
  }

  if (!state.remoteRooms) {
    state.remoteRooms = {};
  }
  if (!state.remoteRooms[targetRoom]) {
    state.remoteRooms[targetRoom] = { lastHostileTick: -1000, sourceIds: [] };
  }
  const remoteMeta = state.remoteRooms[targetRoom];

  if (creep.room.name !== targetRoom) {
    if (
      remoteMeta.hostileActive ||
      Game.time - remoteMeta.lastHostileTick < 300
    ) {
      return;
    }
    creep.moveTo(new RoomPosition(25, 25, targetRoom), {
      reusePath: policy.reusePathTicks,
    });
    return;
  }

  // Segurança: se houver hostis na sala remota, recua imediatamente
  const hostiles = creep.room.find(FIND_HOSTILE_CREEPS);
  if (hostiles.length > 0) {
    const prevAlert = remoteMeta.lastHostileTick;
    remoteMeta.hostileActive = true;
    remoteMeta.lastHostileTick = Game.time;
    if (Game.time - prevAlert >= 50) {
      recordTelemetryEvent(state, targetRoom, "HOSTILE_DETECTED", {
        count: hostiles.length,
        owner: hostiles[0].owner.username,
        remote: true,
      });
    }
    creep.moveTo(new RoomPosition(25, 25, homeRoom), { reusePath: 3 });
    return;
  }

  // Descobre e memoriza as fontes da sala remota
  const sources = creep.room.find(FIND_SOURCES);
  if (sources.length > 0 && remoteMeta.sourceIds.length !== sources.length) {
    remoteMeta.sourceIds = sources.map((s) => s.id);
  }

  const source = creep.memory.sourceId
    ? Game.getObjectById(creep.memory.sourceId)
    : sources[0];

  if (!source) {
    return;
  }

  const res = creep.harvest(source);
  if (res === ERR_NOT_IN_RANGE) {
    creep.moveTo(source, { reusePath: policy.reusePathTicks });
    return;
  }

  // Se tiver energia no carry, repara container adjacente ou solta no chão para o remoteHauler
  if (creep.store.getUsedCapacity(RESOURCE_ENERGY) > 0) {
    const container = source.pos.findInRange<StructureContainer>(
      FIND_STRUCTURES,
      1,
      {
        filter: (s) => s.structureType === STRUCTURE_CONTAINER,
      },
    )[0];
    if (container && container.hits < container.hitsMax * 0.85) {
      creep.repair(container);
    } else if (creep.store.getFreeCapacity(RESOURCE_ENERGY) === 0) {
      if (container && container.store.getFreeCapacity(RESOURCE_ENERGY) > 0) {
        creep.transfer(container, RESOURCE_ENERGY);
      } else {
        creep.drop(RESOURCE_ENERGY);
      }
    }
  }
}
