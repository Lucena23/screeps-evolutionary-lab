import type {
  AksurimMemoryState,
  ColonyPolicyConfig,
} from "../policy/types.js";
import { selectPriorityHostile } from "../colony/defense-manager.js";

/**
 * Remote Defender: atravessa para a sala remota sob ataque (ex.: W4S57),
 * elimina NPC Invaders e Invader Cores, limpa a flag hostileActive assim que
 * a sala fica segura e faz patrulha preventiva pelo restante da sua vida útil.
 */
export function runRemoteDefenderRole(
  creep: Creep,
  policy: ColonyPolicyConfig,
  state: AksurimMemoryState,
): void {
  const targetRoom = creep.memory.targetRoom;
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
    if (creep.hits < creep.hitsMax && creep.getActiveBodyparts(HEAL) > 0) {
      creep.heal(creep);
    }
    creep.moveTo(new RoomPosition(25, 25, targetRoom), {
      reusePath: policy.reusePathTicks,
    });
    return;
  }

  const hostiles = creep.room.find(FIND_HOSTILE_CREEPS);
  const priorityHostile = selectPriorityHostile(creep.room, hostiles);
  const hasRanged = creep.getActiveBodyparts(RANGED_ATTACK) > 0;
  const hasHeal = creep.getActiveBodyparts(HEAL) > 0;

  if (priorityHostile) {
    remoteMeta.hostileActive = true;
    remoteMeta.lastHostileTick = Game.time;

    // RANGED_ATTACK + HEAL executam simultaneamente no mesmo tick
    if (hasRanged) {
      if (hasHeal && creep.hits < creep.hitsMax) {
        creep.heal(creep);
      }
      const range = creep.pos.getRangeTo(priorityHostile.pos);
      if (range === 1) {
        creep.rangedMassAttack();
      } else if (range <= 3) {
        creep.rangedAttack(priorityHostile);
      }

      const enemyIsMelee = priorityHostile.getActiveBodyparts(ATTACK) > 0;
      if (enemyIsMelee && range <= 2) {
        // Kiting contra inimigo melee: afasta mantendo alcance 3
        const fleeX = Math.max(
          2,
          Math.min(47, creep.pos.x + (creep.pos.x - priorityHostile.pos.x)),
        );
        const fleeY = Math.max(
          2,
          Math.min(47, creep.pos.y + (creep.pos.y - priorityHostile.pos.y)),
        );
        creep.moveTo(fleeX, fleeY, { reusePath: 1 });
      } else if (range > 2) {
        // Fecha distância até alcance 2 para impedir que Ranged Invader fuja
        creep.moveTo(priorityHostile, { reusePath: 2 });
      }
      return;
    }

    // Fallback melee para creeps antigos ainda vivos
    const attackRes = creep.attack(priorityHostile);
    if (attackRes === ERR_NOT_IN_RANGE) {
      if (hasHeal && creep.hits < creep.hitsMax) {
        creep.heal(creep);
      }
      creep.moveTo(priorityHostile, { reusePath: 2 });
    }
    return;
  }

  // Verifica também Invader Cores ou estruturas hostis na sala remota
  const hostileCore = creep.room.find(FIND_HOSTILE_STRUCTURES)[0];
  if (hostileCore) {
    remoteMeta.hostileActive = true;
    remoteMeta.lastHostileTick = Game.time;
    if (hasRanged) {
      if (hasHeal && creep.hits < creep.hitsMax) {
        creep.heal(creep);
      }
      const range = creep.pos.getRangeTo(hostileCore.pos);
      if (range === 1) {
        creep.rangedMassAttack();
      } else if (range <= 3) {
        creep.rangedAttack(hostileCore);
      }
      if (range > 1) {
        creep.moveTo(hostileCore, { reusePath: 3 });
      }
      return;
    }
    const attackRes = creep.attack(hostileCore);
    if (attackRes === ERR_NOT_IN_RANGE) {
      if (hasHeal && creep.hits < creep.hitsMax) {
        creep.heal(creep);
      }
      creep.moveTo(hostileCore, { reusePath: 3 });
    }
    return;
  }

  // Sala 100% limpa! Libera retorno imediato de reserver, remoteMiner e remoteHauler
  remoteMeta.hostileActive = false;
  remoteMeta.lastHostileTick = -1000;

  if (creep.hits < creep.hitsMax && creep.getActiveBodyparts(HEAL) > 0) {
    creep.heal(creep);
  }

  // Patrulha preventiva no centro da sala remota (sempre fora das bordas 0/49)
  const center = new RoomPosition(25, 25, targetRoom);
  if (
    creep.pos.x === 0 ||
    creep.pos.x === 49 ||
    creep.pos.y === 0 ||
    creep.pos.y === 49 ||
    creep.pos.getRangeTo(center) > 6
  ) {
    creep.moveTo(center, { reusePath: policy.reusePathTicks });
  }
}
