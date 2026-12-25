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
    creep.memory.idleSinceTick = undefined;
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
    creep.memory.idleSinceTick = undefined;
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

  // Marca o início do período sem hostis; após 60 ticks de patrulha limpa, recicla no Spawn
  // para recuperar energia em vez de deixar um Paladino de 1.400 E ocioso até o TTL acabar.
  if (creep.memory.idleSinceTick === undefined) {
    creep.memory.idleSinceTick = Game.time;
  }

  const idleTicks = Game.time - creep.memory.idleSinceTick;
  if (idleTicks >= 60) {
    // Prioriza reciclar no Spawn da própria sala se for controlada por nós (doa energia à colônia irmã)
    const localSpawn = creep.room.find(FIND_MY_SPAWNS)[0];
    if (localSpawn) {
      if (creep.pos.getRangeTo(localSpawn) <= 1) {
        localSpawn.recycleCreep(creep);
      } else {
        creep.moveTo(localSpawn, { reusePath: policy.reusePathTicks });
      }
      return;
    }

    // Se for sala remota sem Spawn próprio, retorna ao Spawn da sala natal
    const homeRoomName = creep.memory.homeRoom;
    if (homeRoomName) {
      if (creep.room.name !== homeRoomName) {
        creep.moveTo(new RoomPosition(25, 25, homeRoomName), {
          reusePath: policy.reusePathTicks,
        });
        return;
      }
      const homeSpawn = creep.room.find(FIND_MY_SPAWNS)[0];
      if (homeSpawn) {
        if (creep.pos.getRangeTo(homeSpawn) <= 1) {
          homeSpawn.recycleCreep(creep);
        } else {
          creep.moveTo(homeSpawn, { reusePath: policy.reusePathTicks });
        }
        return;
      }
    }
  }

  // Patrulha preventiva no centro da sala alvo durante a janela de segurança (60 ticks)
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
