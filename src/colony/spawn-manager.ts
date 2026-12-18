import type {
  AksurimMemoryState,
  ColonyPolicyConfig,
  CreepRole,
} from "../policy/types.js";
import {
  buildWorkerBody,
  calculateBodyCost,
  getEmergencyBodyCost,
} from "./body-builder.js";
import { recordTelemetryEvent } from "./telemetry-writer.js";

export interface SpawnEvaluation {
  readonly emergencyMode: boolean;
  readonly creepCounts: Record<CreepRole, number>;
}

export function countRoomCreeps(roomName: string): Record<CreepRole, number> {
  const counts: Record<CreepRole, number> = {
    harvester: 0,
    upgrader: 0,
    builder: 0,
  };

  for (const name in Game.creeps) {
    const creep = Game.creeps[name];
    if (creep.memory.homeRoom && creep.memory.homeRoom !== roomName) {
      continue;
    }
    const role = creep.memory.role;
    if (role === "harvester" || role === "upgrader" || role === "builder") {
      counts[role] += 1;
    }
  }

  return counts;
}

export function runSpawnManager(
  room: Room,
  policy: ColonyPolicyConfig,
  state: AksurimMemoryState,
  constructionSitesCount: number,
  needsRepair: boolean,
): SpawnEvaluation {
  const counts = countRoomCreeps(room.name);
  const emergencyMode = counts.harvester === 0;

  const spawns = room.find(FIND_MY_SPAWNS);
  const idleSpawn = spawns.find((spawn) => !spawn.spawning);
  if (!idleSpawn) {
    return { emergencyMode, creepCounts: counts };
  }

  const sourcesCount = Math.max(1, room.find(FIND_SOURCES).length);
  const targetHarvesters = Math.min(
    6,
    policy.targetHarvestersPerSource * sourcesCount,
  );
  const targetBuilders =
    constructionSitesCount > 0 || needsRepair ? policy.targetBuilders : 0;

  let desiredRole: CreepRole | null = null;
  if (counts.harvester < targetHarvesters) {
    desiredRole = "harvester";
  } else if (counts.upgrader < policy.targetUpgraders) {
    desiredRole = "upgrader";
  } else if (counts.builder < targetBuilders) {
    desiredRole = "builder";
  }

  if (!desiredRole) {
    return { emergencyMode, creepCounts: counts };
  }

  const capacity = room.energyCapacityAvailable;
  const available = room.energyAvailable;
  const minNormalBudget = Math.max(
    getEmergencyBodyCost(),
    Math.floor(capacity * policy.spawnEnergyReserveRatio),
  );

  // Em emergência, nasce assim que tiver 200 de energia; em operação normal, espera acumular reserva segura
  if (emergencyMode) {
    if (available < getEmergencyBodyCost()) {
      return { emergencyMode, creepCounts: counts };
    }
  } else if (available < minNormalBudget) {
    return { emergencyMode, creepCounts: counts };
  }

  const budget = emergencyMode ? available : Math.min(available, capacity);
  const body = buildWorkerBody(budget, policy.workerBodyProfile, emergencyMode);
  const cost = calculateBodyCost(body);

  if (available < cost) {
    return { emergencyMode, creepCounts: counts };
  }

  const creepName = `${desiredRole}_${Game.time}`;
  const result = idleSpawn.spawnCreep(body, creepName, {
    memory: {
      role: desiredRole,
      working: false,
      homeRoom: room.name,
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
      },
    );
  }

  return { emergencyMode, creepCounts: counts };
}
