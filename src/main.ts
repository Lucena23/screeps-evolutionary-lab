import { L1_ADAPTIVE_POLICY } from "./policy/b0-default.js";
import { runCognitiveCycle } from "./cognitive/learner-l1.js";
import { runRoomDefense } from "./colony/defense-manager.js";
import {
  cleanDeadCreepsMemory,
  ensureAksurimMemory,
} from "./colony/memory-cleaner.js";
import { runRoomPlanner } from "./colony/room-planner.js";
import { countRoomCreeps, runSpawnManager } from "./colony/spawn-manager.js";
import {
  activateTelemetrySegments,
  flushTelemetryEvents,
  flushTelemetrySnapshot,
  recordTelemetryEvent,
} from "./colony/telemetry-writer.js";
import { findCriticalRepairTarget, runBuilderRole } from "./roles/builder.js";
import { runDefenderRole } from "./roles/defender.js";
import { runHarvesterRole } from "./roles/harvester.js";
import { runHaulerRole } from "./roles/hauler.js";
import { runMinerRole } from "./roles/miner.js";
import { upgradeRoomController } from "./roles/shared.js";
import { runUpgraderRole } from "./roles/upgrader.js";

export function loop(): void {
  const basePolicy = L1_ADAPTIVE_POLICY;
  const state = ensureAksurimMemory();

  cleanDeadCreepsMemory();
  activateTelemetrySegments();

  const lowBucketMode = Game.cpu.bucket < basePolicy.lowBucketThreshold;
  if (lowBucketMode && Game.time - state.lastBucketAlertTick >= 50) {
    state.lastBucketAlertTick = Game.time;
    recordTelemetryEvent(state, "GLOBAL", "LOW_BUCKET_MODE", {
      bucket: Game.cpu.bucket,
      threshold: basePolicy.lowBucketThreshold,
    });
  }

  for (const roomName in Game.rooms) {
    const room = Game.rooms[roomName];
    const controller = room.controller;
    if (!controller || !controller.my) {
      continue;
    }

    const hostiles = room.find(FIND_HOSTILE_CREEPS);
    if (hostiles.length > 0 && Game.time - state.lastHostileAlertTick >= 20) {
      state.lastHostileAlertTick = Game.time;
      recordTelemetryEvent(state, room.name, "HOSTILE_DETECTED", {
        count: hostiles.length,
        owner: hostiles[0].owner.username,
      });
    }

    // Defesa ativa: Towers + Safe Mode automático sob ameaça real ao Spawn
    const priorityHostile = runRoomDefense(room, hostiles, state);

    const constructionSites = room.find(FIND_CONSTRUCTION_SITES);
    const currentCounts = countRoomCreeps(room.name);
    const hasEnergyFlow =
      currentCounts.harvester > 0 ||
      (currentCounts.miner > 0 && currentCounts.hauler > 0);
    const isEmergency = !hasEnergyFlow;

    if (!lowBucketMode && !isEmergency) {
      runRoomPlanner(room, state, constructionSites.length);
    }

    // Motor Cognitivo B1 (Utility AI) + L1 (Aprendizado Incremental)
    const cognitive = runCognitiveCycle(
      room,
      basePolicy,
      state,
      currentCounts,
      constructionSites.length,
      isEmergency,
    );
    const policy = cognitive.effectivePolicy;

    const needsRepair =
      findCriticalRepairTarget(room, policy.repairThresholdRatio) !== null;

    const spawnEval = runSpawnManager(
      room,
      policy,
      state,
      constructionSites.length,
      needsRepair,
      hostiles.length,
    );

    const controllerEmergency =
      controller.ticksToDowngrade < policy.controllerEmergencyTicks;
    if (controllerEmergency && Game.time % 50 === 0) {
      recordTelemetryEvent(state, room.name, "CONTROLLER_EMERGENCY", {
        ticksToDowngrade: controller.ticksToDowngrade,
      });
    }

    for (const creepName in Game.creeps) {
      const creep = Game.creeps[creepName];
      if (creep.room.name !== room.name) {
        continue;
      }

      if (creep.memory.role === "defender") {
        runDefenderRole(creep, priorityHostile, policy);
        continue;
      }

      if (controllerEmergency && creep.store[RESOURCE_ENERGY] > 0) {
        upgradeRoomController(creep, policy.reusePathTicks);
        continue;
      }

      switch (creep.memory.role) {
        case "miner":
          runMinerRole(creep, policy);
          break;
        case "hauler":
          runHaulerRole(creep, policy);
          break;
        case "upgrader":
          runUpgraderRole(creep, policy);
          break;
        case "builder":
          runBuilderRole(creep, policy);
          break;
        case "harvester":
        default:
          runHarvesterRole(creep, policy);
          break;
      }
    }

    const shouldWriteSnapshot =
      !lowBucketMode &&
      Game.time - state.lastSnapshotTick >= policy.snapshotIntervalTicks;

    if (shouldWriteSnapshot) {
      const c = spawnEval.creepCounts;
      const totalCreeps =
        c.harvester + c.upgrader + c.builder + c.miner + c.hauler + c.defender;

      flushTelemetrySnapshot(state, {
        schemaVersion: 1,
        streamEpoch: state.streamEpoch,
        tick: Game.time,
        room: room.name,
        rcl: controller.level,
        energyAvailable: room.energyAvailable,
        energyCapacity: room.energyCapacityAvailable,
        controllerProgress: controller.progress,
        controllerProgressTotal: controller.progressTotal,
        ticksToDowngrade: controller.ticksToDowngrade,
        creepCounts: c,
        totalCreeps,
        hostileCount: hostiles.length,
        constructionSites: constructionSites.length,
        cpuUsed: Math.round(Game.cpu.getUsed() * 100) / 100,
        cpuLimit: Game.cpu.limit,
        bucket: Game.cpu.bucket,
        policyName: basePolicy.name,
        policyVersion: basePolicy.version,
        policyKind: basePolicy.kind,
        activeAction: cognitive.activeAction,
        emergencyMode: spawnEval.emergencyMode,
      });

      flushTelemetryEvents(state);
    }

    if (Game.time % 25 === 0) {
      const c = spawnEval.creepCounts;
      console.log(
        `[SCREEPS_WORLD] Tick=${Game.time} Room=${room.name} RCL=${controller.level} Action=${cognitive.activeAction} Energy=${room.energyAvailable}/${room.energyCapacityAvailable} Creeps(H:${c.harvester} M:${c.miner} HL:${c.hauler} U:${c.upgrader} B:${c.builder} D:${c.defender}) CPU=${Game.cpu.getUsed().toFixed(2)}`,
      );
    }
  }
}
