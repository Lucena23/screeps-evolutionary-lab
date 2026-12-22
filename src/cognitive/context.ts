import type {
  ColonyContextSnapshot,
  CreepRole,
} from "../policy/types.js";

export function classifyColonyContext(
  room: Room,
  creepCounts: Record<CreepRole, number>,
  constructionSitesCount: number,
  emergencyMode: boolean,
): ColonyContextSnapshot {
  const rcl = room.controller?.level ?? 1;
  const capacity = Math.max(1, room.energyCapacityAvailable);
  const energyRatio = Math.round((room.energyAvailable / capacity) * 100) / 100;
  const creepCount =
    creepCounts.harvester +
    creepCounts.upgrader +
    creepCounts.builder +
    creepCounts.miner +
    creepCounts.hauler +
    creepCounts.defender +
    creepCounts.reserver +
    creepCounts.remoteMiner +
    creepCounts.remoteHauler +
    creepCounts.remoteDefender;

  let phaseTag = "STABLE";
  if (emergencyMode) {
    phaseTag = "EMERGENCY";
  } else if (constructionSitesCount > 0) {
    phaseTag = "BUILDING";
  } else if (energyRatio < 0.35) {
    phaseTag = "LOW_ENERGY";
  } else if (energyRatio >= 0.75) {
    phaseTag = "HIGH_ENERGY";
  }

  return {
    contextKey: `RCL${rcl}_${phaseTag}`,
    rcl,
    energyRatio,
    creepCount,
    constructionSites: constructionSitesCount,
    emergencyMode,
  };
}
