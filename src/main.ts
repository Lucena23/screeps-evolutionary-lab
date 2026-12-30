import { L1_ADAPTIVE_POLICY } from "./policy/b0-default.js";
import { runCognitiveCycle } from "./cognitive/learner-l1.js";
import { logPeriodicStatus } from "./colony/console-logger.js";
import { runRoomDefense } from "./colony/defense-manager.js";
import { runLabManager } from "./colony/lab-manager.js";
import { runRoomLinks } from "./colony/link-manager.js";
import { runMarketManager } from "./colony/market-manager.js";
import { runTerminalBalancer } from "./colony/terminal-manager.js";
import {
  cleanDeadCreepsMemory,
  ensureAksurimMemory,
} from "./colony/memory-cleaner.js";
import { resolveActiveBasePolicy } from "./colony/policy-loader.js";
import { runRoomPlanner } from "./colony/room-planner.js";
import { countRoomCreeps, runSpawnManager } from "./colony/spawn-manager.js";
import {
  activateTelemetrySegments,
  flushTelemetryEvents,
  flushTelemetrySnapshot,
  recordTelemetryEvent,
} from "./colony/telemetry-writer.js";
import { findCriticalRepairTarget, runBuilderRole } from "./roles/builder.js";
import { runClaimerRole } from "./roles/claimer.js";
import { runDefenderRole } from "./roles/defender.js";
import { runHarvesterRole } from "./roles/harvester.js";
import { runHaulerRole } from "./roles/hauler.js";
import { runMinerRole } from "./roles/miner.js";
import { runMineralMinerRole } from "./roles/mineral-miner.js";
import { runPioneerRole } from "./roles/pioneer.js";
import { runRemoteDefenderRole } from "./roles/remote-defender.js";
import { runRemoteHaulerRole } from "./roles/remote-hauler.js";
import { runRemoteMinerRole } from "./roles/remote-miner.js";
import { runReserverRole } from "./roles/reserver.js";
import { runScoutRole } from "./roles/scout.js";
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

  const ownedRoomNames: string[] = [];
  for (const rName in Game.rooms) {
    if (Game.rooms[rName].controller?.my) {
      ownedRoomNames.push(rName);
      // Limpa metadados antigos de sala remota assim que a sala vira colônia própria
      if (state.roomReservations && state.roomReservations[rName]) {
        delete state.roomReservations[rName];
      }
      if (state.remoteRooms && state.remoteRooms[rName]) {
        delete state.remoteRooms[rName];
      }
    }
  }
  ownedRoomNames.sort();

  for (const roomName of ownedRoomNames) {
    const room = Game.rooms[roomName];
    const controller = room.controller;
    if (!controller || !controller.my) {
      continue;
    }

    const hostiles = room.find(FIND_HOSTILE_CREEPS);
    if (hostiles.length > 0) {
      state.lastHostileSeenTick = Game.time;
      if (Game.time - state.lastHostileAlertTick >= 20) {
        state.lastHostileAlertTick = Game.time;
        recordTelemetryEvent(state, room.name, "HOSTILE_DETECTED", {
          count: hostiles.length,
          owner: hostiles[0].owner.username,
        });
      }
    }

    // Defesa ativa: Towers + Safe Mode automático sob ameaça real ao Spawn
    const priorityHostile = runRoomDefense(room, hostiles, state);

    // Links RCL 5+: teletransporte de energia Storage Link -> Controller Link
    runRoomLinks(room);

    const constructionSites = room.find(FIND_CONSTRUCTION_SITES);
    const currentCounts = countRoomCreeps(room.name);
    const hasEnergyFlow =
      currentCounts.harvester > 0 ||
      (currentCounts.miner > 0 && currentCounts.hauler > 0);
    const isEmergency = !hasEnergyFlow;

    // Aplica override promovido (RawMemory.segments[2]) com Auto-Rollback de segurança
    const activeBasePolicy = resolveActiveBasePolicy(
      basePolicy,
      state,
      room.name,
      isEmergency,
    );

    if (!lowBucketMode && !isEmergency) {
      runRoomPlanner(room, state, constructionSites.length);
      runMarketManager(room, state);
      runTerminalBalancer(room, state);
      runLabManager(room, hostiles.length);
    }

    // Motor Cognitivo B1 (Utility AI) + L1 (Aprendizado Incremental)
    const cognitive = runCognitiveCycle(
      room,
      activeBasePolicy,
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

    const hasRoomTower =
      room.find(FIND_MY_STRUCTURES, {
        filter: (s) => s.structureType === STRUCTURE_TOWER,
      }).length > 0;

    for (const creepName in Game.creeps) {
      const creep = Game.creeps[creepName];
      if (creep.room.name !== room.name) {
        continue;
      }

      if (
        creep.memory.role === "reserver" ||
        creep.memory.role === "remoteMiner" ||
        creep.memory.role === "remoteHauler" ||
        creep.memory.role === "remoteDefender" ||
        creep.memory.role === "claimer" ||
        creep.memory.role === "pioneer" ||
        creep.memory.role === "scout"
      ) {
        continue;
      }

      if (creep.memory.role === "defender") {
        runDefenderRole(creep, priorityHostile, policy, state);
        continue;
      }

      // Modo Evasivo (Insight validado do ORION Tipo B): sem Torre, creeps civis fogem de hostil armado a <= 6 tiles
      if (!hasRoomTower && priorityHostile) {
        const rangeToThreat = creep.pos.getRangeTo(priorityHostile.pos);
        if (rangeToThreat <= 6) {
          const fleeX = Math.max(
            2,
            Math.min(47, creep.pos.x + (creep.pos.x - priorityHostile.pos.x)),
          );
          const fleeY = Math.max(
            2,
            Math.min(47, creep.pos.y + (creep.pos.y - priorityHostile.pos.y)),
          );
          creep.moveTo(fleeX, fleeY, { reusePath: 1 });
          continue;
        }
      }

      if (controllerEmergency && creep.store[RESOURCE_ENERGY] > 0) {
        upgradeRoomController(creep, policy.reusePathTicks);
        continue;
      }

      switch (creep.memory.role) {
        case "miner":
          runMinerRole(creep, policy);
          break;
        case "mineralMiner":
          runMineralMinerRole(creep, policy);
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

    const roomIdx = ownedRoomNames.indexOf(room.name);
    const activeSnapshotSlot =
      ownedRoomNames.length > 0
        ? Math.floor(Game.time / Math.max(1, policy.snapshotIntervalTicks)) %
          ownedRoomNames.length
        : 0;
    const shouldWriteSnapshot =
      !lowBucketMode &&
      roomIdx === activeSnapshotSlot &&
      Game.time - state.lastSnapshotTick >= policy.snapshotIntervalTicks;

    if (shouldWriteSnapshot) {
      const c = spawnEval.creepCounts;
      const totalCreeps =
        c.harvester +
        c.upgrader +
        c.builder +
        c.miner +
        c.hauler +
        c.defender +
        c.reserver +
        c.remoteMiner +
        c.remoteHauler +
        c.remoteDefender +
        c.mineralMiner;

      const myStructures = room.find(FIND_MY_STRUCTURES);
      const extensionsCount = myStructures.filter(
        (s) => s.structureType === STRUCTURE_EXTENSION,
      ).length;
      const towersCount = myStructures.filter(
        (s) => s.structureType === STRUCTURE_TOWER,
      ).length;
      const myLinks = myStructures.filter(
        (s): s is StructureLink => s.structureType === STRUCTURE_LINK,
      );
      const linksCount = myLinks.length;
      const labsCount = myStructures.filter(
        (s) => s.structureType === STRUCTURE_LAB,
      ).length;
      const linkEnergyTotal = myLinks.reduce(
        (sum, l) => sum + l.store.getUsedCapacity(RESOURCE_ENERGY),
        0,
      );
      const containersCount = room.find(FIND_STRUCTURES, {
        filter: (s) => s.structureType === STRUCTURE_CONTAINER,
      }).length;
      const storageEnergy = room.storage
        ? room.storage.store.getUsedCapacity(RESOURCE_ENERGY)
        : 0;
      const terminalEnergy = room.terminal
        ? room.terminal.store.getUsedCapacity(RESOURCE_ENERGY)
        : 0;
      const roomMineral = room.find(FIND_MINERALS)[0];
      const mineralType = roomMineral ? roomMineral.mineralType : undefined;
      const mineralStored = roomMineral
        ? (room.terminal
            ? room.terminal.store.getUsedCapacity(roomMineral.mineralType)
            : 0) +
          (room.storage
            ? room.storage.store.getUsedCapacity(roomMineral.mineralType)
            : 0)
        : 0;
      const marketCredits = Math.round(Game.market.credits * 100) / 100;

      const remoteRoomsSummary: Array<{
        room: string;
        reservationTicks: number;
        hostileActive: boolean;
      }> = [];
      const seenRemote: Record<string, boolean> = {};
      if (state.roomReservations) {
        for (const rName in state.roomReservations) {
          seenRemote[rName] = true;
        }
      }
      if (state.remoteRooms) {
        for (const rName in state.remoteRooms) {
          seenRemote[rName] = true;
        }
      }
      for (const rName in seenRemote) {
        const resRec = state.roomReservations?.[rName];
        const remRec = state.remoteRooms?.[rName];
        const estTicks = resRec
          ? Math.max(0, resRec.ticksRemaining - (Game.time - resRec.observedAtTick))
          : 0;
        remoteRoomsSummary.push({
          room: rName,
          reservationTicks: estTicks,
          hostileActive: Boolean(remRec?.hostileActive),
        });
      }

      let scoutTopCandidate:
        | { room: string; score: number; sources: number; mineral: string; exits: number }
        | undefined;
      if (state.scoutedRooms) {
        for (const rName in state.scoutedRooms) {
          const rec = state.scoutedRooms[rName];
          if (!scoutTopCandidate || rec.score > scoutTopCandidate.score) {
            scoutTopCandidate = {
              room: rec.room,
              score: rec.score,
              sources: rec.sources,
              mineral: rec.mineral,
              exits: rec.exits,
            };
          }
        }
      }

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
        infrastructure: {
          extensions: extensionsCount,
          containers: containersCount,
          towers: towersCount,
          links: linksCount,
          linkEnergyTotal,
          hasStorage: Boolean(room.storage),
          storageEnergy,
          hasTerminal: Boolean(room.terminal),
          terminalEnergy,
          mineralType,
          mineralStored,
          marketCredits,
          gcl: {
            level: Game.gcl.level,
            progress: Math.round(Game.gcl.progress),
            progressTotal: Math.round(Game.gcl.progressTotal),
          },
          labs: labsCount,
          scoutTopCandidate,
          staticMiningActive: spawnEval.staticMiningActive,
          remoteRooms: remoteRoomsSummary,
          constructionSites: constructionSites.length,
          creepCounts: c,
        },
        cpuUsed: Math.round(Game.cpu.getUsed() * 100) / 100,
        cpuLimit: Game.cpu.limit,
        bucket: Game.cpu.bucket,
        policyName: activeBasePolicy.name,
        policyVersion: activeBasePolicy.version,
        policyKind: activeBasePolicy.kind,
        activeAction: cognitive.activeAction,
        emergencyMode: spawnEval.emergencyMode,
      });

      flushTelemetryEvents(state);
    }

    if (Game.time % 25 === 0) {
      const c = spawnEval.creepCounts;
      logPeriodicStatus(
        room.name,
        controller.level,
        activeBasePolicy.version,
        cognitive.activeAction,
        room.energyAvailable,
        room.energyCapacityAvailable,
        `H:${c.harvester} M:${c.miner} HL:${c.hauler} U:${c.upgrader} B:${c.builder} D:${c.defender} R:${c.reserver} RM:${c.remoteMiner} RH:${c.remoteHauler} RD:${c.remoteDefender}`,
        Game.cpu.getUsed(),
      );
    }
  }

  // Creeps inter-salas (Claimer, Pioneer, Reserver, Remote Miner, Remote Hauler e Remote Defender)
  for (const creepName in Game.creeps) {
    const creep = Game.creeps[creepName];
    if (creep.memory.role === "claimer") {
      runClaimerRole(creep, basePolicy, state);
    } else if (creep.memory.role === "pioneer") {
      runPioneerRole(creep, basePolicy);
    } else if (creep.memory.role === "reserver") {
      runReserverRole(creep, basePolicy, state);
    } else if (creep.memory.role === "remoteMiner") {
      runRemoteMinerRole(creep, basePolicy, state);
    } else if (creep.memory.role === "remoteHauler") {
      runRemoteHaulerRole(creep, basePolicy, state);
    } else if (creep.memory.role === "remoteDefender") {
      runRemoteDefenderRole(creep, basePolicy, state);
    } else if (creep.memory.role === "scout") {
      runScoutRole(creep, state);
    }
  }
}
