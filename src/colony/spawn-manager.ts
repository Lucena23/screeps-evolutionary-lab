import type {
  AksurimMemoryState,
  ColonyPolicyConfig,
  CreepRole,
} from "../policy/types.js";
import {
  buildClaimerBody,
  buildDefenderBody,
  buildHaulerBody,
  buildMinerBody,
  buildMineralMinerBody,
  buildPioneerBody,
  buildRemoteDefenderBody,
  buildRemoteHaulerBody,
  buildRemoteMinerBody,
  buildReserverBody,
  buildWorkerBody,
  calculateBodyCost,
  getEmergencyBodyCost,
} from "./body-builder.js";
import { recordTelemetryEvent } from "./telemetry-writer.js";
import { findNextRoomToScout } from "../roles/scout.js";

export interface SpawnEvaluation {
  readonly emergencyMode: boolean;
  readonly staticMiningActive: boolean;
  readonly creepCounts: Record<CreepRole, number>;
}

export function countRoomCreeps(roomName: string): Record<CreepRole, number> {
  const counts: Record<CreepRole, number> = {
    harvester: 0,
    upgrader: 0,
    builder: 0,
    miner: 0,
    hauler: 0,
    defender: 0,
    reserver: 0,
    remoteMiner: 0,
    remoteHauler: 0,
    remoteDefender: 0,
    claimer: 0,
    pioneer: 0,
    mineralMiner: 0,
    scout: 0,
  };

  for (const name in Game.creeps) {
    const creep = Game.creeps[name];
    if (creep.memory.homeRoom && creep.memory.homeRoom !== roomName) {
      continue;
    }
    const role = creep.memory.role;
    if (role && role in counts) {
      counts[role] += 1;
    }
  }

  return counts;
}

function findSourcesWithContainers(room: Room): Source[] {
  const sources = room.find(FIND_SOURCES);
  return sources.filter(
    (source) =>
      source.pos.findInRange(FIND_STRUCTURES, 1, {
        filter: (s) => s.structureType === STRUCTURE_CONTAINER,
      }).length > 0,
  );
}

function findUnassignedContainerSource(
  room: Room,
  containerSources: Source[],
): Source | null {
  for (const source of containerSources) {
    let hasMiner = false;
    for (const name in Game.creeps) {
      const c = Game.creeps[name];
      if (
        c.memory.role === "miner" &&
        c.memory.homeRoom === room.name &&
        c.memory.sourceId === source.id &&
        (c.ticksToLive === undefined || c.ticksToLive >= 50)
      ) {
        hasMiner = true;
        break;
      }
    }
    if (!hasMiner) {
      return source;
    }
  }
  return null;
}

const RESERVE_REFILL_THRESHOLD_TICKS = 2500;

function getReserveTargets(homeRoom: string): string[] {
  const targets: string[] = [];
  if (homeRoom === "W3S57") {
    targets.push("W4S57");
  }
  for (const flagName in Game.flags) {
    if (flagName.indexOf("RESERVE_") === 0) {
      const target = flagName.slice("RESERVE_".length).trim();
      if (target && targets.indexOf(target) === -1) {
        targets.push(target);
      }
    }
  }
  // Salas já reivindicadas (my === true) ou marcadas com CLAIM_<ROOM> saem da fila de reserva remota
  return targets.filter((t) => {
    if (Game.flags[`CLAIM_${t}`]) return false;
    const r = Game.rooms[t];
    if (r?.controller?.my) return false;
    return true;
  });
}

function findExpansionJob(
  homeRoom: Room,
): { role: "claimer" | "pioneer"; targetRoom: string } | null {
  if (homeRoom.energyCapacityAvailable < 700) {
    return null;
  }

  let ownedRoomsCount = 0;
  for (const rName in Game.rooms) {
    if (Game.rooms[rName].controller?.my) {
      ownedRoomsCount += 1;
    }
  }

  for (const flagName in Game.flags) {
    if (flagName.indexOf("CLAIM_") !== 0) continue;
    const targetRoom = flagName.slice("CLAIM_".length).trim();
    if (!targetRoom || targetRoom === homeRoom.name) continue;

    const targetRoomObj = Game.rooms[targetRoom];
    const isAlreadyMine = Boolean(targetRoomObj?.controller?.my);

    if (!isAlreadyMine) {
      if (ownedRoomsCount >= Game.gcl.level) continue;
      let hasClaimer = false;
      for (const name in Game.creeps) {
        const c = Game.creeps[name];
        if (c.memory.role === "claimer" && c.memory.targetRoom === targetRoom) {
          hasClaimer = true;
          break;
        }
      }
      if (!hasClaimer) {
        return { role: "claimer", targetRoom };
      }
      continue;
    }

    // Sala já é nossa: mantém 2 pioneers pesados da sala-mãe até Spawn2 pronto E RCL >= 3 (1ª Torre + Ramparts)
    const hasSpawn = (targetRoomObj?.find(FIND_MY_SPAWNS).length ?? 0) > 0;
    const targetRcl = targetRoomObj?.controller?.level ?? 1;
    if (!hasSpawn || targetRcl < 3) {
      let pioneerCount = 0;
      for (const name in Game.creeps) {
        const c = Game.creeps[name];
        if (c.memory.role === "pioneer" && c.memory.targetRoom === targetRoom) {
          pioneerCount += 1;
        }
      }
      if (pioneerCount < 2) {
        return { role: "pioneer", targetRoom };
      }
    }
  }

  return null;
}

function isRemoteRoomThreatened(
  state: AksurimMemoryState,
  targetRoom: string,
): boolean {
  const remoteMeta = state.remoteRooms?.[targetRoom];
  if (!remoteMeta) {
    return false;
  }
  if (remoteMeta.hostileActive === true) {
    return true;
  }
  // Também cobre hostis vistos recentemente antes de hostileActive ser limpo
  if (
    remoteMeta.hostileActive !== false &&
    Game.time - remoteMeta.lastHostileTick < 1500
  ) {
    return true;
  }
  return Game.time - remoteMeta.lastHostileTick < 300;
}

function findRemoteRoomUnderAttack(
  room: Room,
  state: AksurimMemoryState,
): string | null {
  if (room.energyCapacityAvailable < 650) {
    return null;
  }

  // Prioridade 1 (Defesa Fraterna Inter-Salas): socorrer qualquer sala irmã própria sem Tower sob ataque!
  if (room.energyCapacityAvailable >= 1000) {
    for (const rName in Game.rooms) {
      if (rName === room.name) continue;
      const sister = Game.rooms[rName];
      if (!sister.controller?.my) continue;
      const sisterTowers = sister.find(FIND_MY_STRUCTURES, {
        filter: (s) => s.structureType === STRUCTURE_TOWER,
      }).length;
      if (sisterTowers > 0) continue;
      if (sister.find(FIND_HOSTILE_CREEPS).length === 0) continue;

      let hasPaladin = false;
      for (const name in Game.creeps) {
        const c = Game.creeps[name];
        if (
          c.memory.role === "remoteDefender" &&
          c.memory.targetRoom === rName &&
          (c.ticksToLive === undefined || c.ticksToLive >= 60)
        ) {
          hasPaladin = true;
          break;
        }
      }
      if (!hasPaladin) {
        return rName;
      }
    }
  }

  // Prioridade 2: salas remotas reservadas sob ataque
  const targets = getReserveTargets(room.name);
  for (const targetRoom of targets) {
    if (!isRemoteRoomThreatened(state, targetRoom)) {
      continue;
    }

    let hasRemoteDefender = false;
    for (const name in Game.creeps) {
      const c = Game.creeps[name];
      if (
        c.memory.role === "remoteDefender" &&
        c.memory.targetRoom === targetRoom &&
        (c.ticksToLive === undefined || c.ticksToLive >= 60)
      ) {
        hasRemoteDefender = true;
        break;
      }
    }

    if (!hasRemoteDefender) {
      return targetRoom;
    }
  }

  return null;
}

function findRoomNeedingReserver(
  room: Room,
  state: AksurimMemoryState,
): string | null {
  if (room.energyCapacityAvailable < 1300) {
    return null;
  }

  const targets = getReserveTargets(room.name);
  for (const targetRoom of targets) {
    // Nunca envia reserver para sala remota com hostil ativo
    if (isRemoteRoomThreatened(state, targetRoom)) {
      continue;
    }
    let hasActiveReserver = false;
    for (const name in Game.creeps) {
      const c = Game.creeps[name];
      if (
        c.memory.role === "reserver" &&
        c.memory.targetRoom === targetRoom &&
        (c.ticksToLive === undefined || c.ticksToLive >= 60)
      ) {
        hasActiveReserver = true;
        break;
      }
    }
    if (hasActiveReserver) {
      continue;
    }

    const record = state.roomReservations?.[targetRoom];
    if (!record) {
      return targetRoom;
    }

    const estimatedRemaining = Math.max(
      0,
      record.ticksRemaining - (Game.time - record.observedAtTick),
    );
    if (estimatedRemaining < RESERVE_REFILL_THRESHOLD_TICKS) {
      return targetRoom;
    }
  }

  return null;
}

function findRemoteWorkNeeded(
  room: Room,
  state: AksurimMemoryState,
): {
  role: "remoteMiner" | "remoteHauler";
  targetRoom: string;
  sourceId?: Id<Source>;
} | null {
  if (!room.storage || room.energyCapacityAvailable < 1300) {
    return null;
  }

  const targets = getReserveTargets(room.name);
  for (const targetRoom of targets) {
    if (isRemoteRoomThreatened(state, targetRoom)) {
      continue;
    }
    const remoteMeta = state.remoteRooms?.[targetRoom];

    const discoveredSources = remoteMeta?.sourceIds ?? [];
    const desiredMiners = Math.max(1, Math.min(2, discoveredSources.length || 1));

    const activeMiners: Creep[] = [];
    const activeHaulers: Creep[] = [];
    for (const name in Game.creeps) {
      const c = Game.creeps[name];
      if (c.memory.targetRoom !== targetRoom) continue;
      if (
        c.memory.role === "remoteMiner" &&
        (c.ticksToLive === undefined || c.ticksToLive >= 60)
      ) {
        activeMiners.push(c);
      } else if (
        c.memory.role === "remoteHauler" &&
        (c.ticksToLive === undefined || c.ticksToLive >= 60)
      ) {
        activeHaulers.push(c);
      }
    }

    if (activeMiners.length < desiredMiners) {
      let freeSourceId: Id<Source> | undefined;
      for (const sid of discoveredSources) {
        const taken = activeMiners.some((m) => m.memory.sourceId === sid);
        if (!taken) {
          freeSourceId = sid as Id<Source>;
          break;
        }
      }
      return { role: "remoteMiner", targetRoom, sourceId: freeSourceId };
    }

    if (activeHaulers.length < activeMiners.length) {
      // Atribui cada remoteHauler a uma Source específica para evitar que 2 haulers disputem a mesma pilha
      let freeHaulerSourceId: Id<Source> | undefined;
      for (const miner of activeMiners) {
        const sid = miner.memory.sourceId;
        if (!sid) continue;
        const alreadyCovered = activeHaulers.some(
          (h) => h.memory.sourceId === sid,
        );
        if (!alreadyCovered) {
          freeHaulerSourceId = sid;
          break;
        }
      }
      return {
        role: "remoteHauler",
        targetRoom,
        sourceId: freeHaulerSourceId,
      };
    }
  }

  return null;
}

export function runSpawnManager(
  room: Room,
  policy: ColonyPolicyConfig,
  state: AksurimMemoryState,
  constructionSitesCount: number,
  needsRepair: boolean,
  hostilesCount: number,
): SpawnEvaluation {
  const counts = countRoomCreeps(room.name);
  const containerSources = findSourcesWithContainers(room);
  const staticMiningActive =
    containerSources.length > 0 && room.energyCapacityAvailable >= 500;

  const hasEnergyFlow =
    counts.harvester > 0 || (counts.miner > 0 && counts.hauler > 0);
  const emergencyMode = !hasEnergyFlow;

  const spawns = room.find(FIND_MY_SPAWNS);
  const idleSpawn = spawns.find((spawn) => !spawn.spawning);
  if (!idleSpawn) {
    return { emergencyMode, staticMiningActive, creepCounts: counts };
  }

  const sourcesCount = Math.max(1, room.find(FIND_SOURCES).length);
  const targetHarvesters = staticMiningActive
    ? 0
    : Math.min(6, policy.targetHarvestersPerSource * sourcesCount);
  // Com obra ativa usa a cota completa de builders; apenas para reparo mantém no máximo 1
  const targetBuilders =
    constructionSitesCount > 0
      ? policy.targetBuilders
      : needsRepair
        ? Math.min(1, policy.targetBuilders)
        : 0;
  const hasTower =
    room.find(FIND_MY_STRUCTURES, {
      filter: (s) => s.structureType === STRUCTURE_TOWER,
    }).length > 0;
  let hasStrongSister = false;
  for (const rName in Game.rooms) {
    if (rName === room.name) continue;
    const sister = Game.rooms[rName];
    if (sister.controller?.my && sister.energyCapacityAvailable >= 1000) {
      hasStrongSister = true;
      break;
    }
  }
  // Insight validado do ORION (Tipo B): sem Torre e com sala irmã forte, não queima energia em defender local fraco
  const deferDefenseToSister =
    !hasTower && hasStrongSister && room.energyCapacityAvailable < 700;
  const targetDefenders =
    hostilesCount > 0 && !deferDefenseToSister ? Math.min(2, hostilesCount) : 0;
  const targetHaulers = staticMiningActive
    ? Math.max(1, Math.min(2, containerSources.length))
    : 0;

  let desiredRole: CreepRole | null = null;
  let assignedSourceId: Id<Source> | undefined;
  let assignedTargetRoom: string | undefined;

  if (emergencyMode) {
    desiredRole = "harvester";
  } else if (counts.defender < targetDefenders) {
    desiredRole = "defender";
  } else if (staticMiningActive && counts.miner < containerSources.length) {
    const freeSource = findUnassignedContainerSource(room, containerSources);
    if (freeSource) {
      desiredRole = "miner";
      assignedSourceId = freeSource.id;
    }
  } else if (staticMiningActive && counts.hauler < targetHaulers) {
    desiredRole = "hauler";
  } else if (!staticMiningActive && counts.harvester < targetHarvesters) {
    desiredRole = "harvester";
  } else if (counts.upgrader < policy.targetUpgraders) {
    desiredRole = "upgrader";
  } else if (counts.builder < targetBuilders) {
    desiredRole = "builder";
  } else if (
    hostilesCount === 0 &&
    counts.mineralMiner < 1 &&
    needsMineralMiner(room)
  ) {
    desiredRole = "mineralMiner";
  } else if (
    hostilesCount === 0 &&
    counts.scout < 1 &&
    findNextRoomToScout(room.name, state) !== null
  ) {
    desiredRole = "scout";
    assignedTargetRoom = findNextRoomToScout(room.name, state) ?? undefined;
  } else if (hostilesCount === 0) {
    const attackedRemote = findRemoteRoomUnderAttack(room, state);
    if (attackedRemote) {
      desiredRole = "remoteDefender";
      assignedTargetRoom = attackedRemote;
    } else {
      const expansionJob = findExpansionJob(room);
      if (expansionJob) {
        desiredRole = expansionJob.role;
        assignedTargetRoom = expansionJob.targetRoom;
      } else {
        const reserveTarget = findRoomNeedingReserver(room, state);
        if (reserveTarget) {
          desiredRole = "reserver";
          assignedTargetRoom = reserveTarget;
        } else {
          const remoteJob = findRemoteWorkNeeded(room, state);
          if (remoteJob) {
            desiredRole = remoteJob.role;
            assignedTargetRoom = remoteJob.targetRoom;
            assignedSourceId = remoteJob.sourceId;
          }
        }
      }
    }
  }

  if (!desiredRole) {
    return { emergencyMode, staticMiningActive, creepCounts: counts };
  }

  const capacity = room.energyCapacityAvailable;
  const available = room.energyAvailable;
  const urgentRole = emergencyMode || desiredRole === "defender";
  const minNormalBudget = Math.max(
    getEmergencyBodyCost(),
    Math.floor(capacity * policy.spawnEnergyReserveRatio),
  );

  if (urgentRole) {
    if (available < 190) {
      return { emergencyMode, staticMiningActive, creepCounts: counts };
    }
  } else if (desiredRole === "reserver") {
    if (available < 1300) {
      return { emergencyMode, staticMiningActive, creepCounts: counts };
    }
  } else if (available < minNormalBudget) {
    return { emergencyMode, staticMiningActive, creepCounts: counts };
  }

  const budget = urgentRole ? available : Math.min(available, capacity);
  let body: BodyPartConstant[];
  switch (desiredRole) {
    case "defender":
      body = buildDefenderBody(budget);
      break;
    case "miner":
      body = buildMinerBody(budget);
      break;
    case "hauler":
      body = buildHaulerBody(budget);
      break;
    case "reserver":
      body = buildReserverBody(budget);
      break;
    case "remoteMiner":
      body = buildRemoteMinerBody(budget);
      break;
    case "remoteHauler":
      body = buildRemoteHaulerBody(budget);
      break;
    case "remoteDefender":
      body = buildRemoteDefenderBody(budget);
      break;
    case "claimer":
      body = buildClaimerBody(budget);
      break;
    case "pioneer":
      body = buildPioneerBody(budget);
      break;
    case "mineralMiner":
      body = buildMineralMinerBody(budget);
      break;
    case "scout":
      body = [MOVE];
      break;
    default:
      body = buildWorkerBody(budget, policy.workerBodyProfile, emergencyMode);
      break;
  }

  const cost = calculateBodyCost(body);
  if (available < cost) {
    return { emergencyMode, staticMiningActive, creepCounts: counts };
  }

  const creepName = `${desiredRole}_${Game.time}`;
  const result = idleSpawn.spawnCreep(body, creepName, {
    memory: {
      role: desiredRole,
      working: false,
      homeRoom: room.name,
      ...(assignedSourceId ? { sourceId: assignedSourceId } : {}),
      ...(assignedTargetRoom ? { targetRoom: assignedTargetRoom } : {}),
    },
  });

  if (result === OK) {
    recordTelemetryEvent(
      state,
      room.name,
      emergencyMode ? "EMERGENCY_RECOVERY" : "CREEP_SPAWNED",
      {
        creepName,
        role: desiredRole,
        cost,
        parts: body.length,
        emergencyMode,
        staticMiningActive,
      },
    );
  }

  return { emergencyMode, staticMiningActive, creepCounts: counts };
}


function needsMineralMiner(room: Room): boolean {
  if (!room.controller || room.controller.level < 6) {
    return false;
  }
  if (!room.terminal && !room.storage) {
    return false;
  }
  const mineral = room.find(FIND_MINERALS)[0];
  if (!mineral || mineral.mineralAmount <= 0) {
    return false;
  }
  const hasExtractor = mineral.pos
    .lookFor(LOOK_STRUCTURES)
    .some((s) => s.structureType === STRUCTURE_EXTRACTOR);
  if (!hasExtractor) {
    return false;
  }
  const stored =
    (room.terminal ? room.terminal.store.getUsedCapacity(mineral.mineralType) : 0) +
    (room.storage ? room.storage.store.getUsedCapacity(mineral.mineralType) : 0);
  // Teto de 25.000 unidades estocadas (evita desperdício caso não haja compradores no mercado)
  return stored < 25000;
}
