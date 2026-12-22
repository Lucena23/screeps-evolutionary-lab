import type {
  AksurimMemoryState,
  ColonyPolicyConfig,
} from "../policy/types.js";
import { recordTelemetryEvent } from "../colony/telemetry-writer.js";

/**
 * Reserver: desloca-se até a sala alvo (ex.: W4S57) e mantém o Room Controller
 * reservado (bloqueando claims de terceiros e dobrando a energia das fontes).
 */
export function runReserverRole(
  creep: Creep,
  policy: ColonyPolicyConfig,
  state: AksurimMemoryState,
): void {
  const targetRoom = creep.memory.targetRoom;
  const homeRoom = creep.memory.homeRoom;
  if (!targetRoom) {
    return;
  }

  if (!state.remoteRooms) {
    state.remoteRooms = {};
  }
  if (!state.remoteRooms[targetRoom]) {
    state.remoteRooms[targetRoom] = {
      lastHostileTick: -1000,
      hostileActive: false,
      sourceIds: [],
    };
  }
  const remoteMeta = state.remoteRooms[targetRoom];

  if (creep.room.name !== targetRoom) {
    // Segurança: não entra na sala remota enquanto houver hostil ativo
    if (
      remoteMeta.hostileActive ||
      Game.time - remoteMeta.lastHostileTick < 300
    ) {
      return;
    }
    const exitPos = new RoomPosition(25, 25, targetRoom);
    creep.moveTo(exitPos, { reusePath: policy.reusePathTicks });
    return;
  }

  // Se encontrar hostil dentro da sala remota, sinaliza ataque e recua imediatamente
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
    if (homeRoom) {
      creep.moveTo(new RoomPosition(25, 25, homeRoom), { reusePath: 3 });
    }
    return;
  }

  const controller = creep.room.controller;
  if (!controller) {
    return;
  }

  if (!state.roomReservations) {
    state.roomReservations = {};
  }
  const currentTicks = controller.reservation?.ticksToEnd ?? 0;
  state.roomReservations[targetRoom] = {
    ticksRemaining: currentTicks,
    observedAtTick: Game.time,
  };

  const res = creep.reserveController(controller);
  if (res === ERR_NOT_IN_RANGE) {
    creep.moveTo(controller, { reusePath: policy.reusePathTicks });
  } else if (res === OK && (currentTicks < 20 || Game.time % 100 === 0)) {
    recordTelemetryEvent(state, targetRoom, "ROOM_RESERVED", {
      targetRoom,
      ticksToEnd: currentTicks,
      creepName: creep.name,
    });
  }
}
