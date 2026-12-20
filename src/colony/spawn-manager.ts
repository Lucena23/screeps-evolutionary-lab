import type {
  AksurimMemoryState,
  ColonyPolicyConfig,
  CreepRole,
} from "../policy/types.js";
import {
  buildDefenderBody,
  buildHaulerBody,
  buildMinerBody,
  buildWorkerBody,
  calculateBodyCost,
  getEmergencyBodyCost,
} from "./body-builder.js";
import { recordTelemetryEvent } from "./telemetry-writer.js";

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
  const targetDefenders = hostilesCount > 0 ? Math.min(2, hostilesCount) : 0;
  const targetHaulers = staticMiningActive
    ? Math.max(1, Math.min(2, containerSources.length))
    : 0;

  let desiredRole: CreepRole | null = null;
  let assignedSourceId: Id<Source> | undefined;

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
