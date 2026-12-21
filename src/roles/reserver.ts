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
  if (!targetRoom) {
    return;
  }

  if (creep.room.name !== targetRoom) {
    const exitPos = new RoomPosition(25, 25, targetRoom);
    creep.moveTo(exitPos, { reusePath: policy.reusePathTicks });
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
