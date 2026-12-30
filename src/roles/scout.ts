import type { AksurimMemoryState } from "../policy/types.js";
import { recordTelemetryEvent } from "../colony/telemetry-writer.js";

const SCOUT_REFRESH_TICKS = 10000;

/**
 * Seleciona a próxima sala adjacente que ainda não foi mapeada (ou cujo scan expirou).
 */
export function findNextRoomToScout(
  homeRoomName: string,
  state: AksurimMemoryState,
): string | null {
  const exits = Game.map.describeExits(homeRoomName);
  if (!exits) return null;

  const scouted = state.scoutedRooms ?? {};
  for (const dir in exits) {
    const adjRoom = exits[dir as ExitKey];
    if (!adjRoom) continue;
    // Pula salas que já são nossas
    if (Game.rooms[adjRoom]?.controller?.my) continue;
    const rec = scouted[adjRoom];
    if (!rec || Game.time - rec.scannedAtTick >= SCOUT_REFRESH_TICKS) {
      return adjRoom;
    }
  }
  return null;
}

/**
 * Pontua objetivamente uma sala candidata para expansão autônoma (GCL 3+):
 * - 2 fontes (+40) vs 1 fonte (+10)
 * - Mineral inédito não possuído pelas salas atuais (+25)
 * - Defensibilidade: 1-2 saídas (+25), 3 saídas (+10), 4 saídas (+0)
 * - Controller neutro (+15), Invader Core (-5), outro player (-100)
 */
function scoreCandidateRoom(room: Room): {
  sources: number;
  mineral: string;
  exits: number;
  owner: string | null;
  hasInvaderCore: boolean;
  score: number;
} {
  const sources = room.find(FIND_SOURCES).length;
  const minObj = room.find(FIND_MINERALS)[0];
  const mineral = minObj ? minObj.mineralType : "NONE";

  const exitsMap = Game.map.describeExits(room.name);
  let exits = 0;
  if (exitsMap) {
    for (const k in exitsMap) {
      if (exitsMap[k as ExitKey]) exits += 1;
    }
  }

  // Coleta minerais já possuídos pelas nossas salas
  const ownedMinerals: Record<string, boolean> = {};
  for (const rName in Game.rooms) {
    const r = Game.rooms[rName];
    if (r.controller?.my) {
      const m = r.find(FIND_MINERALS)[0];
      if (m) ownedMinerals[m.mineralType] = true;
    }
  }

  const owner = room.controller?.owner?.username ?? null;
  const hasInvaderCore =
    room.find(FIND_HOSTILE_STRUCTURES, {
      filter: (s) => s.structureType === STRUCTURE_INVADER_CORE,
    }).length > 0;

  let score = 0;
  if (!room.controller) {
    score = -100; // Highway ou Source Keeper room
  } else {
    score += sources >= 2 ? 40 : sources === 1 ? 10 : -50;
    if (mineral !== "NONE" && !ownedMinerals[mineral]) {
      score += 25;
    }
    if (exits <= 2) score += 25;
    else if (exits === 3) score += 10;

    if (owner) score -= 100;
    else if (hasInvaderCore) score -= 5;
    else score += 15;
  }

  return { sources, mineral, exits, owner, hasInvaderCore, score };
}

/**
 * Scout Autônomo (Item 4 — v2.1.0, corpo ultra-barato [MOVE] = 50 energia):
 * Mapeia salas adjacentes, pontua candidatas de expansão e registra no Memory para o ORION.
 */
export function runScoutRole(
  creep: Creep,
  state: AksurimMemoryState,
): void {
  const homeRoom = creep.memory.homeRoom ?? creep.room.name;
  let targetRoom = creep.memory.targetRoom;

  if (!targetRoom) {
    targetRoom = findNextRoomToScout(homeRoom, state) ?? undefined;
    if (!targetRoom) {
      // Todas as salas vizinhas já mapeadas: recicla no Spawn
      if (creep.room.name !== homeRoom) {
        creep.moveTo(new RoomPosition(25, 25, homeRoom), { reusePath: 15 });
      } else {
        const spawn = creep.room.find(FIND_MY_SPAWNS)[0];
        if (spawn) {
          if (creep.pos.getRangeTo(spawn) <= 1) spawn.recycleCreep(creep);
          else creep.moveTo(spawn, { reusePath: 10 });
        }
      }
      return;
    }
    creep.memory.targetRoom = targetRoom;
  }

  if (creep.room.name !== targetRoom) {
    creep.moveTo(new RoomPosition(25, 25, targetRoom), { reusePath: 15 });
    return;
  }

  // Chegou na sala alvo: se for nossa futura expansão neutra (W5S57), assina o Controller antes de sair
  const plannedExpansionSign = "Planned expansion — Lucena";
  const ctrl = creep.room.controller;
  if (
    targetRoom === "W5S57" &&
    ctrl &&
    !ctrl.owner &&
    ctrl.sign?.text !== plannedExpansionSign
  ) {
    if (creep.pos.getRangeTo(ctrl) > 1) {
      creep.moveTo(ctrl, { reusePath: 10 });
      return;
    }
    creep.signController(ctrl, plannedExpansionSign);
  }

  // Faz a leitura completa e registra o score
  if (!state.scoutedRooms) {
    state.scoutedRooms = {};
  }
  const info = scoreCandidateRoom(creep.room);
  state.scoutedRooms[targetRoom] = {
    room: targetRoom,
    sources: info.sources,
    mineral: info.mineral,
    exits: info.exits,
    owner: info.owner,
    hasInvaderCore: info.hasInvaderCore,
    score: info.score,
    scannedAtTick: Game.time,
  };

  recordTelemetryEvent(state, homeRoom, "ROOM_SCOUTED", {
    scoutedRoom: targetRoom,
    score: info.score,
    sources: info.sources,
    mineral: info.mineral,
    exits: info.exits,
    owner: info.owner,
    hasInvaderCore: info.hasInvaderCore,
  });

  // Limpa targetRoom para escolher a próxima vizinha no próximo tick
  creep.memory.targetRoom = undefined;
}
